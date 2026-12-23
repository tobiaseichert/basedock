// SPDX-FileCopyrightText: 2026 Tobias Eichert
// SPDX-License-Identifier: GPL-2.0-or-later

import type GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import St from 'gi://St';

import type {BaseIcon} from 'resource:///org/gnome/shell/ui/iconGrid.js';

/**
 * Per-icon function that maps the dock's icon size to the extra pixels drawn
 * by that icon.
 */
const grows = new WeakMap<BaseIcon, (size: number) => number>();

const growAt = (baseIcon: BaseIcon, size: number) => grows.get(baseIcon)?.(size) ?? 0;

/**
 * Resize the existing St.Icon when possible. BaseIcon.setIconSize() creates a
 * replacement that can be blank until its texture loads. St.Icon keeps the
 * previous texture while loading a new one (pending_texture in st-icon.c).
 *
 * Set the actor's dimensions immediately so neighboring tiles move together
 * even when textures finish loading on different frames. Repeat after a
 * scale-factor change.
 */
export function resizeIcon(baseIcon: BaseIcon, size: number) {
    if (!baseIcon.icon) {
        baseIcon.setIconSize(size);
        return;
    }
    const iconSize = size + growAt(baseIcon, size);
    const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
    baseIcon.iconSize = size;
    baseIcon.icon.icon_size = iconSize;
    baseIcon.icon.set_size(iconSize * scaleFactor, iconSize * scaleFactor);
    // Invalidate BaseIcon._iconBin directly (iconGrid.js). Relayout from
    // St.Icon can stop before reaching it, leaving one dimension cached from
    // the original icon size after re-enabling the extension. Shell.SquareBin
    // uses the larger dimension, so a stale height can keep the tile
    // oversized.
    baseIcon.icon.get_parent()?.queue_relayout();
}

/** Fractions of the square icon slot left transparent after scaling. */
export interface ArtworkInsets {
    left: number;
    right: number;
    top: number;
}

const TARGET_HEIGHT = 0.85;
const SAMPLE_SIZE = 128;

/** Ignore faint shadows and antialiasing when finding the visible pixel edges. */
function artworkBounds(image: GdkPixbuf.Pixbuf) {
    const {width, height, rowstride} = image;
    if (!image.has_alpha)
        return {left: 0, right: width, top: 0, bottom: height};

    let top = height;
    let bottom = 0;
    let left = width;
    let right = 0;
    const pixels = image.get_pixels();
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (pixels[y * rowstride + x * 4 + 3] < 128)
                continue;
            top = Math.min(top, y);
            bottom = Math.max(bottom, y + 1);
            left = Math.min(left, x);
            right = Math.max(right, x + 1);
        }
    }
    return bottom > top ? {left, right, top, bottom} : null;
}

/** Scale around the slot center, keeping even off-center artwork inside it. */
function measureArtwork(image: GdkPixbuf.Pixbuf) {
    const bounds = artworkBounds(image);
    if (!bounds)
        return null;
    const {width, height} = image;
    const canvas = Math.max(width, height);
    const {left, right, top, bottom} = bounds;
    const radius = Math.max(width / 2 - left, right - width / 2,
        height / 2 - top, bottom - height / 2);
    const scale = Math.min(1.25, canvas / (2 * radius), canvas * TARGET_HEIGHT / (bottom - top));
    const insets = {
        left: 0.5 - (width / 2 - left) * scale / canvas,
        right: 0.5 - (right - width / 2) * scale / canvas,
        top: 0.5 - (height / 2 - top) * scale / canvas,
    };
    return {scale, insets};
}

/** Measure once per texture, independent of dock resizes and tile layout. */
export function fitArtwork(icon: St.Icon, theme: St.IconTheme,
    onMeasured?: (insets: ArtworkInsets) => void) {
    let pending: Gio.Cancellable | null = null;
    const apply = (artwork: ReturnType<typeof measureArtwork>) => {
        const scale = artwork?.scale ?? 1;
        icon.set_scale(scale, scale);
        onMeasured?.(artwork?.insets ?? {left: 0, right: 0, top: 0});
    };
    const update = () => {
        pending?.cancel();
        const info = icon.gicon
            ? theme.lookup_by_gicon(icon.gicon, SAMPLE_SIZE, St.IconLookupFlags.FORCE_SIZE)
            : null;
        if (!info) {
            apply(null);
            return;
        }
        const request = new Gio.Cancellable();
        pending = request;
        info.load_icon_async(request, (_source, result) => {
            if (request.is_cancelled())
                return;
            let image;
            try {
                image = info.load_icon_finish(result);
            } catch {
                // Keep Shell's original size for unavailable or unsupported icons.
                apply(null);
                return;
            }
            apply(measureArtwork(image));
        });
    };
    icon.set_pivot_point(0.5, 0.5);
    icon.connect('destroy', () => pending?.cancel());
    icon.connect('notify::gicon', update);
    // BaseIcon._onIconThemeChanged() in js/ui/iconGrid.js keeps the St.Icon
    // and its GIcon when the theme replaces the artwork behind the same name.
    theme.connectObject('changed', update, icon);
    update();
}

/**
 * Adjust the drawn icon by grow(size) pixels. App and Trash icons extend into
 * tile padding. Show Apps uses a negative adjustment and fills the remaining
 * footprint with padding.
 *
 * resizeIcon() applies the adjustment on resize. Wrap BaseIcon.createIcon()
 * (iconGrid.js) once per dock-owned icon so replacements use the adjustment
 * too.
 */
export function followIconGrow(baseIcon: BaseIcon, grow: (size: number) => number,
    theme?: St.IconTheme) {
    grows.set(baseIcon, grow);
    // An icon created before (the stock dash creates an app's icon with
    // its item) takes the grow now.
    if (baseIcon.icon) {
        resizeIcon(baseIcon, baseIcon.iconSize);
        if (theme)
            fitArtwork(baseIcon.icon, theme);
    }
    const createIcon = baseIcon.createIcon.bind(baseIcon);
    baseIcon.createIcon = (size: number) => {
        const icon = createIcon(size + growAt(baseIcon, size));
        if (theme)
            fitArtwork(icon, theme);
        return icon;
    };
}

/**
 * Use getGicon() for a non-app icon such as Show Apps or Trash. Apply the same
 * size adjustment as followIconGrow() and pass each new St.Icon to onCreate.
 */
export function setUpGrowingIcon(baseIcon: BaseIcon, getGicon: () => Gio.Icon,
    styleClass: string, onCreate: (icon: St.Icon) => void,
    grow: (size: number) => number) {
    baseIcon.createIcon = (size: number) => {
        const icon = new St.Icon({
            gicon: getGicon(),
            icon_size: size,
            style_class: styleClass,
            track_hover: true,
        });
        onCreate(icon);
        return icon;
    };
    followIconGrow(baseIcon, grow);
    baseIcon._createIconTexture(baseIcon.iconSize);
}
