# Changelog

## Unreleased

FEATURE: Initial implementation of the black curtain. A full-stage `St.Widget` covering every monitor, raised by a panel button or the `Super+Alt+B` shortcut, dismissed by any keypress, click, scroll, or pointer movement past a threshold. Input is held by a shell modal grab so the waking keystroke is consumed rather than leaking into the focused window.

FEATURE: Four GSettings knobs — the keyboard shortcut, whether the panel button appears, the fade duration, and the pointer movement threshold — plus a toggle for hiding the mouse cursor while the curtain is up.
