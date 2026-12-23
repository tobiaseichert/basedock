# baseDOCK

**GNOME's dash, reimagined for the desktop.**

Built on GNOME's own dash, baseDOCK brings your favorite apps and running
windows within easy reach. Resize it by dragging, place it where you like
and let it get out of the way when you need more space.

![baseDOCK with Show Apps, favorite apps, running apps and Trash](docs/screenshot.png)

[Download the latest release](https://github.com/tobiaseichert/basedock/releases/latest) · Requires **GNOME Shell 51**

## Stay in the flow

- **Find the right window.** Hover over an app to preview its windows, even
  minimized ones. Click a preview to switch to it, or right-click the app
  and choose a window under **Open Windows**.
- **Make room for your work.** Maximize a window or go fullscreen on your
  primary monitor and the dock hides. Open the overview to bring it back.
- **Catch up at a glance.** A red dot marks new notifications. Focusing the
  app clears the dot and leaves your notifications in GNOME's list.
- **Keep Trash close.** Click to open it or right-click and choose
  **Empty Trash**. Files asks you to confirm before deleting anything.

## Install

1. Download `basedock@basedock.shell-extension.zip` from the
   [latest release](https://github.com/tobiaseichert/basedock/releases/latest).
2. Open a terminal in the folder containing the ZIP and run

   ```sh
   gnome-extensions install --force basedock@basedock.shell-extension.zip
   ```

3. Log out and back in, then turn on **baseDOCK** in the **Extensions** app.

<details>
<summary>Enable from the terminal, update or uninstall</summary>

To enable the dock after logging back in, run `gnome-extensions enable basedock@basedock`.

To update, repeat the installation steps with the newer ZIP.

To uninstall, run `gnome-extensions uninstall basedock@basedock`.

</details>

## Make it yours

Right-click an empty spot on the dock to open its menu. Alternatively,
focus **Show Apps** and press **Shift + F10**.

- **Choose a side.** Under **Position**, pick **Bottom**, **Left** or **Right**.
  The dock stays on your primary monitor.
- **Match your desktop.** Under **Dock Style**, choose **Follow System**,
  **Default** (light) or **Dark**.
- **Resize by dragging.** Grab a divider or the dock's inner edge. Drag up to
  grow or down to shrink, even on a side dock. Release to save the size.
- **Arrange your favorites.** Drag apps to pin or reorder them. A white bar
  marks the active app and a gray dot marks other apps with open windows.

Click **Show Apps** to open the app grid. Click it again to return to the desktop.

## Development

Want to build baseDOCK, contribute a translation or see how it works?
Start with the [development guide](DEVELOPMENT.md).

## How it was made

I started baseDOCK as an experiment to see how far AI-assisted development
could take a GNOME Shell extension from an idea to a finished product.

I designed the architecture, defined the behavior and refined the user
experience throughout development. Claude wrote the initial implementation,
built the automated testing environment and developed tools to capture and
inspect animations.

Codex then reviewed the entire codebase and proposed a prioritized refactoring
plan focused on stability, performance, maintainability and GNOME Shell
conventions. I reviewed the recommendations and approved the changes, which
Codex implemented and tested individually.

Throughout the process, I reviewed the results, challenged implementation
decisions and adjusted the design where needed.

## License

baseDOCK is licensed under the GNU General Public License, version 2 or any
later version. See [LICENSE](LICENSE).
