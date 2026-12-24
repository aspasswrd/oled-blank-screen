// SPDX-FileCopyrightText: 2026 Michael Quigley
// SPDX-FileCopyrightText: 2026 aspasswrd
// SPDX-License-Identifier: GPL-3.0-or-later
//
// A fork of Blank Screen by Michael Quigley:
// https://github.com/michaelquigley/gnome-blank-screen
// Modified by aspasswrd in 2026.

import type Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Curtain} from './lib/curtain.js';
import {BlankIndicator} from './lib/indicator.js';

const INDICATOR_ROLE = 'blank-screen';
const KEYBINDING = 'blank-screen';

export default class OledBlankScreenExtension extends Extension {
    private _settings: Gio.Settings | null = null;
    private _curtain: Curtain | null = null;
    private _indicator: BlankIndicator | null = null;
    private _indicatorChangedId = 0;
    private _idleDelayChangedId = 0;
    private _hidePointerChangedId = 0;
    private _labelChangedId = 0;
    private _shadePulseChangedId = 0;
    private _shadePulseIntervalChangedId = 0;
    private _idleMonitor: Meta.IdleMonitor | null = null;
    private _idleWatchId = 0;

    override enable(): void {
        this._settings = this.getSettings();
        this._curtain = new Curtain(this._settings);
        this._idleMonitor = global.backend.get_core_idle_monitor();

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
                this._curtain?.syncPointerVisibility();
            });
        this._labelChangedId = this._settings.connect(
            'changed::moving-label', () => {
                this._curtain?.syncLabel();
            });
        this._shadePulseChangedId = this._settings.connect(
            'changed::shade-pulse', () => {
                this._curtain?.syncShadePulse();
            });
        this._shadePulseIntervalChangedId = this._settings.connect(
            'changed::shade-pulse-interval', () => {
                this._curtain?.syncShadePulse();
            });

        this._syncIndicator();
        this._syncIdleWatch();
    }

    override disable(): void {
        this._curtain?.destroy();
        this._curtain = null;
        this._removeIdleWatch();

        if (this._indicatorChangedId) {
            this._settings?.disconnect(this._indicatorChangedId);
            this._indicatorChangedId = 0;
        }

        if (this._idleDelayChangedId) {
            this._settings?.disconnect(this._idleDelayChangedId);
            this._idleDelayChangedId = 0;
        }

        if (this._hidePointerChangedId) {
            this._settings?.disconnect(this._hidePointerChangedId);
            this._hidePointerChangedId = 0;
        }

        if (this._labelChangedId) {
            this._settings?.disconnect(this._labelChangedId);
            this._labelChangedId = 0;
        }

        if (this._shadePulseChangedId) {
            this._settings?.disconnect(this._shadePulseChangedId);
            this._shadePulseChangedId = 0;
        }

        if (this._shadePulseIntervalChangedId) {
            this._settings?.disconnect(this._shadePulseIntervalChangedId);
            this._shadePulseIntervalChangedId = 0;
        }

        this._idleMonitor = null;
        Main.wm.removeKeybinding(KEYBINDING);

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }

        this._settings = null;
    }

    blank(): void {
        this._curtain?.blank();
    }

    private _removeIdleWatch(): void {
        if (this._idleWatchId) {
            this._idleMonitor?.remove_watch(this._idleWatchId);
            this._idleWatchId = 0;
        }
    }

    private _syncIdleWatch(): void {
        this._removeIdleWatch();
        const settings = this._settings;
        if (!settings || !this._idleMonitor)
            return;

        const delay = settings.get_uint('idle-delay');
        if (delay === 0)
            return;

        this._idleWatchId = this._idleMonitor.add_idle_watch(delay * 1000, () => {
            if (!Main.screenShield?.active)
                this._curtain?.blank(
                    settings.get_int('idle-fade-duration'));
        });
    }

    private _syncIndicator(): void {
        const settings = this._settings;
        if (!settings)
            return;

        const wanted = settings.get_boolean('show-indicator');

        if (wanted && !this._indicator) {
            this._indicator = new BlankIndicator(
                settings, () => this.blank());
            Main.panel.addToStatusArea(INDICATOR_ROLE, this._indicator);
        } else if (!wanted && this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }
}
