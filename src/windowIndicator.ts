// SPDX-FileCopyrightText: 2026 Tobias Eichert
// SPDX-License-Identifier: GPL-2.0-or-later

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {type Geometry, WINDOW_MARK} from './geometry.js';
import {isVertical, type DockSide} from './side.js';

// Match Shell's window filter (appMenu.js) and use creation order in previews.
export function taskbarWindows(windows: Meta.Window[]) {
    return windows.filter(window => !window.skip_taskbar)
        .sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence());
}

const MENU_TYPES = new Set([
    Meta.WindowType.MENU,
    Meta.WindowType.DROPDOWN_MENU,
    Meta.WindowType.POPUP_MENU,
    Meta.WindowType.COMBO,
]);

/**
 * The taskbar window that stands for `focused`. A window that skips the
 * taskbar stands for its transient parent, as in Shell's window tracker
 * (shell-window-tracker.c).
 *
 * Some X11 apps open menus as separate windows without a parent. Steam's
 * menus take focus as the pointer moves over them, and Shell then sees no
 * focused app. Use its app's most recent non-minimized taskbar window
 * (shell-app.c lists windows most recent first). Limit the fallback to
 * parentless menus so other windows, such as the desktop, keep their own
 * focus behavior.
 */
export function taskbarWindowFor(focused: Meta.Window | null,
    appOf: (window: Meta.Window) => Shell.App | null) {
    let window = focused;
    while (window?.skip_taskbar)
        window = window.get_transient_for();
    if (window || !focused || focused.get_transient_for() ||
        !MENU_TYPES.has(focused.get_window_type()))
        return window;
    return appOf(focused)?.get_windows().find(w => !w.skip_taskbar && !w.minimized) ?? null;
}

/** The taskbar window whose app's indicator shows focus, if any. */
export function focusedTaskbarWindow() {
    const tracker = Shell.WindowTracker.get_default();
    return taskbarWindowFor(global.display.focus_window, window => tracker.get_window_app(window));
}

/** Draw one mark inside the stock AppIcon indicator actor. */
export class WindowIndicator {
    readonly #icon: St.Widget;
    readonly #host: St.Widget;
    readonly #mark = new St.Widget({style_class: 'basedock-window-mark'});
    readonly #side: DockSide;
    readonly #refresh: () => void;
    #tracked = new Set<Meta.Window>();
    #active = false;
    #scaleFactor = 1;

    constructor(icon: St.Widget, host: St.Widget, side: DockSide, refresh: () => void) {
        this.#icon = icon;
        this.#host = host;
        this.#side = side;
        this.#refresh = refresh;
        // Scale from the edge facing the screen boundary so the dot and
        // bar stay centered along the dock and share the same baseline.
        if (isVertical(side))
            this.#mark.set_pivot_point(side === 'left' ? 0 : 1, 0.5);
        else
            this.#mark.set_pivot_point(0.5, 1);
        host.add_child(this.#mark);
    }

    updateWindows(appWindows: Meta.Window[]) {
        // Shell.App's windows-changed signal need not fire when an existing
        // window becomes a transient. Watch excluded windows as well.
        const tracked = new Set(appWindows);
        for (const window of this.#tracked) {
            if (!tracked.has(window))
                window.disconnectObject(this.#host);
        }
        for (const window of tracked) {
            if (!this.#tracked.has(window))
                window.connectObject('notify::skip-taskbar', this.#refresh, this.#host);
        }
        this.#tracked = tracked;
        this.#mark.visible = appWindows.some(window => !window.skip_taskbar);
        this.syncFocus(focusedTaskbarWindow());
    }

    style(g: Geometry, scaleFactor: number, border: number) {
        // Clutter rounds allocations to pixels. Keep the host at the
        // reference size and transform the mark for fractional resize steps.
        if (this.#scaleFactor !== scaleFactor) {
            this.#scaleFactor = scaleFactor;
            this.#syncSize();
        }
        const scale = g.dotSize / WINDOW_MARK.dotSize;
        this.#mark.set_scale(scale, scale);
        const inset = (g.markInset + border) * scaleFactor;
        if (isVertical(this.#side))
            this.#mark.translation_x = this.#side === 'left' ? inset : -inset;
        else
            this.#mark.translation_y = -inset;
    }

    syncFocus(focused: Meta.Window | null) {
        // focusedTaskbarWindow() has already resolved skipped transients.
        this.#active = focused !== null && this.#tracked.has(focused);
        if (this.#active) {
            this.#icon.add_style_class_name('basedock-window-active');
            this.#mark.add_style_class_name('basedock-window-mark-active');
        } else {
            this.#icon.remove_style_class_name('basedock-window-active');
            this.#mark.remove_style_class_name('basedock-window-mark-active');
        }

        this.#syncSize();
    }

    #syncSize() {
        const thickness = WINDOW_MARK.dotSize * this.#scaleFactor;
        const length = this.#active ? WINDOW_MARK.barLength * this.#scaleFactor : thickness;
        const vertical = isVertical(this.#side);
        const width = vertical ? thickness : length;
        const height = vertical ? length : thickness;
        this.#host.set_size(width, height);
        this.#mark.set_size(width, height);
    }
}
