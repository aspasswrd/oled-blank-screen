// SPDX-FileCopyrightText: 2026 Michael Quigley
// SPDX-FileCopyrightText: 2026 aspasswrd
// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import type Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {DvdLabel} from './dvdLabel.js';
import {logCaughtError, opacityFromPercent, sizeToStage} from './utils.js';

const SHADE_PULSE_COLOR = '#010101';
const SHADE_PULSE_DURATION_MS = 1000;

type PointerOrigin = {x: number; y: number; threshold: number};

type LegacyGrab = Clutter.Grab & {get_seat_state?: () => number};
type LegacyDisplay = Meta.Display & {set_cursor?: (cursor: number) => void};
type LegacyCursor = {DEFAULT: number; BLANK?: number; NONE?: number};

export class Curtain {
    private _settings: Gio.Settings | null;
    private _widget: St.Widget | null = null;
    private _grab: Clutter.Grab | null = null;
    private _armedAt: PointerOrigin | null = null;
    private _pointerHidden = false;
    private _label: DvdLabel | null = null;
    private _shadePulseIntervalId = 0;
    private _shadePulseRestoreId = 0;

    constructor(settings: Gio.Settings) {
        this._settings = settings;
    }

    blank(duration?: number): void {
        const settings = this._settings;
        if (this._widget || !settings)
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

        let grab: Clutter.Grab | null = null;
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
            logCaughtError(e, 'blank-screen: declined to raise the curtain');
            return;
        }

        this._widget = widget;
        this._grab = grab;

        try {
            widget.connectObject('event',
                (_actor: Clutter.Actor, event: Clutter.Event) => this._onEvent(event), widget);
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
                threshold: settings.get_int('motion-threshold'),
            };

            widget.ease({
                opacity: opacityFromPercent(
                    settings.get_int('curtain-opacity')),
                duration: duration ?? settings.get_int('fade-duration'),
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });

            this.syncLabel();
            this.syncShadePulse();
        } catch (e) {
            logCaughtError(e, 'blank-screen: could not raise the curtain');
            this._unblank();
        }
    }

    syncPointerVisibility(): void {
        if (this._widget && this._settings)
            this._setPointerHidden(this._settings.get_boolean('hide-pointer'));
    }

    syncLabel(): void {
        if (!this._widget || !this._settings)
            return;

        const wanted = this._settings.get_boolean('moving-label');
        if (wanted && !this._label)
            this._label = new DvdLabel(this._widget);
        else if (!wanted && this._label)
            this._stopLabel();
    }

    syncShadePulse(): void {
        this._stopShadePulse();
        const settings = this._settings;
        if (!this._widget || !settings ||
            !settings.get_boolean('shade-pulse'))
            return;

        const interval = settings.get_uint('shade-pulse-interval');
        this._shadePulseIntervalId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT, Math.max(interval, 1), () => {
                this._pulseShade();
                return GLib.SOURCE_CONTINUE;
            });
    }

    destroy(): void {
        this._unblank();
        this._stopLabel();
        this._stopShadePulse();
        this._settings = null;
    }

    private _pulseShade(): void {
        const widget = this._widget;
        if (!widget)
            return;

        if (this._shadePulseRestoreId) {
            GLib.source_remove(this._shadePulseRestoreId);
            this._shadePulseRestoreId = 0;
        }

        widget.set_style(`background-color: ${SHADE_PULSE_COLOR};`);
        this._shadePulseRestoreId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT, SHADE_PULSE_DURATION_MS, () => {
                this._shadePulseRestoreId = 0;
                this._widget?.set_style(null);
                return GLib.SOURCE_REMOVE;
            });
    }

    private _stopShadePulse(): void {
        if (this._shadePulseIntervalId) {
            GLib.source_remove(this._shadePulseIntervalId);
            this._shadePulseIntervalId = 0;
        }
        if (this._shadePulseRestoreId) {
            GLib.source_remove(this._shadePulseRestoreId);
            this._shadePulseRestoreId = 0;
        }
        this._widget?.set_style(null);
    }

    private _stopLabel(): void {
        const label = this._label;
        this._label = null;
        label?.destroy();
    }

    private _onMonitorsChanged(): void {
        sizeToStage(this._widget);
        if (this._label)
            this._label.relayout();
    }

    private _holdsWholeSeat(grab: LegacyGrab): boolean {
        // get_seat_state() and ClutterGrabState were both dropped in GNOME 50.
        // is_revoked() survives back to 46, so probe for the API rather than
        // reading the shell version.
        if (grab.get_seat_state) {
            const {GrabState} = Clutter as typeof Clutter & {GrabState: {ALL: number}};
            return grab.get_seat_state() === GrabState.ALL;
        }

        return !grab.is_revoked();
    }

    private _onEvent(event: Clutter.Event): boolean {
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

    private _movedFarEnough(event: Clutter.Event): boolean {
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

    private _setPointerHidden(hidden: boolean, widget = this._widget): void {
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
            const display: LegacyDisplay = global.display;
            // 46 through 49, a display-wide root cursor. BLANK was renamed
            // out in 48, where NONE maps to the same blank images.
            const {BLANK, NONE, DEFAULT} = Meta.Cursor as unknown as LegacyCursor;
            const cursor = hidden ? BLANK ?? NONE : DEFAULT;

            if (display.set_cursor && cursor !== undefined) {
                display.set_cursor(cursor);
            } else if (widget?.set_cursor_type && Clutter.CursorType) {
                // 50 put the cursor on the actor instead, which lives and dies
                // with the curtain rather than being global state to restore.
                widget.set_cursor_type(hidden
                    ? Clutter.CursorType.NONE
                    : Clutter.CursorType.INHERIT);
            } else {
                logCaughtError(new Error('no usable cursor API'),
                    'blank-screen: could not change the pointer');
                return;
            }

            this._pointerHidden = hidden;
        } catch (e) {
            logCaughtError(e, 'blank-screen: could not change the pointer');
        }
    }

    private _unblank(): void {
        const widget = this._widget;
        const grab = this._grab;

        if (!widget)
            return;

        this._stopShadePulse();
        this._widget = null;
        this._grab = null;
        this._armedAt = null;

        try {
            this._stopLabel();
        } catch (e) {
            logCaughtError(e, 'blank-screen: could not stop the moving label');
        }

        try {
            try {
                this._setPointerHidden(false, widget);
                widget.reactive = false;
            } finally {
                if (grab)
                    Main.popModal(grab);
            }
        } catch (e) {
            logCaughtError(e, 'blank-screen: could not tear down the curtain cleanly');
        } finally {
            widget.destroy();
        }
    }
}
