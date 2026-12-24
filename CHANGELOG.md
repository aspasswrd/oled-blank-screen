# Changelog

## 0.4.0

- Add a near-black shade pulse mode that briefly lifts the black curtain to `#010101` every five minutes by default to keep OLED static-image protection from engaging.
- Make the pulse interval configurable from the panel menu and preferences.
- Rewrite the extension in TypeScript and build the package with npm.
- Add pre-commit checks for types, GSettings schema, and Shexli findings.
- Close the panel menu before activating “Blank now”.
- Ignore external opacity changes while dragging the dim slider.
- Harden cursor restoration and error reporting.
- Reduce the preferences window height.
- Relicense the project under GPL-3.0-or-later.

## 0.3.2

- Propagate pointer enter/leave events from the curtain to avoid Clutter warnings.
- Close the panel menu on a repeated secondary click instead of reopening it.

## 0.3.1

- Split the implementation into smaller modules to keep the extension entry point small.
- Clean up object lifecycles and signal connections with `connectObject()`.

## 0.3.0

- Add an optional white "OLED Blank Screen" label drifting like a DVD logo to avoid tripping OLED monitors' static-image protection, configurable from the panel menu and extension preferences.
- Add an extension preferences window for toggles, timing, motion threshold and curtain opacity.

## 0.2.0

- Start a configurable fade after five minutes of inactivity by default.
- Match GNOME's ten-second fade for idle activation and use a 300-millisecond fade for manual activation.
- Restore the desktop immediately when activity resumes, including during the fade.
- Fix the dim preview remaining on screen when the menu is closed and the opacity is changed externally.
- Write the dim setting on drag-end instead of on every motion event and ignore auto-repeated keys while the curtain is up.
- Note that the extension is especially useful for OLED monitors.
- Rename the extension to OLED Blank Screen (`oled-blank-screen@aspasswrd`).
- Use a smaller, tighter panel indicator button.

## Upstream Blank Screen 0.1.0

FEATURE: The curtain. A full-stage `St.Widget` covering every monitor, raised by a panel button or the `Super+Alt+B` shortcut, dismissed by any keypress, click, scroll, or pointer movement past a threshold. Input is held by a shell modal grab so the waking keystroke is consumed rather than leaking into the focused window. If the grab can't be taken in full — an open menu, a drag in flight — the curtain declines to rise rather than covering a session it might not be able to uncover.

FEATURE: Dimming, via `curtain-opacity` as a percentage. 100 is fully black; lower values dim rather than cover, for listening rooms and anywhere else the screen should get out of the way without the room going dark. The range floors at 10, because a fainter curtain still swallows every event and reads as a wedged session.

FEATURE: A right-click menu on the panel button — blank now, a dim slider, and a switch for hiding the pointer. Dragging the slider dims the screen behind the open menu, so the level can be set by eye rather than by blanking and unblanking to check. A left click on the button still blanks.

FEATURE: Six GSettings keys — the keyboard shortcut, whether the panel button appears, the dim level, the fade duration, the pointer movement threshold, and whether the mouse cursor is hidden while the curtain is up. The dim level and pointer hiding are also in the menu.

FEATURE: Runs on GNOME Shell 46 through 51, on X11 and Wayland. The version-sensitive calls are chosen by probing for the API rather than by reading the shell version: the modal grab check falls back from `get_seat_state()` to `is_revoked()` where the former was removed in 50, and the cursor is blanked with `display.set_cursor()` through 49 and `Clutter.CursorType.NONE` on the curtain from 50. Verified against live shells on 46 and 50.
