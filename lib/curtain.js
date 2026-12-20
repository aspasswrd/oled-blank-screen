// SPDX-FileCopyrightText: 2026 Michael Quigley
// SPDX-FileCopyrightText: 2026 aspasswrd
// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {DvdLabel} from './dvdLabel.js';
import {opacityFromPercent, sizeToStage} from './utils.js';

export class Curtain {
    constructor(settings) {
        this._settings = settings;
        this._widget = null;
        this._grab = null;
        this._armedAt = null;
        this._pointerHidden = false;
        this._label = null;
    }

    blank(duration = this._settings.get_int('fade-duration')) {
        if (this._widget)
            return;

        const widget = new St.Widget({
            style_class: 'blank-screen-curtain',
            reactive: true,
            can_focus: true,
            opacity: 0,
        });
        sizeToStage(widget);

        Main.layoutManager.uiGroup.add_child(widget);
        Main.layoutManager.uiGroup.set_child_above_sibling(widget, null);

        let grab = null;
        try {
            grab = Main.pushModal(widget, {
                actionMode: Shell.ActionMode.SYSTEM_MODAL,
            });

            // A partial grab means someone else already owns the pointer or
            // keyboard (an open menu, a drag in flight). Better to decline than
            // to put up a curtain we can't reliably take down.
            if (!grab || !this._holdsWholeSeat(grab))
                throw new Error('the shell would not hand over the whole seat');
        } catch (e) {
            if (grab)
                Main.popModal(grab);
            widget.destroy();
            logError(e, 'blank-screen: declined to raise the curtain');
            return;
        }

        this._widget = widget;
        this._grab = grab;

        try {
            widget.connectObject('event',
                (actor, event) => this._onEvent(event), widget);
            widget.grab_key_focus();

            Main.layoutManager.connectObject('monitors-changed',
                () => this._onMonitorsChanged(), widget);

            if (Main.screenShield) {
                Main.screenShield.connectObject('active-changed',
                    () => this._unblank(), widget);
            }

            this._setPointerHidden(true);
            const [x, y] = global.get_pointer();
            this._armedAt = {
                x,
                y,
                threshold: this._settings.get_int('motion-threshold'),
            };

            widget.ease({
                opacity: opacityFromPercent(
                    this._settings.get_int('curtain-opacity')),
                duration,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });

            this.syncLabel();
        } catch (e) {
            logError(e, 'blank-screen: could not raise the curtain');
            this._unblank();
        }
    }

    syncPointerVisibility() {
        if (this._widget)
            this._setPointerHidden(this._settings.get_boolean('hide-pointer'));
    }

    syncLabel() {
        if (!this._widget)
            return;

        const wanted = this._settings.get_boolean('moving-label');
        if (wanted && !this._label)
            this._label = new DvdLabel(this._widget);
        else if (!wanted && this._label)
            this._stopLabel();
    }

    destroy() {
        this._unblank();
        this._stopLabel();
        this._settings = null;
    }

    _stopLabel() {
        if (this._label) {
            this._label.destroy();
            this._label = null;
        }
    }

    _onMonitorsChanged() {
        sizeToStage(this._widget);
        if (this._label)
            this._label.relayout();
    }

    _holdsWholeSeat(grab) {
        // get_seat_state() and ClutterGrabState were both dropped in GNOME 50.
        // is_revoked() survives back to 46, so probe for the API rather than
        // reading the shell version.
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

        case Clutter.EventType.ENTER:
        case Clutter.EventType.LEAVE:
            return Clutter.EVENT_PROPAGATE;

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

    _setPointerHidden(hidden, widget = this._widget) {
        // Tracked as state rather than re-read from the setting, so toggling
        // hide-pointer while the curtain is up can't lose the restore.
        if (hidden === this._pointerHidden)
            return;

        if (hidden && !this._settings?.get_boolean('hide-pointer'))
            return;

        // Both branches below blank the cursor sprite. Pointer visibility is
        // off limits: mutter treats an invisible pointer as an absent one and
        // stops delivering motion, so hiding that way costs wake-on-movement.
        try {
            if (global.display.set_cursor) {
                // 46 through 49, a display-wide root cursor. BLANK was renamed
                // out in 48, where NONE maps to the same blank images.
                global.display.set_cursor(hidden
                    ? (Meta.Cursor.BLANK ?? Meta.Cursor.NONE)
                    : Meta.Cursor.DEFAULT);
            } else if (widget?.set_cursor_type && Clutter.CursorType) {
                // 50 put the cursor on the actor instead, which lives and dies
                // with the curtain rather than being global state to restore.
                widget.set_cursor_type(hidden
                    ? Clutter.CursorType.NONE
                    : Clutter.CursorType.INHERIT);
            }

            this._pointerHidden = hidden;
        } catch (e) {
            logError(e, 'blank-screen: could not change the pointer');
        }
    }

    _unblank() {
        const widget = this._widget;
        const grab = this._grab;

        if (!widget)
            return;

        this._stopLabel();
        this._widget = null;
        this._grab = null;
        this._armedAt = null;

        // Passed explicitly... _widget is already null by here, and on 50 the
        // cursor lives on the actor.
        this._setPointerHidden(false, widget);

        try {
            widget.reactive = false;
            if (grab)
                Main.popModal(grab);
        } catch (e) {
            logError(e, 'blank-screen: could not tear down the curtain cleanly');
        } finally {
            widget.destroy();
        }
    }
}
