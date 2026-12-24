# OLED Blank Screen

A fork of [Blank Screen](https://github.com/michaelquigley/gnome-blank-screen) for GNOME Shell. The extension covers the desktop with black and keeps the display signal active, including audio carried over DisplayPort or HDMI. It is especially useful for OLED monitors, where a black screen helps reduce burn-in risk; on regular monitors the benefit is more limited.

Supports GNOME Shell 46 through 51; tested on GNOME Shell 51 with Wayland.

## Install

Building from source requires Node.js with npm and the GNOME Extensions CLI.

```sh
git clone https://github.com/aspasswrd/oled-blank-screen.git
cd oled-blank-screen
npm ci
npm run pack-extension
gnome-extensions install --force oled-blank-screen@aspasswrd.shell-extension.zip
```

On Wayland, sign out and back in so GNOME discovers the extension. Then enable it and turn off **Automatic Screen Blank** in **Settings → Power** to keep GNOME from putting the display to sleep.

```sh
gnome-extensions enable oled-blank-screen@aspasswrd
```

## Use

The screen starts fading after five minutes of inactivity. The automatic fade takes ten seconds. Press **Super+Alt+B** or click the panel icon for a quick manual fade. Mouse movement, a key press, a click or scroll dismisses the overlay immediately, including while it is fading. The session stays unlocked.

Right-click the icon to change the opacity, cursor visibility or the moving label. The same options, plus timing and idle settings, are available in the extension preferences in Extension Manager. For the keyboard shortcut and raw values, use the installed settings schema.

```sh
schema_dir="$HOME/.local/share/gnome-shell/extensions/oled-blank-screen@aspasswrd/schemas"
gsettings --schemadir "$schema_dir" list-recursively org.gnome.shell.extensions.oled-blank-screen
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
| `moving-label` | `true` |
| `shade-pulse` | `true` |
| `shade-pulse-interval` | 300 seconds |

## Development

Edit the TypeScript sources in the repository root and in `lib/`. Run
`npm run check` to check types and `npm run build` to compile the extension
and copy its runtime assets to `build/`. The extension ZIP contains the
compiled JavaScript, stylesheet, metadata, and settings schema.

### Pre-commit checks

After `npm ci`, install Shexli with Python 3.12 or newer and enable the
versioned Git hook in your checkout:

```sh
python3 -m venv .venv-shexli
.venv-shexli/bin/python -m pip install -r .githooks/requirements.txt
git config --local core.hooksPath .githooks
```

The hook checks staged whitespace, checks TypeScript and the GSettings schema,
and runs Shexli on a fresh extension ZIP built from the staged files. Shexli
warnings are reported, and errors block the commit. The Shexli dependency pins
an upstream revision that recognizes GNOME Shell 51.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE). The original Blank Screen extension was written by Michael Quigley.
