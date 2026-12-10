// SPDX-FileCopyrightText: 2026 Tobias Eichert
// SPDX-License-Identifier: GPL-2.0-or-later

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import type {Geometry} from './geometry.js';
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
    #windows: Meta.Window[] = [];
    #dotDiameter = 0;
    #barLength = 0;
    #barThickness = 0;

    constructor(icon: St.Widget, host: St.Widget, side: DockSide, refresh: () => void) {
        this.#icon = icon;
        this.#host = host;
        this.#side = side;
        this.#refresh = refresh;
        host.add_child(this.#mark);
    }

    update(appWindows: Meta.Window[], g: Geometry, scaleFactor: number) {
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
        this.#windows = taskbarWindows(appWindows);
        this.#dotDiameter = g.dotSize * scaleFactor;
        this.#barLength = g.barLength * scaleFactor;
        this.#barThickness = g.barThickness * scaleFactor;
        this.#mark.style = `border-radius: ${Math.ceil(g.dotSize / 2)}px;`;
        this.syncFocus(focusedTaskbarWindow());
    }

    syncFocus(focused: Meta.Window | null) {
        const active = focused !== null && this.#windows.includes(focused);
        if (active) {
            this.#icon.add_style_class_name('basedock-window-active');
            this.#mark.add_style_class_name('basedock-window-mark-active');
        } else {
            this.#icon.remove_style_class_name('basedock-window-active');
            this.#mark.remove_style_class_name('basedock-window-mark-active');
        }

        const diameter = this.#dotDiameter;
        const length = active ? this.#barLength : diameter;
        const vertical = isVertical(this.#side);
        const thickness = active ? this.#barThickness : diameter;
        this.#host.set_size(vertical ? diameter : length, vertical ? length : diameter);
        this.#mark.set_size(vertical ? thickness : length, vertical ? length : thickness);
        // Keep the gap to the tile fixed when the bar is thinner than the dot.
        this.#mark.translation_x = this.#side === 'left' ? diameter - thickness : 0;
        this.#mark.visible = this.#windows.length > 0;
    }
}
