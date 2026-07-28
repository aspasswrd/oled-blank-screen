# Changelog

## Unreleased

FEATURE: Initial implementation of the black curtain. A full-stage `St.Widget` covering every monitor, raised by a panel button or the `Super+Alt+B` shortcut, dismissed by any keypress, click, scroll, or pointer movement past a threshold. Input is held by a shell modal grab so the waking keystroke is consumed rather than leaking into the focused window.

FEATURE: The curtain can dim rather than black out, via a new `curtain-opacity` percentage. The panel button grows a right-click menu — blank now, a dim slider, a pointer-hiding switch — and dragging the slider dims the screen behind the open menu so the level can be set by eye. A left click on the button still blanks, unchanged. The range floors at 10 percent, because a fainter curtain still swallows every event and looks like a wedged session.

FEATURE: Support for GNOME Shell 47 through 51 alongside 46. The two version-sensitive calls are picked by probing for the API rather than by reading the shell version: the modal grab check falls back from `get_seat_state()` to `is_revoked()` where the former was removed, and pointer hiding goes through `MetaCursorTracker` by whichever accessor and method the running shell has.

FIX: Raising the curtain is wrapped in `try`/`catch`, so a failure anywhere in the setup tears the curtain down instead of leaving a modal grab that takes input away from the session with no way to dismiss it. On 50 and 51 the old `get_seat_state()` call would have thrown in exactly that window.

FEATURE: Pointer hiding works on shell 50 and 51, where `display.set_cursor()` no longer exists. The curtain sets its own `Clutter.CursorType.NONE` instead. Marking the pointer invisible through the cursor tracker is deliberately avoided at every version, because Clutter then treats the pointer as absent and stops delivering motion — which would cost the curtain its wake-on-movement.

FIX: The pointer is restored based on tracked state rather than a re-read of `hide-pointer`, so toggling the setting while the curtain is up can no longer strand a hidden cursor.

FEATURE: Four GSettings knobs — the keyboard shortcut, whether the panel button appears, the fade duration, and the pointer movement threshold — plus a toggle for hiding the mouse cursor while the curtain is up.
