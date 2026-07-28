# Blank Screen

A GNOME Shell extension that covers every monitor until you move the mouse or press a key. No lock, no display power-off, no screensaver... just darkness that goes away the moment you touch anything.

It can dim instead of blacking out, which is the point for listening rooms and anywhere else you want the screen out of the way without the room going dark.

Built for GNOME Shell 46 through 51, on both X11 and Wayland.

## Installing

```
glib-compile-schemas schemas/
mkdir -p ~/.local/share/gnome-shell/extensions
ln -s "$PWD" ~/.local/share/gnome-shell/extensions/blank-screen@quigley.com
```

The compiled schema isn't in git, so a fresh clone needs that first line. The `mkdir` matters on a machine that's never had a user extension installed — without it, `ln` fails with a bare `No such file or directory`.

Then restart the shell so it picks up the extension. On X11 that's `Alt+F2`, `r`, `Enter`; on Wayland, log out and back in. Once the shell is back:

```
gnome-extensions enable blank-screen@quigley.com
```

## Using it

**Press `Super+Alt+B`**, or left-click the panel button (the concealed-eye icon). The screen fades over a quarter second.

**Touch anything to bring it back** — any keypress, click, scroll, or mouse movement past a small threshold.

**Right-click the panel button** for the menu:

- **Blank now** — same as a left click, for touch and for discoverability.
- **Dim** — how dark the curtain goes, from a light haze to fully black. The screen behind the open menu dims as you drag, so you can set it by eye.
- **Hide pointer** — whether the mouse cursor disappears along with everything else.

Whatever the dim is set to, the curtain still swallows every event while it's up. That's deliberate: without it, the keystroke that wakes your screen would also land in whatever window had focus, and you'd un-blank to find you'd typed into your editor.

## Settings

The dim level and pointer hiding are in the menu. Everything else lives in GSettings, with no preferences dialog:

```
SCHEMADIR=~/.local/share/gnome-shell/extensions/blank-screen@quigley.com/schemas
SCHEMA=org.gnome.shell.extensions.blank-screen

gsettings --schemadir $SCHEMADIR list-recursively $SCHEMA
gsettings --schemadir $SCHEMADIR set $SCHEMA blank-screen "['<Super><Alt>b']"
```

| Key | Default | What it does |
| --- | --- | --- |
| `blank-screen` | `['<Super><Alt>b']` | The keyboard shortcut, as an accelerator array. `[]` disables it, leaving the panel button. |
| `show-indicator` | `true` | Whether the panel button appears. Takes effect immediately. |
| `curtain-opacity` | `100` | How opaque the curtain is, in percent. `100` is fully black. Also the menu's dim slider. |
| `fade-duration` | `250` | Fade-in length in milliseconds. |
| `motion-threshold` | `12` | How far the pointer must travel to wake it, in pixels. `0` means any motion at all. |
| `hide-pointer` | `true` | Blanks the cursor while the curtain is up. Also in the menu. |

Two of those have sharp edges. `fade-duration` doubles as the arming window — input is ignored until the fade finishes, which is what keeps your own shortcut from dismissing the curtain the instant it appears — so `0` makes the extension unusable from the keyboard, because the key release wakes it. And `motion-threshold` exists because optical mice emit small motion events while sitting still on a soft surface.

`curtain-opacity` floors at `10` on purpose. A curtain fainter than that still swallows every event, and a screen that looks live but answers nothing reads as a wedged session rather than as a setting you got wrong.

## What it deliberately doesn't do

**It doesn't lock the session.** If you want the screen locked, use the normal lock shortcut. This is for hiding your screen, not securing it — and that goes double below `curtain-opacity` `100`, where a dimmed screen is still a legible one.

**It doesn't power the display off.** That's DPMS, and on X11 `xset dpms force off` bound to a custom shortcut gets you real darkness with no code at all. The tradeoff is a one-to-three second wake and, on some panels, an OSD flash. This extension trades real darkness for instant response.

**It doesn't suppress notifications or touch the idle timer.** Banners are hidden behind the curtain rather than blocked, and GNOME's normal idle-lock keeps running underneath. If the screen shield activates while the curtain is up, the curtain gets out of its way.

## Hacking on it

If you edit `extension.js`, you need another shell restart... GJS caches the module.

`docs/implementation.md` covers why the code is shaped the way it is and which shell versions forced which shape — the modal grab check, the two ways to hide a cursor, and the panel button's click routing. Worth reading before changing any of those.

## License

GPL-2.0-or-later, matching GNOME Shell itself. Full text in `LICENSE`.
