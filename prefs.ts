// SPDX-FileCopyrightText: 2026 aspasswrd
// SPDX-License-Identifier: GPL-3.0-or-later

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

function addSwitchRow(group: Adw.PreferencesGroup, settings: Gio.Settings,
    key: string, title: string, subtitle: string): void {
    const row = new Adw.ActionRow({title, subtitle});
    const toggle = new Gtk.Switch({
        valign: Gtk.Align.CENTER,
        active: settings.get_boolean(key),
    });
    settings.bind(key, toggle, 'active', Gio.SettingsBindFlags.DEFAULT);
    row.add_suffix(toggle);
    row.set_activatable_widget(toggle);
    group.add(row);
}

function addSpinRow(window: Adw.PreferencesWindow, group: Adw.PreferencesGroup,
    settings: Gio.Settings, key: string, type: 'i' | 'u', title: string,
    subtitle: string, lower: number, upper: number, step: number): void {
    const row = new Adw.ActionRow({title, subtitle});
    const spin = new Gtk.SpinButton({
        adjustment: new Gtk.Adjustment({
            lower,
            upper,
            step_increment: step,
            page_increment: step * 10,
        }),
        digits: 0,
        numeric: true,
        valign: Gtk.Align.CENTER,
    });

    const read = () => type === 'u'
        ? settings.get_uint(key)
        : settings.get_int(key);
    const write = (value: number) => type === 'u'
        ? settings.set_uint(key, value)
        : settings.set_int(key, value);

    spin.set_value(read());
    spin.connect('value-changed', () => write(spin.get_value_as_int()));

    const changedId = settings.connect(`changed::${key}`, () => {
        const value = read();
        if (spin.get_value_as_int() !== value)
            spin.set_value(value);
    });
    window.connect('close-request', () => {
        settings.disconnect(changedId);
        return false;
    });

    row.add_suffix(spin);
    row.set_activatable_widget(spin);
    group.add(row);
}

export default class OledBlankScreenPreferences extends ExtensionPreferences {
    override async fillPreferencesWindow(window: Adw.PreferencesWindow): Promise<void> {
        const settings = this.getSettings();
        window.set_default_size(600, 780);

        const page = new Adw.PreferencesPage();
        window.add(page);

        const general = new Adw.PreferencesGroup({title: 'General'});
        page.add(general);

        addSwitchRow(general, settings, 'moving-label', 'Moving label',
            'Drift a white label like a DVD logo to keep OLED static-image protection from engaging');
        addSwitchRow(general, settings, 'shade-pulse', 'Near-black pulse',
            'Briefly lift the curtain to #010101 at intervals to keep OLED static-image protection from engaging');
        addSwitchRow(general, settings, 'hide-pointer', 'Hide pointer',
            'Blank the mouse cursor while the curtain is up');
        addSwitchRow(general, settings, 'show-indicator', 'Show panel indicator',
            'Place a button in the top panel to raise the curtain');

        const timing = new Adw.PreferencesGroup({title: 'Timing'});
        page.add(timing);

        addSpinRow(window, timing, settings, 'idle-delay', 'u',
            'Idle delay', 'Seconds before the curtain appears; 0 disables idle activation',
            0, 86400, 30);
        addSpinRow(window, timing, settings, 'idle-fade-duration', 'i',
            'Idle fade duration', 'Milliseconds for the idle fade',
            0, 30000, 500);
        addSpinRow(window, timing, settings, 'fade-duration', 'i',
            'Manual fade duration', 'Milliseconds for shortcut or panel activation',
            0, 2000, 50);
        addSpinRow(window, timing, settings, 'motion-threshold', 'i',
            'Pointer motion threshold', 'Pixels the pointer must move before the curtain dismisses',
            0, 500, 1);
        addSpinRow(window, timing, settings, 'shade-pulse-interval', 'u',
            'Near-black pulse interval', 'Seconds between brief pulses to #010101',
            5, 3600, 5);

        const appearance = new Adw.PreferencesGroup({title: 'Appearance'});
        page.add(appearance);

        addSpinRow(window, appearance, settings, 'curtain-opacity', 'i',
            'Curtain opacity', 'Percentage; 100 is fully black, lower values dim',
            10, 100, 1);
    }
}
