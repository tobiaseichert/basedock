# Working on baseDOCK

Read the [README](README.md) first for the user experience. See
[DEVELOPMENT.md](DEVELOPMENT.md) for setup, commands, test harnesses and the
[source map](DEVELOPMENT.md#source-reference). The extension runs in GJS
inside GNOME Shell 51. Node.js is for tooling and standalone tests.

## Verification

- On Fedora Silverblue, run npm scripts inside the `basedock-dev` distrobox
  set up by [`scripts/setup-distrobox.sh`](scripts/setup-distrobox.sh).
- Run `npm run check` for every change. Allow about four to five minutes for
  typechecking, linting, session isolation and build failure checks, geometry
  tests and the isolated headless Shell suite.
- When behavior changes, add or update checks in
  [`tests/harness/integration.js`](tests/harness/integration.js). Verify
  direction-dependent behavior at all three dock positions. See `testSides()`.
  Cover pure sizing and overflow math in [`tests/geometry.test.js`](tests/geometry.test.js).
- For monitor changes, also run `BASEDOCK_SECOND_MONITOR=1200x900 npm test`.
  This runs only the secondary-monitor scenario. Leave that variable unset
  for the full suite.
- For lifecycle changes, check failed initialization, repeated enable and
  disable, and restoration of the stock dash. For position changes, test
  rebuilds during both entry to and exit from the overview.
- For visual changes, inspect the rendered result. Use `npm run capture` for
  animation, `tests/style-variants.sh` for style comparisons, or a harness that
  captures with `Shell.Screenshot`. Use `npm run nested` to open the build in
  a window for interactive review.

## Session safety

- Use the supplied runners for every test or nested GNOME Shell. Set private
  `XDG_CONFIG_HOME`, `XDG_DATA_HOME` and `XDG_CACHE_HOME` before
  `dbus-run-session`. The headless runner also sets a private
  `XDG_RUNTIME_DIR`. The nested runner shares it for the host Wayland
  socket. D-Bus starts dconf with the bus environment, so setting those
  paths later can send writes to the user's real settings.
  See [`scripts/lib/common.sh`](scripts/lib/common.sh).
- Stop only processes you started, by their recorded PID. Never kill GNOME
  Shell by name or pattern because those matches include the user's session
  and other nested shells.
- Leave the user's GSettings and installed extensions alone. Run
  `npm run deploy` only when explicitly asked. Trash tests may delete only
  their own fixtures in the private XDG data directory. GVfs can include
  Trash from other mounted volumes.

## Lifecycle and Shell integration

- **Lifecycle.** Keep imports free of side effects. Create resources in
  `enable()` and undo them in `disable()`, which also runs on screen lock.
  Each owner must clean up its signals, timeouts, laters, grabs and Shell
  patches in `destroy()`. Prefer `connectObject(..., owner)` and
  `disconnectObject(owner)` to raw handler IDs. Roll back partially
  initialized resources if setup fails. Keep cleanup safe when an owner
  has only some of its children. See [`Dock.destroy()`](src/dock.ts).
- **Animations.** Stop transitions before detaching actors. A drop can end
  with the destination missing or still awaiting allocation. Release drag
  images and restore the tile even when the animation is interrupted.
- **Shell internals.** Prefer Shell's getters. Use
  [`overviewControls()`](src/overviewRoom.ts) to reach the overview controls.
  Verify signatures against the matching Shell source. For private members
  or undocumented signals, cast through `unknown` and name the upstream
  source file in a comment, such as `js/ui/dash.js`.
  Use the actual Shell signature when the typings lag
  behind. In Shell 51, `PopupMenu.open()` and `close()` take a parameter
  object such as `{animate, fadeOnly}`. Restore patched stock objects
  exactly on teardown. See [`src/stockDash.ts`](src/stockDash.ts).
- **GObject subclasses.** GObject calls `_init()` from the parent
  constructor before JavaScript installs subclass fields. Use
  `declare`d underscore fields and ordinary methods for state and helpers
  accessed during `_init()`. See [`src/dash.ts`](src/dash.ts).
- **Main loop.** Keep compositor callbacks short. Coalesce bursts with
  `global.compositor.get_laters()`. Run file and D-Bus I/O asynchronously.
  Cancel pending operations, including app launches, with an owned
  `Gio.Cancellable` on teardown. Check cancellation after an `await` or in
  completion callbacks before starting follow-up work. See [`src/trash.ts`](src/trash.ts).

## Dock behavior

- **Placement.** Read the side at construction. Changing position schedules
  a rebuild before redraw so the menu can finish handling the change.
  Use `Main.overview.visibleTarget` for the intended visibility during a
  transition. Keep actor placement separate from that decision.
- **Geometry.** Handle bottom, left and right. `src/dash.ts` swaps along-dock
  and across-dock lengths, `stylesheet.css` moves the edge gap, and
  `src/dockEdge.ts` expresses window constraints with the dock at the bottom.
  Keep CSS, `src/geometry.ts`, `_applyGeometry()` and fitting in sync.
  Update window tracking when windows change. Resizing should only adjust
  indicator geometry. See [`src/windowIndicator.ts`](src/windowIndicator.ts).
- **Settings.** Respect changes to writability while menus are open or a
  drag is active. Handle rejected writes and keep the saved preference
  separate from the size that fits on screen.
- **Accessibility.** Preserve keyboard access, accessible names and High
  Contrast. Honor `St.Settings.get().reducedMotion` by fading or skipping
  movement.

## Code conventions

- **Style.** Follow GNOME Shell's style as enforced by
  [`lint/eslint.config.js`](lint/eslint.config.js).
- **Names.** Prefix GType names with `Basedock`, CSS classes with
  `basedock-`, custom style properties with `-basedock-` and environment
  variables with `BASEDOCK_`. Other extensions share the Shell process.
- **Translations.** Import `gettext as _` from
  `resource:///org/gnome/shell/extensions/extension.js`. Translate
  user-visible text when constructing the UI, including labels, menu items
  and accessible names. Run `npm run pot` after changing translatable
  strings to refresh `po/basedock.pot`.
- **Scripts.** Propagate build failures even when a caller tests the
  function in a conditional. See [`tests/build-failures.sh`](tests/build-failures.sh).
  Quote paths and pass checkout paths as arguments to nested shells.
- **Comments.** Explain what stock behavior motivates a workaround and
  name the Shell source where it comes from. Update that explanation
  alongside the workaround.
- **Icons.** Start files in `icons/` with `<svg` so St detects their type.
  Name symbolic icons `*-symbolic.svg` so St can recolor them.

## Documentation

Keep [README.md](README.md) focused on installation, everyday use and the
project story. Update [DEVELOPMENT.md](DEVELOPMENT.md) when setup, commands,
architecture or the source layout change. Keep workflow and safety guidance
here. Check relative links and heading anchors when moving sections.
