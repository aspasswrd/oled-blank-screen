# Blank Screen with Idle Fade

A fork of [Blank Screen](https://github.com/michaelquigley/gnome-blank-screen) for GNOME Shell. The extension covers the desktop with black and keeps the display signal active, including audio carried over DisplayPort or HDMI. It is especially useful for OLED monitors, where a black screen helps reduce burn-in risk; on regular monitors the benefit is more limited.

Supports GNOME Shell 46 through 51; tested on GNOME Shell 51 with Wayland.

## Install

```sh
git clone https://github.com/aspasswrd/gnome-blank-screen-idle.git
cd gnome-blank-screen-idle
gnome-extensions pack --force .
gnome-extensions install --force blank-screen-idle@aspasswrd.shell-extension.zip
```

On Wayland, sign out and back in so GNOME discovers the extension. Then enable it and turn off **Automatic Screen Blank** in **Settings → Power** to keep GNOME from putting the display to sleep.

```sh
gnome-extensions enable blank-screen-idle@aspasswrd
```

## Use

The screen starts fading after five minutes of inactivity. The automatic fade takes ten seconds. Press **Super+Alt+B** or click the panel icon for a quick manual fade. Mouse movement, a key press, a click or scroll dismisses the overlay immediately, including while it is fading. The session stays unlocked.

Right-click the icon to change the opacity or cursor visibility. For the timing, use the installed settings schema.

```sh
schema_dir="$HOME/.local/share/gnome-shell/extensions/blank-screen-idle@aspasswrd/schemas"
gsettings --schemadir "$schema_dir" list-recursively org.gnome.shell.extensions.blank-screen-idle
```

| Key | Default |
| --- | --- |
| `blank-screen` | `['<Super><Alt>b']` |
| `show-indicator` | `true` |
| `fade-duration` | 300 milliseconds for manual activation |
| `idle-delay` | 300 seconds. Set to 0 for manual activation only. |
| `idle-fade-duration` | 10000 milliseconds |
| `curtain-opacity` | 100 (percent) |
| `motion-threshold` | 12 pixels |
| `hide-pointer` | `true` |

## License

GPL-2.0-or-later. See [LICENSE](LICENSE). The original Blank Screen extension was written by Michael Quigley.
