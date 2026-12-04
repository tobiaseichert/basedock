// SPDX-FileCopyrightText: 2026 Tobias Eichert
// SPDX-License-Identifier: GPL-2.0-or-later

import type Meta from 'gi://Meta';
import St from 'gi://St';

import type {Geometry} from './geometry.js';
import {isVertical, type DockSide} from './side.js';

// Match Shell's window filter (appMenu.js) and use creation order in previews.
export function taskbarWindows(windows: Meta.Window[]) {
    return windows.filter(window => !window.skip_taskbar)
        .sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence());
}

/** A focused dialog that skips the taskbar shares its parent's indicator. */
export function focusedTaskbarWindow() {
    let window: Meta.Window | null = global.display.focus_window;
    while (window?.skip_taskbar)
        window = window.get_transient_for();
    return window;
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
        this.#barThickness = Math.max(2, g.dotSize - 1) * scaleFactor;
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
        const length = active ? 3 * diameter : diameter;
        const vertical = isVertical(this.#side);
        const thickness = active ? this.#barThickness : diameter;
        this.#host.set_size(vertical ? diameter : length, vertical ? length : diameter);
        this.#mark.set_size(vertical ? thickness : length, vertical ? length : thickness);
        // Keep the gap to the tile fixed when the bar is thinner than the dot.
        this.#mark.translation_x = this.#side === 'left' ? diameter - thickness : 0;
        this.#mark.visible = this.#windows.length > 0;
    }
}
