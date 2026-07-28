// SPDX-FileCopyrightText: 2026 Michael Quigley
// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

const INDICATOR_ROLE = 'blank-screen';
const KEYBINDING = 'blank-screen';

const BlankIndicator = GObject.registerClass(
class BlankIndicator extends PanelMenu.Button {
    _init(onActivate) {
        // third argument is dontCreateMenu... clicking raises the curtain
        // directly rather than dropping a menu.
        super._init(0.0, 'Blank Screen', true);

        this.add_child(new St.Icon({
            icon_name: 'view-conceal-symbolic',
            style_class: 'system-status-icon',
        }));

        this.connect('button-press-event', () => {
            onActivate();
            return Clutter.EVENT_STOP;
        });

        this.connect('touch-event', (actor, event) => {
            if (event.type() !== Clutter.EventType.TOUCH_BEGIN)
                return Clutter.EVENT_PROPAGATE;
            onActivate();
            return Clutter.EVENT_STOP;
        });

        this.connect('key-press-event', (actor, event) => {
            const symbol = event.get_key_symbol();
            if (symbol !== Clutter.KEY_Return &&
                symbol !== Clutter.KEY_KP_Enter &&
                symbol !== Clutter.KEY_space)
                return Clutter.EVENT_PROPAGATE;
            onActivate();
            return Clutter.EVENT_STOP;
        });
    }
});

export default class BlankScreenExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._curtain = null;
        this._grab = null;
        this._armed = false;
        this._armedAt = null;
        this._pointerHidden = false;
        this._monitorsChangedId = 0;
        this._shieldChangedId = 0;

        Main.wm.addKeybinding(
            KEYBINDING,
            this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => this.blank());

        this._indicatorChangedId = this._settings.connect(
            'changed::show-indicator', () => this._syncIndicator());
        this._syncIndicator();
    }

    disable() {
        // Tear the curtain down without animating... disable() can run during
        // lock or shutdown, and leaving a modal grab behind would wedge the
        // session.
        this._unblank(false);

        Main.wm.removeKeybinding(KEYBINDING);

        if (this._indicatorChangedId) {
            this._settings.disconnect(this._indicatorChangedId);
            this._indicatorChangedId = 0;
        }

        this._indicator?.destroy();
        this._indicator = null;
        this._settings = null;
    }

    _syncIndicator() {
        const wanted = this._settings.get_boolean('show-indicator');

        if (wanted && !this._indicator) {
            this._indicator = new BlankIndicator(() => this.blank());
            Main.panel.addToStatusArea(INDICATOR_ROLE, this._indicator);
        } else if (!wanted && this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }

    blank() {
        if (this._curtain)
            return;

        const curtain = new St.Widget({
            style_class: 'blank-screen-curtain',
            reactive: true,
            can_focus: true,
            opacity: 0,
        });
        this._sizeToStage(curtain);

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
        this._armed = false;
        this._armedAt = null;

        try {
            curtain.connect('event', (actor, event) => this._onEvent(event));
            curtain.grab_key_focus();

            this._monitorsChangedId = Main.layoutManager.connect(
                'monitors-changed', () => this._sizeToStage(this._curtain));

            // If the real screen shield comes up underneath us, get out of its
            // way.
            if (Main.screenShield) {
                this._shieldChangedId = Main.screenShield.connect(
                    'active-changed', () => this._unblank(false));
            }

            this._setPointerHidden(true);

            const duration = this._settings.get_int('fade-duration');
            curtain.ease({
                opacity: 255,
                duration,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => this._arm(),
            });
        } catch (e) {
            // Past this point _unblank() owns the teardown, and it has to run
            // for the same reason the branch above does.
            logError(e, 'blank-screen: could not raise the curtain');
            this._unblank(false);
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

    _sizeToStage(curtain) {
        if (!curtain)
            return;

        curtain.set_position(0, 0);
        curtain.set_size(global.stage.width, global.stage.height);
    }

    _arm() {
        if (!this._curtain)
            return;

        this._armed = true;

        const [x, y] = global.get_pointer();
        this._armedAt = {x, y};
    }

    _onEvent(event) {
        // Everything is swallowed, armed or not... a keystroke during the fade
        // must not leak through to whatever window had focus.
        switch (event.type()) {
        case Clutter.EventType.KEY_PRESS:
        case Clutter.EventType.BUTTON_PRESS:
        case Clutter.EventType.TOUCH_BEGIN:
        case Clutter.EventType.SCROLL:
            if (this._armed)
                this._unblank(true);
            return Clutter.EVENT_STOP;

        case Clutter.EventType.MOTION:
        case Clutter.EventType.TOUCH_UPDATE:
            if (this._armed && this._movedFarEnough(event))
                this._unblank(true);
            return Clutter.EVENT_STOP;

        default:
            return Clutter.EVENT_STOP;
        }
    }

    _movedFarEnough(event) {
        if (!this._armedAt)
            return true;

        const threshold = this._settings.get_int('motion-threshold');
        if (threshold === 0)
            return true;

        const [x, y] = event.get_coords();
        const dx = x - this._armedAt.x;
        const dy = y - this._armedAt.y;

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

    _unblank(animate) {
        const curtain = this._curtain;
        const grab = this._grab;

        if (!curtain)
            return;

        this._curtain = null;
        this._grab = null;
        this._armed = false;
        this._armedAt = null;

        if (this._monitorsChangedId) {
            Main.layoutManager.disconnect(this._monitorsChangedId);
            this._monitorsChangedId = 0;
        }

        if (this._shieldChangedId) {
            Main.screenShield.disconnect(this._shieldChangedId);
            this._shieldChangedId = 0;
        }

        // Passed explicitly... _curtain is already null by here, and on 50 the
        // cursor lives on the actor.
        this._setPointerHidden(false, curtain);

        // Hand input back before the fade, so the session is live again the
        // instant the key lands rather than a fade-length later.
        curtain.reactive = false;
        if (grab)
            Main.popModal(grab);

        if (!animate) {
            curtain.destroy();
            return;
        }

        curtain.ease({
            opacity: 0,
            duration: this._settings.get_int('fade-duration'),
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => curtain.destroy(),
        });
    }
}
