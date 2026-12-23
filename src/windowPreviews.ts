// SPDX-FileCopyrightText: 2026 Tobias Eichert
// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import type {AppIcon} from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import type {PopupMenu} from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {isVertical, orientationOf, type DockSide} from './side.js';
import {taskbarWindows} from './windowIndicator.js';

const SHOW_DELAY_MS = 300;
// Give the pointer time to cross the gap between the icon and the previews.
const LEAVE_DELAY_MS = 250;
const PREVIEW_GAP = 6;
const MONITOR_INSET = 8;
const THUMBNAIL_WIDTH = 168;
const THUMBNAIL_HEIGHT = 96;

export class WindowPreviews {
    readonly #side: DockSide;
    readonly #background: St.Widget;
    readonly #popup: St.ScrollView;
    readonly #list: St.BoxLayout;
    #source: AppIcon | null = null;
    #timeoutId = 0;
    #positionId = 0;

    constructor(side: DockSide, background: St.Widget) {
        this.#side = side;
        this.#background = background;
        const vertical = isVertical(side);
        this.#popup = new St.ScrollView({
            name: 'basedock-window-previews',
            style_class: 'basedock-window-previews',
            visible: false,
            reactive: true,
            track_hover: true,
            overlay_scrollbars: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.NEVER,
        });
        this.#list = new St.BoxLayout({
            style_class: 'basedock-window-preview-list',
            orientation: orientationOf(side),
        });
        const viewport = new St.Viewport({layout_manager: new Clutter.BinLayout()});
        viewport.add_child(this.#list);
        this.#popup.child = viewport;
        this.#popup.connect('notify::hover', () => this.#syncLeave());
        if (!vertical) {
            // Translate a vertical mouse wheel into scrolling along the row.
            this.#popup.connect('scroll-event', (_actor, event) => {
                const direction = event.get_scroll_direction();
                if (this.#popup.hscrollbar_policy === St.PolicyType.NEVER ||
                    (direction !== Clutter.ScrollDirection.UP && direction !== Clutter.ScrollDirection.DOWN))
                    return Clutter.EVENT_PROPAGATE;
                const adjustment = this.#popup.hadjustment;
                adjustment.value += direction === Clutter.ScrollDirection.UP
                    ? -adjustment.step_increment : adjustment.step_increment;
                return Clutter.EVENT_STOP;
            });
        }
        try {
            background.connectObject('notify::allocation', () => this.#queuePosition(), this.#popup);
            global.display.connectObject('workareas-changed', () => this.dismiss(), this.#popup);
            Main.overview.connectObject('showing', () => this.dismiss(),
                'hiding', () => this.dismiss(), this.#popup);
            global.workspace_manager.connectObject('active-workspace-changed',
                () => this.dismiss(), this.#popup);
            Main.layoutManager.addTopChrome(this.#popup);
        } catch (error) {
            this.destroy();
            throw error;
        }
    }

    watch(icon: AppIcon) {
        const dismiss = () => {
            if (icon === this.#source)
                this.dismiss();
        };
        // AppIcon emits menu-state-changed when its context menu opens or
        // closes (appDisplay.js).
        (icon as unknown as St.Button).connectObject(
            'notify::hover', () => this.#syncHover(icon),
            'notify::allocation', () => {
                if (icon === this.#source)
                    this.#queuePosition();
            },
            'destroy', dismiss,
            'notify::mapped', dismiss,
            'clicked', dismiss,
            'menu-state-changed', dismiss,
            this.#popup);
    }

    #syncHover(icon: AppIcon) {
        // AppIcon creates its context menu on demand (appDisplay.js).
        const {_menu: menu} = icon as unknown as {_menu: PopupMenu | null};
        if (!icon.hover || Main.overview.animationInProgress || menu?.isOpen) {
            if (icon === this.#source)
                this.#syncLeave();
            return;
        }
        if (icon === this.#source) {
            this.#clearTimeout();
            return;
        }
        // Moving straight onto another tile closes the old preview. A
        // windowless app can then show its usual tooltip.
        this.dismiss();
        if (!icon.app.get_windows().some(window => !window.skip_taskbar))
            return;
        this.#source = icon;
        this.#schedule(SHOW_DELAY_MS, () => this.refresh(icon));
    }

    refresh(icon: AppIcon) {
        if (this.#source !== icon || (this.#timeoutId && !this.#popup.visible))
            return;

        const windows = taskbarWindows(icon.app.get_windows());
        if (windows.length === 0 || !icon.mapped) {
            this.dismiss();
            return;
        }

        this.#list.destroy_all_children();
        for (const window of windows)
            this.#list.add_child(this.#card(icon, window));
        this.#position();
    }

    #card(icon: AppIcon, window: Meta.Window) {
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        const width = THUMBNAIL_WIDTH * scaleFactor;
        const height = THUMBNAIL_HEIGHT * scaleFactor;
        const layout = new Shell.WindowPreviewLayout();
        const thumbnail = new St.Widget({layout_manager: layout});
        // windowPreview.js uses this layout to clone a window's compositor
        // actor, which also lets us show minimized windows.
        const clone = layout.add_window(window);
        const source = clone instanceof Clutter.Clone ? clone.source : null;
        // A window minimized before its first frame may have an actor but no buffer.
        const hasThumbnail = clone && (!(source instanceof Meta.WindowActor) || source.get_texture()?.get_texture());
        const frame = window.get_frame_rect();
        const scale = Math.min(width / Math.max(1, frame.width), height / Math.max(1, frame.height));
        thumbnail.set_size(Math.max(1, Math.round(frame.width * scale)),
            Math.max(1, Math.round(frame.height * scale)));
        const well = new St.Bin({
            style_class: 'basedock-window-thumbnail',
            width,
            height,
            child: hasThumbnail ? thumbnail : icon.app.create_icon_texture(40 * scaleFactor),
        });
        if (!hasThumbnail)
            thumbnail.destroy();

        const title = new St.Label();
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        const content = new St.BoxLayout({
            style_class: 'basedock-window-preview-content',
            orientation: Clutter.Orientation.VERTICAL,
            width,
        });
        content.add_child(well);
        content.add_child(title);
        const button = new St.Button({
            style_class: 'basedock-window-preview',
            can_focus: true,
            label_actor: title,
            child: content,
        });
        const syncTitle = () => {
            title.text = window.get_title() || icon.app.get_name();
        };
        syncTitle();
        window.connectObject('notify::title', syncTitle, button);
        button.connect('clicked', () => {
            this.dismiss();
            Main.activateWindow(window);
        });
        return button;
    }

    #position() {
        const source = this.#source;
        const monitor = Main.layoutManager.primaryMonitor;
        if (!source?.mapped || !monitor) {
            this.dismiss();
            return;
        }

        const area = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        const inset = MONITOR_INSET * scaleFactor;
        const gap = PREVIEW_GAP * scaleFactor;
        const vertical = isVertical(this.#side);
        // Mapping applies the card padding and list spacing before measuring.
        this.#popup.show();
        const [minWidth, minHeight, naturalWidth, naturalHeight] = this.#list.get_preferred_size();
        const theme = this.#popup.get_theme_node();
        const [, preferredWidth] = theme.adjust_preferred_width(minWidth, naturalWidth);
        const [, preferredHeight] = theme.adjust_preferred_height(minHeight, naturalHeight);
        const width = vertical ? preferredWidth : Math.min(preferredWidth, area.width - 2 * inset);
        const height = vertical ? Math.min(preferredHeight, area.height - 2 * inset) : preferredHeight;
        const {origin: tile, size: tileSize} = source.icon.get_transformed_extents();
        const {origin: dock, size: dockSize} = this.#background.get_transformed_extents();
        const clamp = (center: number, length: number, start: number, span: number) =>
            Math.max(start + inset, Math.min(center - length / 2, start + span - inset - length));
        let x, y;
        if (vertical) {
            x = this.#side === 'left' ? dock.x + dockSize.width + gap : dock.x - width - gap;
            y = clamp(tile.y + tileSize.height / 2, height, area.y, area.height);
        } else {
            x = clamp(tile.x + tileSize.width / 2, width, area.x, area.width);
            y = dock.y - height - gap;
        }
        if (vertical)
            this.#popup.vscrollbar_policy = height < preferredHeight ? St.PolicyType.AUTOMATIC : St.PolicyType.NEVER;
        else
            this.#popup.hscrollbar_policy = width < preferredWidth ? St.PolicyType.AUTOMATIC : St.PolicyType.NEVER;
        this.#popup.set_size(width, height);
        this.#popup.set_position(Math.round(x), Math.round(y));
    }

    #queuePosition() {
        if (!this.#popup.visible || this.#positionId)
            return;
        this.#positionId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this.#positionId = 0;
            this.#position();
            return GLib.SOURCE_REMOVE;
        });
    }

    #syncLeave() {
        if (!this.#source)
            return;
        if (this.#source.hover || this.#popup.hover) {
            if (this.#popup.visible)
                this.#clearTimeout();
        } else if (this.#popup.visible) {
            this.#schedule(LEAVE_DELAY_MS, () => this.dismiss());
        } else {
            this.dismiss();
        }
    }

    #schedule(delay: number, callback: () => void) {
        this.#clearTimeout();
        this.#timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this.#timeoutId = 0;
            callback();
            return GLib.SOURCE_REMOVE;
        });
    }

    #clearTimeout() {
        if (this.#timeoutId)
            GLib.source_remove(this.#timeoutId);
        this.#timeoutId = 0;
    }

    dismiss() {
        if (!this.#source)
            return;
        this.#clearTimeout();
        if (this.#positionId) {
            global.compositor.get_laters().remove(this.#positionId);
            this.#positionId = 0;
        }
        this.#source = null;
        this.#popup.hide();
        this.#list.destroy_all_children();
        this.#popup.set_size(-1, -1);
        this.#popup.hadjustment.value = 0;
        this.#popup.vadjustment.value = 0;
    }

    destroy() {
        this.dismiss();
        if (this.#popup.get_parent())
            Main.layoutManager.removeChrome(this.#popup);
        this.#popup.destroy();
    }
}
