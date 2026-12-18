# Notes on the implementation

These notes describe the rendering and input code inherited from Blank Screen and the idle fade added in this fork. The fork has been tested on GNOME Shell 51 with Wayland.

## The modal grab

`Main.pushModal()` is checked before the curtain commits. On X11 a modal grab can fail when another client already owns the pointer or keyboard — an open menu, a drag in flight. When that happens the extension declines to blank rather than putting up a curtain it might not be able to take down.

How that check is spelled depends on the version. Through 49 it's `grab.get_seat_state() === Clutter.GrabState.ALL`; both the method and the enum were removed in 50, so from there it's `!grab.is_revoked()`. That's the weaker question — "is someone else holding the input right now" rather than "did I get all of the seat" — but it's what survives.

Raising the curtain is wrapped in `try`/`catch` for the same reason the check exists. A modal grab left on an actor with no event handler takes keyboard and pointer away from the whole session with no way to dismiss it, so any failure at all has to unwind to a usable session. The `get_seat_state()` removal in 50 would have thrown in exactly that window.

## The curtain

A single `St.Widget` sized to `global.stage`, which under Mutter spans the union of all monitors. Non-rectangular monitor layouts leave gaps in that union, but those gaps aren't visible anyway. It re-sizes on `monitors-changed` in case a display is hot-plugged while it's up.

The curtain consumes input as soon as the fade begins. Presses and pointer motion past the configured threshold dismiss it immediately. Releases are consumed so that releasing the shortcut or mouse button used to raise the curtain leaves it in place, and auto-repeated key presses are ignored so holding the shortcut doesn't dismiss it either.

## Idle activation

The extension registers an idle watch with Mutter's core idle monitor. On expiry it raises the curtain unless GNOME's screen shield is active. The watch is inhibitable by default, so applications that inhibit session idle time also hold it off. Changing the delay replaces the watch, and disabling the extension removes it. The idle fade uses the same duration and easing as GNOME Shell 51's idle screen shield.

## Hiding the pointer

Hiding the pointer blanks the cursor *sprite*, and never touches pointer visibility. That distinction is the whole trick.

`MetaCursorTracker` will happily hide the pointer for you — `set_pointer_visible(false)` through 48, a refcounted `inhibit_cursor_visibility()` from 49 — but both of those tell Clutter the pointer is *gone*, not merely invisible. `clutter_stage_pick_and_update_device()` then stops picking an actor for it, motion events land nowhere, and the curtain loses its wake-on-movement. You get a black screen that only a keypress will clear. The tracker is the obvious API here and it is the wrong one.

So the sprite gets blanked instead, by whichever call the running shell has:

| Version | Call |
| --- | --- |
| 46, 47 | `global.display.set_cursor(Meta.Cursor.BLANK)` |
| 48, 49 | same, with `Meta.Cursor.NONE` — `BLANK` was renamed out, `NONE` maps to the same blank images |
| 50, 51 | `curtain.set_cursor_type(Clutter.CursorType.NONE)` — `display.set_cursor()` was removed, per-actor cursors added |

The 50 spelling is the nicest of the three: the cursor is scoped to the actor, so it lives and dies with the curtain rather than being global state to put back. The whole thing is wrapped in `try`/`catch` because hiding the cursor is cosmetic and should never be able to take the curtain down with it.

## The panel button

The button routes its own clicks in `vfunc_event`, because the base `PanelMenu.Button` turns any button press into a menu toggle and a left click needs to blank instead. `vfunc_event` runs ahead of the per-type signals, so stopping the event there keeps the base handling from seeing it.

51 moved that base behavior to a `Clutter.ClickGesture` that `setMenu()` enables, so there's one feature-detected `this._clickGesture?.set_enabled(false)`. That's the only private shell field this extension touches, and it's the most likely thing here to break quietly.

## The dim preview

A second, non-reactive `St.Widget` with no grab of its own, parented under the open menu with `set_child_below_sibling()`.

The real curtain can't do this job. It takes a full modal grab and the menu holds one already, so the two can never be on screen together — which is also why adjusting the dim would otherwise mean blank, look, unblank, adjust, repeat. The preview is a picture of the curtain rather than the curtain, and that's what lets it share the screen with a menu.
