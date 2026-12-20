// SPDX-FileCopyrightText: 2026 Michael Quigley
// SPDX-FileCopyrightText: 2026 aspasswrd
// SPDX-License-Identifier: GPL-2.0-or-later
//
// A fork of Blank Screen by Michael Quigley:
// https://github.com/michaelquigley/gnome-blank-screen
// Modified by aspasswrd in 2026.

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Curtain} from './lib/curtain.js';
import {BlankIndicator} from './lib/indicator.js';

const INDICATOR_ROLE = 'blank-screen';
const KEYBINDING = 'blank-screen';

export default class OledBlankScreenExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._curtain = new Curtain(this._settings);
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
                this._curtain.syncPointerVisibility();
            });
        this._labelChangedId = this._settings.connect(
            'changed::moving-label', () => {
                this._curtain.syncLabel();
            });

        this._syncIndicator();
        this._syncIdleWatch();
    }

    disable() {
        this._curtain.destroy();
        this._curtain = null;
        this._removeIdleWatch();

        if (this._indicatorChangedId) {
            this._settings.disconnect(this._indicatorChangedId);
            this._indicatorChangedId = 0;
        }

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

        this._idleMonitor = null;
        Main.wm.removeKeybinding(KEYBINDING);

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }

        this._settings = null;
    }

    blank() {
        this._curtain.blank();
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
                this._curtain.blank(
                    this._settings.get_int('idle-fade-duration'));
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
}
