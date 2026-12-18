// SPDX-FileCopyrightText: 2026 Michael Quigley
// SPDX-FileCopyrightText: 2026 aspasswrd
// SPDX-License-Identifier: GPL-2.0-or-later
//
// A fork of Blank Screen by Michael Quigley:
// https://github.com/michaelquigley/gnome-blank-screen
// Modified by aspasswrd in 2026.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Slider from 'resource:///org/gnome/shell/ui/slider.js';

const INDICATOR_ROLE = 'blank-screen';
const KEYBINDING = 'blank-screen';

// Floor for the dim, in percent. A curtain much fainter than this still
// swallows every event, and a screen that looks live but answers nothing reads
// as a wedged session rather than as a setting you got wrong.
const MIN_OPACITY = 10;

const LABEL_TEXT = 'OLED Blank Screen';
const LABEL_SPEED = 80;
// Coprime odd ratios keep the component speeds constant while still landing
// on the screen corners exactly. p,q >= 3 means a few wall bounces happen
// before each corner instead of flying straight from corner to corner.
const CORNER_TRACKS = [
    [3, 5], [3, 7], [5, 7], [5, 3], [7, 5],
];

function opacityFromPercent(percent) {
    return Math.round(Math.max(percent, MIN_OPACITY) * 255 / 100);
}

function sliderFromPercent(percent) {
    return (Math.max(percent, MIN_OPACITY) - MIN_OPACITY) / (100 - MIN_OPACITY);
}

function percentFromSlider(value) {
    return Math.round(MIN_OPACITY + (value * (100 - MIN_OPACITY)));
}

function sizeToStage(actor) {
    if (!actor)
        return;

    actor.set_position(0, 0);
    actor.set_size(global.stage.width, global.stage.height);
}

const BlankIndicator = GObject.registerClass(
class BlankIndicator extends PanelMenu.Button {
    _init(settings, onActivate) {
        // third argument is dontCreateMenu, so the base class doesn't wire a
        // menu to a plain click... the menu below is attached by hand and lives
        // on the secondary button, leaving a left click to raise the curtain.
        super._init(0.0, 'OLED Blank Screen', true);
        this.add_style_class_name('blank-screen-indicator');

        this._settings = settings;
        this._onActivate = onActivate;
        this._preview = null;
        this._previewMonitorsId = 0;
        this._sliderDragging = false;
        this._writingOpacity = false;
        this._syncingSlider = false;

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

        this.connect('destroy', () => this._destroyPreview());
    }

    // The base class turns a button press into a menu toggle, in vfunc_event on
    // 46 through 50 and through a click gesture on 51. Both are headed off
    // here: this runs before the per-type signals, and stopping the event keeps
    // the base handling from seeing it at all.
    vfunc_event(event) {
        const type = event.type();

        if (type === Clutter.EventType.BUTTON_PRESS) {
            if (event.get_button() === Clutter.BUTTON_SECONDARY)
                this.menu.toggle();
            else
                this._onActivate();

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

        this.menu.connect('open-state-changed', (menu, isOpen) => {
            if (isOpen)
                return;

            // The slider can be mid-drag if the menu closes underneath it.
            // Commit the value before tearing the preview down.
            if (this._sliderDragging) {
                this._sliderDragging = false;
                this._setCurtainOpacity(
                    percentFromSlider(this._slider.value));
            }

            this._destroyPreview();
        });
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

    // Dragging the slider dims the screen behind the open menu. Without it the
    // only way to judge a dim level is to blank, look, and unblank to adjust...
    // which is a poor way to drive something you're meant to set by feel.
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

            // Under the menu, so the slider stays legible on top of what it's
            // describing. Non-reactive, and no grab of its own... this one is a
            // picture of the curtain rather than the curtain.
            Main.layoutManager.uiGroup.set_child_below_sibling(
                this._preview, this.menu.actor);

            this._previewMonitorsId = Main.layoutManager.connect(
                'monitors-changed', () => sizeToStage(this._preview));
        }

        this._preview.opacity = opacityFromPercent(percent);
    }

    _destroyPreview() {
        if (this._previewMonitorsId) {
            Main.layoutManager.disconnect(this._previewMonitorsId);
            this._previewMonitorsId = 0;
        }

        this._preview?.destroy();
        this._preview = null;
    }
});

export default class BlankScreenExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._curtain = null;
        this._grab = null;
        this._armedAt = null;
        this._pointerHidden = false;
        this._monitorsChangedId = 0;
        this._shieldChangedId = 0;
        this._curtainLabel = null;
        this._labelTimeline = null;
        this._labelFrameId = 0;
        this._labelX = 0;
        this._labelY = 0;
        this._labelVX = 0;
        this._labelVY = 0;
        this._labelWidth = 0;
        this._labelHeight = 0;
        this._labelLastTick = 0;
        this._indicator = null;
        this._indicatorChangedId = 0;
        this._idleDelayChangedId = 0;
        this._hidePointerChangedId = 0;
        this._labelChangedId = 0;
        this._idleMonitor = global.backend.get_core_idle_monitor();
        this._idleWatchId = 0;

        Main.wm.addKeybinding(
            KEYBINDING,
            this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => this.blank());

        this._indicatorChangedId = this._settings.connect(
            'changed::show-indicator', () => this._syncIndicator());
        this._idleDelayChangedId = this._settings.connect(
            'changed::idle-delay', () => this._syncIdleWatch());
        this._hidePointerChangedId = this._settings.connect(
            'changed::hide-pointer', () => {
                if (this._curtain)
                    this._setPointerHidden(
                        this._settings.get_boolean('hide-pointer'));
            });
        this._labelChangedId = this._settings.connect(
            'changed::moving-label', () => {
                if (this._curtain)
                    this._syncCurtainLabel();
            });
        this._syncIndicator();
        this._syncIdleWatch();
    }

    disable() {
        this._unblank();
        this._removeIdleWatch();

        if (this._idleDelayChangedId) {
            this._settings.disconnect(this._idleDelayChangedId);
            this._idleDelayChangedId = 0;
        }

        if (this._hidePointerChangedId) {
            this._settings.disconnect(this._hidePointerChangedId);
            this._hidePointerChangedId = 0;
        }

        if (this._labelChangedId) {
            this._settings.disconnect(this._labelChangedId);
            this._labelChangedId = 0;
        }

        if (this._indicatorChangedId) {
            this._settings.disconnect(this._indicatorChangedId);
            this._indicatorChangedId = 0;
        }

        this._idleMonitor = null;

        Main.wm.removeKeybinding(KEYBINDING);

        this._indicator?.destroy();
        this._indicator = null;
        this._settings = null;
    }

    _removeIdleWatch() {
        if (this._idleWatchId) {
            this._idleMonitor.remove_watch(this._idleWatchId);
            this._idleWatchId = 0;
        }
    }

    _syncIdleWatch() {
        this._removeIdleWatch();
        const delay = this._settings.get_uint('idle-delay');
        if (delay === 0)
            return;

        this._idleWatchId = this._idleMonitor.add_idle_watch(delay * 1000, () => {
            if (!Main.screenShield?.active)
                this.blank(this._settings.get_int('idle-fade-duration'));
        });
    }

    _syncIndicator() {
        const wanted = this._settings.get_boolean('show-indicator');

        if (wanted && !this._indicator) {
            this._indicator = new BlankIndicator(
                this._settings, () => this.blank());
            Main.panel.addToStatusArea(INDICATOR_ROLE, this._indicator);
        } else if (!wanted && this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }

    blank(duration = this._settings.get_int('fade-duration')) {
        if (this._curtain)
            return;

        const curtain = new St.Widget({
            style_class: 'blank-screen-curtain',
            reactive: true,
            can_focus: true,
            opacity: 0,
        });
        sizeToStage(curtain);

        Main.layoutManager.uiGroup.add_child(curtain);
        Main.layoutManager.uiGroup.set_child_above_sibling(curtain, null);

        let grab = null;
        try {
            grab = Main.pushModal(curtain, {
                actionMode: Shell.ActionMode.SYSTEM_MODAL,
            });

            // A partial grab means someone else already owns the pointer or
            // keyboard (an open menu, a drag in flight). Better to decline than
            // to put up a curtain we can't reliably take down.
            if (!grab || !this._holdsWholeSeat(grab))
                throw new Error('the shell would not hand over the whole seat');
        } catch (e) {
            // Nothing is wired up yet, so unwinding by hand is the whole
            // cleanup. Getting this wrong leaves a modal grab on an actor that
            // can't be dismissed, which wedges the session until you switch
            // VTs... hence the belt and braces.
            if (grab)
                Main.popModal(grab);
            curtain.destroy();
            logError(e, 'blank-screen: declined to raise the curtain');
            return;
        }

        this._curtain = curtain;
        this._grab = grab;

        try {
            curtain.connect('event', (actor, event) => this._onEvent(event));
            curtain.grab_key_focus();

            this._monitorsChangedId = Main.layoutManager.connect(
                'monitors-changed', () => this._onCurtainMonitorsChanged());

            // If the real screen shield comes up underneath us, get out of its
            // way.
            if (Main.screenShield) {
                this._shieldChangedId = Main.screenShield.connect(
                    'active-changed', () => this._unblank());
            }

            this._setPointerHidden(true);
            const [x, y] = global.get_pointer();
            this._armedAt = {
                x,
                y,
                threshold: this._settings.get_int('motion-threshold'),
            };

            curtain.ease({
                opacity: opacityFromPercent(
                    this._settings.get_int('curtain-opacity')),
                duration,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });

            this._syncCurtainLabel();
        } catch (e) {
            // Past this point _unblank() owns the teardown, and it has to run
            // for the same reason the branch above does.
            logError(e, 'blank-screen: could not raise the curtain');
            this._unblank();
        }
    }

    _holdsWholeSeat(grab) {
        // get_seat_state() and ClutterGrabState were both dropped in GNOME 50.
        // is_revoked() is the surviving way to ask whether someone else is
        // holding the input, and it goes back to 46, so the feature check
        // rather than the version is what picks the branch.
        if (grab.get_seat_state)
            return grab.get_seat_state() === Clutter.GrabState.ALL;

        return !grab.is_revoked();
    }

    _onEvent(event) {
        // A press cancels even an in-progress fade. Ignore releases so the
        // shortcut or panel click that raised the curtain doesn't dismiss it,
        // and ignore auto-repeat so holding the shortcut doesn't either.
        switch (event.type()) {
        case Clutter.EventType.KEY_PRESS:
            if (event.get_flags() & Clutter.EventFlags.FLAG_REPEATED)
                return Clutter.EVENT_STOP;
            this._unblank();
            return Clutter.EVENT_STOP;

        case Clutter.EventType.BUTTON_PRESS:
        case Clutter.EventType.TOUCH_BEGIN:
        case Clutter.EventType.SCROLL:
            this._unblank();
            return Clutter.EVENT_STOP;

        case Clutter.EventType.MOTION:
        case Clutter.EventType.TOUCH_UPDATE:
            if (this._movedFarEnough(event))
                this._unblank();
            return Clutter.EVENT_STOP;

        default:
            return Clutter.EVENT_STOP;
        }
    }

    _movedFarEnough(event) {
        if (!this._armedAt)
            return true;

        const {x: armedX, y: armedY, threshold} = this._armedAt;
        if (threshold === 0)
            return true;

        const [x, y] = event.get_coords();
        const dx = x - armedX;
        const dy = y - armedY;

        return (dx * dx) + (dy * dy) >= threshold * threshold;
    }

    _setPointerHidden(hidden, curtain = this._curtain) {
        // Tracked as state rather than re-read from the setting, so toggling
        // hide-pointer while the curtain is up can't lose the restore.
        if (hidden === this._pointerHidden)
            return;

        if (hidden && !this._settings?.get_boolean('hide-pointer'))
            return;

        // Both branches below blank the cursor *sprite*. Pointer visibility,
        // which is the other obvious lever, is off limits at every version:
        // mutter treats an invisible pointer as an absent one and stops handing
        // motion to any actor, so hiding that way costs the wake-on-movement.
        //
        // Cosmetic either way, so it never gets to take the curtain down.
        try {
            if (global.display.set_cursor) {
                // 46 through 49, a display-wide root cursor. BLANK was renamed
                // out in 48, where NONE maps to the same blank images.
                global.display.set_cursor(hidden
                    ? (Meta.Cursor.BLANK ?? Meta.Cursor.NONE)
                    : Meta.Cursor.DEFAULT);
            } else if (curtain?.set_cursor_type && Clutter.CursorType) {
                // 50 dropped that call and put the cursor on the actor instead,
                // which suits us better anyway... it lives and dies with the
                // curtain rather than being global state to put back.
                curtain.set_cursor_type(hidden
                    ? Clutter.CursorType.NONE
                    : Clutter.CursorType.INHERIT);
            }

            this._pointerHidden = hidden;
        } catch (e) {
            logError(e, 'blank-screen: could not change the pointer');
        }
    }

    _onCurtainMonitorsChanged() {
        sizeToStage(this._curtain);
        this._relayoutCurtainLabel();
    }

    _measureCurtainLabel() {
        if (!this._curtainLabel)
            return;

        const [, width] = this._curtainLabel.get_preferred_width(-1);
        const [, height] = this._curtainLabel.get_preferred_height(width);
        this._labelWidth = width;
        this._labelHeight = height;
    }

    _relayoutCurtainLabel() {
        if (!this._curtainLabel || !this._curtain)
            return;

        this._measureCurtainLabel();
        this._resetCurtainLabelMotion();
    }

    _resetCurtainLabelMotion() {
        this._measureCurtainLabel();

        const maxX = Math.max(this._curtain.width - this._labelWidth, 0);
        const maxY = Math.max(this._curtain.height - this._labelHeight, 0);
        this._labelX = maxX / 2;
        this._labelY = maxY / 2;

        const suitableTracks = CORNER_TRACKS.filter(([p, q]) => {
            const dx = p * maxX;
            const dy = q * maxY;
            return Math.min(dx, dy) >= 0.35 * Math.max(dx, dy);
        });
        const tracks = suitableTracks.length > 0
            ? suitableTracks
            : CORNER_TRACKS;
        const [p, q] = tracks[Math.floor(Math.random() * tracks.length)];
        const dx = p * maxX;
        const dy = q * maxY;
        const norm = Math.hypot(dx, dy);
        const vx = norm > 0 ? LABEL_SPEED * dx / norm : 0;
        const vy = norm > 0 ? LABEL_SPEED * dy / norm : 0;

        this._labelVX = Math.random() < 0.5 ? -vx : vx;
        this._labelVY = Math.random() < 0.5 ? -vy : vy;
        this._labelLastTick = GLib.get_monotonic_time() / 1e6;
        this._curtainLabel.set_position(this._labelX, this._labelY);
    }

    _startCurtainLabel(curtain) {
        this._stopCurtainLabel();

        const label = new St.Label({
            text: LABEL_TEXT,
            style_class: 'blank-screen-label',
            reactive: false,
            can_focus: false,
        });
        curtain.add_child(label);
        this._curtainLabel = label;

        this._resetCurtainLabelMotion();
        this._labelTimeline = new Clutter.Timeline({
            duration: 1000,
            repeat_count: -1,
            actor: curtain,
        });
        this._labelFrameId = this._labelTimeline.connect(
            'new-frame', () => this._stepCurtainLabel());
        this._labelTimeline.start();
    }

    _stopCurtainLabel() {
        if (this._labelTimeline) {
            if (this._labelFrameId) {
                this._labelTimeline.disconnect(this._labelFrameId);
                this._labelFrameId = 0;
            }
            this._labelTimeline.stop();
            this._labelTimeline = null;
        }

        this._curtainLabel?.destroy();
        this._curtainLabel = null;
    }

    _syncCurtainLabel() {
        if (!this._curtain)
            return;

        const wanted = this._settings.get_boolean('moving-label');
        if (wanted && !this._curtainLabel)
            this._startCurtainLabel(this._curtain);
        else if (!wanted && this._curtainLabel)
            this._stopCurtainLabel();
    }

    _stepCurtainLabel() {
        if (!this._curtainLabel || !this._curtain)
            return;

        const now = GLib.get_monotonic_time() / 1e6;
        const dt = Math.min(Math.max(now - this._labelLastTick, 0), 0.1);
        this._labelLastTick = now;

        const maxX = Math.max(this._curtain.width - this._labelWidth, 0);
        const maxY = Math.max(this._curtain.height - this._labelHeight, 0);

        const stepX = Math.abs(this._labelVX) * dt;
        const stepY = Math.abs(this._labelVY) * dt;

        this._labelX += this._labelVX * dt;
        this._labelY += this._labelVY * dt;

        let hitX = false;
        let hitY = false;

        if (this._labelVX < 0 && this._labelX <= 0) {
            this._labelX = 0;
            hitX = true;
        } else if (this._labelVX > 0 && this._labelX >= maxX) {
            this._labelX = maxX;
            hitX = true;
        }

        if (this._labelVY < 0 && this._labelY <= 0) {
            this._labelY = 0;
            hitY = true;
        } else if (this._labelVY > 0 && this._labelY >= maxY) {
            this._labelY = maxY;
            hitY = true;
        }

        if (hitX && !hitY) {
            if (this._labelVY < 0 && this._labelY <= stepY) {
                this._labelY = 0;
                hitY = true;
            } else if (this._labelVY > 0 &&
                this._labelY >= maxY - stepY) {
                this._labelY = maxY;
                hitY = true;
            }
        }

        if (hitY && !hitX) {
            if (this._labelVX < 0 && this._labelX <= stepX) {
                this._labelX = 0;
                hitX = true;
            } else if (this._labelVX > 0 &&
                this._labelX >= maxX - stepX) {
                this._labelX = maxX;
                hitX = true;
            }
        }

        if (hitX)
            this._labelVX = -this._labelVX;
        if (hitY)
            this._labelVY = -this._labelVY;

        this._curtainLabel.set_position(this._labelX, this._labelY);
    }

    _unblank() {
        const curtain = this._curtain;
        const grab = this._grab;

        if (!curtain)
            return;

        this._stopCurtainLabel();
        this._curtain = null;
        this._grab = null;
        this._armedAt = null;

        if (this._monitorsChangedId) {
            Main.layoutManager.disconnect(this._monitorsChangedId);
            this._monitorsChangedId = 0;
        }

        if (this._shieldChangedId) {
            Main.screenShield?.disconnect(this._shieldChangedId);
            this._shieldChangedId = 0;
        }

        // Passed explicitly... _curtain is already null by here, and on 50 the
        // cursor lives on the actor.
        this._setPointerHidden(false, curtain);

        try {
            curtain.reactive = false;
            if (grab)
                Main.popModal(grab);
        } catch (e) {
            logError(e, 'blank-screen: could not tear down the curtain cleanly');
        } finally {
            curtain.destroy();
        }
    }
}
