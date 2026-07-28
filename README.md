# Blank Screen

A GNOME Shell extension that drops a black curtain over every monitor until you move the mouse or press a key. No lock, no display power-off, no screensaver... just darkness that goes away the moment you touch anything.

Built for GNOME Shell 46 through 51. Works on both X11 and Wayland, since it's built on shell APIs rather than on `xset`.

## What it does

Click the panel button (the concealed-eye icon) or press `Super+Alt+B`. The screen fades to black over a quarter second and the shell takes a modal grab on input. Any keypress, click, scroll, or pointer movement past a small threshold fades it back out.

The grab is the important part. Without it, the keystroke that wakes your screen also lands in whatever window had focus... you'd un-blank and discover you'd typed into your editor. The curtain swallows every event it sees, armed or not.

## Installing

Compile the settings schema, then symlink the checkout into the extensions directory. The compiled schema isn't in git, so a fresh clone needs this step before the extension will load.

```
glib-compile-schemas schemas/
ln -s "$PWD" ~/.local/share/gnome-shell/extensions/blank-screen@quigley.com
```

Then restart the shell so it picks up the new extension. On X11 that's `Alt+F2`, `r`, `Enter`. On Wayland you have to log out and back in. Once the shell is back:

```
gnome-extensions enable blank-screen@quigley.com
```

If you edit `extension.js`, you need another shell restart... GJS caches the module.

## Settings

There's no preferences dialog. The four knobs live in GSettings and are changed from the command line.

```
SCHEMADIR=~/.local/share/gnome-shell/extensions/blank-screen@quigley.com/schemas
SCHEMA=org.gnome.shell.extensions.blank-screen

gsettings --schemadir $SCHEMADIR set $SCHEMA blank-screen "['<Super><Alt>b']"
gsettings --schemadir $SCHEMADIR list-recursively $SCHEMA
```

`blank-screen` is the keyboard shortcut, as a GSettings accelerator array. Set it to `[]` to disable the shortcut and rely on the panel button alone.

`show-indicator` (default `true`) controls whether the panel button appears. Toggling it takes effect immediately, no shell restart.

`fade-duration` (default `250`, milliseconds) is how long the fade-in takes. It doubles as the arming window — input is ignored until the fade finishes, which is what keeps the triggering keystroke or mouse click from dismissing the curtain the instant it appears. Setting this to `0` will make the extension effectively unusable from the keyboard, because the key release of your own shortcut will wake it.

`motion-threshold` (default `12`, pixels) is how far the pointer must travel before the curtain drops. Optical mice emit small motion events while sitting still on a soft surface; this absorbs that. `0` means any motion at all wakes it.

`hide-pointer` (default `true`) blanks the mouse cursor while the curtain is up, so a stray white arrow isn't left floating on black.

## What it deliberately doesn't do

It doesn't lock the session. If you want the screen locked, use the normal lock shortcut... this is for hiding your screen, not securing it.

It doesn't power the display off. That's DPMS, and on X11 `xset dpms force off` bound to a custom shortcut gets you real darkness with no code at all. The tradeoff is a one-to-three second wake and, on some panels, an OSD flash. This extension trades real darkness for instant response.

It doesn't suppress notifications or touch the idle timer. Banners are hidden behind the curtain rather than blocked, and GNOME's normal idle-lock keeps running underneath. If the screen shield activates while the curtain is up, the curtain gets out of its way.

## Notes on the implementation

`Main.pushModal()` is checked before the curtain commits. On X11 a modal grab can fail when another client already owns the pointer or keyboard — an open menu, a drag in flight. When that happens the extension declines to blank rather than putting up a curtain it might not be able to take down.

How that check is spelled depends on the shell version. Through 49 it's `grab.get_seat_state() === Clutter.GrabState.ALL`; both that method and the enum were removed in 50, so from there it's `!grab.is_revoked()`, which is the weaker question — "is someone else holding the input right now" rather than "did I get all of the seat" — but it's what survives. The branch is picked by probing for the method, not by reading the version.

Raising the curtain is wrapped in `try`/`catch` for the same reason the check exists. A modal grab left on an actor with no event handler takes keyboard and pointer away from the whole session with no way to dismiss it, so any failure at all has to unwind to a usable session.

The curtain is a single `St.Widget` sized to `global.stage`, which under Mutter spans the union of all monitors. Non-rectangular monitor layouts leave gaps in that union, but those gaps aren't visible anyway. It re-sizes on `monitors-changed` in case a display is hot-plugged while it's up.

Hiding the pointer blanks the cursor *sprite*, and never touches pointer visibility. That distinction is the whole trick. `MetaCursorTracker` will happily hide the pointer for you — `set_pointer_visible(false)` through 48, a refcounted `inhibit_cursor_visibility()` from 49 — but both of those tell Clutter the pointer is gone, not just invisible. `clutter_stage_pick_and_update_device()` then stops picking an actor for it, motion events land nowhere, and the curtain loses its wake-on-movement. You get a black screen that only a keypress will clear. The tracker is the obvious API here and it is the wrong one.

So the sprite gets blanked instead, by whichever call the running shell has. Through 49 that's `global.display.set_cursor()` with a blank cursor — `Meta.Cursor.BLANK` on 46 and 47, renamed out in 48 where `Meta.Cursor.NONE` maps to the same blank images. That call was removed in 50, which instead added `Clutter.Actor.set_cursor_type()`; the curtain sets its own cursor to `Clutter.CursorType.NONE`, which is a better fit anyway — it lives and dies with the actor rather than being global state to put back.

It's wrapped in `try`/`catch` because hiding the cursor is cosmetic and should never be able to take the curtain down with it.

## License

GPL-2.0-or-later, matching GNOME Shell itself. Full text in `LICENSE`.
