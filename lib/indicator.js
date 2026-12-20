// SPDX-FileCopyrightText: 2026 Michael Quigley
// SPDX-FileCopyrightText: 2026 aspasswrd
// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Slider from 'resource:///org/gnome/shell/ui/slider.js';

import {MIN_OPACITY, opacityFromPercent, sizeToStage} from './utils.js';

function sliderFromPercent(percent) {
    return (Math.max(percent, MIN_OPACITY) - MIN_OPACITY) / (100 - MIN_OPACITY);
}

function percentFromSlider(value) {
    return Math.round(MIN_OPACITY + (value * (100 - MIN_OPACITY)));
}

export const BlankIndicator = GObject.registerClass(
class BlankIndicator extends PanelMenu.Button {
    _init(settings, onActivate) {
        // Third argument is dontCreateMenu: the menu is attached by hand and
        // lives on the secondary button, leaving a left click to raise the
        // curtain.
        super._init(0.0, 'OLED Blank Screen', true);
        this.add_style_class_name('blank-screen-indicator');

        this._settings = settings;
        this._onActivate = onActivate;
        this._preview = null;
        this._sliderDragging = false;
        this._writingOpacity = false;
        this._syncingSlider = false;
        this._menuCloseEventTime = 0;

        this.add_child(new St.Icon({
            icon_name: 'view-conceal-symbolic',
            style_class: 'system-status-icon',
        }));

        this.connect('key-press-event', (actor, event) => {
            if (event.get_flags() & Clutter.EventFlags.FLAG_REPEATED)
                return Clutter.EVENT_STOP;

            const symbol = event.get_key_symbol();
            if (symbol !== Clutter.KEY_Return &&
                symbol !== Clutter.KEY_KP_Enter &&
                symbol !== Clutter.KEY_space)
                return Clutter.EVENT_PROPAGATE;
            onActivate();
            return Clutter.EVENT_STOP;
        });

        this._buildMenu();

        this.connectObject('destroy', () => this._destroyPreview(), this);
    }

    // The base class turns a button press into a menu toggle, in vfunc_event on
    // 46 through 50 and through a click gesture on 51. Both are headed off
    // here: this runs before the per-type signals, so stopping the event keeps
    // the base handling from seeing it at all.
    vfunc_event(event) {
        const type = event.type();

        if (type === Clutter.EventType.BUTTON_PRESS) {
            if (event.get_button() === Clutter.BUTTON_SECONDARY) {
                // PopupMenuManager closes the menu on the same press before
                // this handler sees it; don't immediately reopen it.
                if (this._menuCloseEventTime !== event.get_time())
                    this.menu.toggle();
            } else {
                this._onActivate();
            }

            return Clutter.EVENT_STOP;
        }

        if (type === Clutter.EventType.TOUCH_BEGIN) {
            this._onActivate();
            return Clutter.EVENT_STOP;
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _buildMenu() {
        this.setMenu(new PopupMenu.PopupMenu(this, 0.5, St.Side.TOP));

        // 51 routes panel clicks through a gesture that setMenu() just enabled,
        // which would open the menu on a left click. Clicks are ours to route.
        this._clickGesture?.set_enabled(false);

        const blankItem = new PopupMenu.PopupMenuItem('Blank now');
        blankItem.connect('activate', () => this._onActivate());
        this.menu.addMenuItem(blankItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const dimItem = new PopupMenu.PopupBaseMenuItem({activate: false});
        dimItem.add_child(new St.Label({
            text: 'Dim',
            y_align: Clutter.ActorAlign.CENTER,
        }));

        this._slider = new Slider.Slider(
            sliderFromPercent(this._settings.get_int('curtain-opacity')));
        this._slider.x_expand = true;
        dimItem.add_child(this._slider);
        this.menu.addMenuItem(dimItem);

        this._slider.connect('notify::value', () => {
            if (this._syncingSlider)
                return;

            const percent = percentFromSlider(this._slider.value);

            // Write the setting on drag-end rather than on every motion event.
            if (this._sliderDragging) {
                this._showPreview(percent);
                return;
            }

            this._setCurtainOpacity(percent);
            this._showPreview(percent);
        });

        this._slider.connect('drag-begin', () => {
            this._sliderDragging = true;
        });

        this._slider.connect('drag-end', () => {
            this._sliderDragging = false;
            this._setCurtainOpacity(percentFromSlider(this._slider.value));
        });

        const pointerItem = new PopupMenu.PopupSwitchMenuItem(
            'Hide pointer', this._settings.get_boolean('hide-pointer'));
        pointerItem.connect('toggled', (item, state) =>
            this._settings.set_boolean('hide-pointer', state));
        this.menu.addMenuItem(pointerItem);

        const labelItem = new PopupMenu.PopupSwitchMenuItem(
            'Moving label', this._settings.get_boolean('moving-label'));
        labelItem.connect('toggled', (item, state) =>
            this._settings.set_boolean('moving-label', state));
        this.menu.addMenuItem(labelItem);

        // The keyboard shortcut and gsettings both write the same keys, so the
        // menu follows them rather than owning the values.
        this._settings.connectObject(
            'changed::curtain-opacity', () => {
                // The slider itself owns the key while it is being dragged.
                if (this._writingOpacity)
                    return;

                const percent = this._settings.get_int('curtain-opacity');
                const value = sliderFromPercent(percent);
                if (Math.abs(this._slider.value - value) > 0.001) {
                    this._syncingSlider = true;
                    try {
                        this._slider.value = value;
                    } finally {
                        this._syncingSlider = false;
                    }
                }

                this._showPreview(percent);
            },
            'changed::hide-pointer', () =>
                pointerItem.setToggleState(
                    this._settings.get_boolean('hide-pointer')),
            'changed::moving-label', () =>
                labelItem.setToggleState(
                    this._settings.get_boolean('moving-label')),
            this);

        this.menu.connectObject('open-state-changed', (menu, isOpen) => {
            if (isOpen)
                return;

            const event = Clutter.get_current_event();
            this._menuCloseEventTime = event ? event.get_time() : 0;

            // The slider can be mid-drag if the menu closes underneath it.
            // Commit the value before tearing the preview down.
            if (this._sliderDragging) {
                this._sliderDragging = false;
                this._setCurtainOpacity(
                    percentFromSlider(this._slider.value));
            }

            this._destroyPreview();
        }, this);
    }

    _setCurtainOpacity(percent) {
        if (percent === this._settings.get_int('curtain-opacity'))
            return;

        this._writingOpacity = true;
        try {
            this._settings.set_int('curtain-opacity', percent);
        } finally {
            this._writingOpacity = false;
        }
    }

    // Dragging the slider dims the screen behind the open menu, so the dim
    // level can be judged by eye while the menu stays above it.
    _showPreview(percent) {
        if (!this.menu.isOpen)
            return;

        if (!this._preview) {
            this._preview = new St.Widget({
                style_class: 'blank-screen-curtain',
                reactive: false,
                opacity: 0,
            });
            sizeToStage(this._preview);
            Main.layoutManager.uiGroup.add_child(this._preview);
            Main.layoutManager.uiGroup.set_child_below_sibling(
                this._preview, this.menu.actor);
            Main.layoutManager.connectObject('monitors-changed',
                () => sizeToStage(this._preview), this._preview);
        }

        this._preview.opacity = opacityFromPercent(percent);
    }

    _destroyPreview() {
        if (this._preview) {
            this._preview.destroy();
            this._preview = null;
        }
    }
});
