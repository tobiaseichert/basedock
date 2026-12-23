// SPDX-FileCopyrightText: 2026 Tobias Eichert
// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';
import type {AppIcon} from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {
    NotificationApplicationPolicy, type Notification, type Source,
} from 'resource:///org/gnome/shell/ui/messageTray.js';

import type {Geometry} from './geometry.js';

/**
 * Notifications whose app has had focus since they arrived. The marks live at
 * module scope so they outlast dock rebuilds and the disable() that the lock
 * screen triggers. The WeakSet lets them go with their notifications.
 */
let seenNotifications: WeakSet<Notification> | undefined;

/**
 * The desktop file ID of a source's app. Shell gives app sources an
 * application policy keyed by that ID (NotificationPolicy.newForApp and
 * GtkNotificationDaemonAppSource in messageTray.js and notificationDaemon.js).
 * Sources without an app, such as notify-send, have a generic policy.
 */
function appIdOf(source: Source): string | null {
    const {policy} = source;
    return policy instanceof NotificationApplicationPolicy ? `${policy.id}.desktop` : null;
}

type Signals = {changed: [appId: string]};

/**
 * Track which apps have notifications in the list that arrived since the app
 * last had focus. Emits `changed` with the app's ID when that may change.
 *
 * Shell marks a notification acknowledged once its banner shows, and the
 * clock's indicator counts only unacknowledged ones (MessagesIndicator in
 * dateMenu.js). Mail clients such as Thunderbird leave their notifications in
 * the list after the mail is read. Instead, consider a notification handled
 * once its app has had focus. Leave the list itself untouched.
 *
 * MessageTray lists only sources whose app has notifications enabled.
 * Transient notifications leave the list after their banner, so skip them.
 */
export class AppNotifications extends EventEmitter<Signals> {
    readonly #seen = seenNotifications ??= new WeakSet<Notification>();
    readonly #tracker = Shell.WindowTracker.get_default();
    readonly #sources = new Map<Source, string>();

    constructor() {
        super();
        try {
            Main.messageTray.connectObject(
                'source-added', (_tray: unknown, source: Source) => this.#add(source),
                'source-removed', (_tray: unknown, source: Source) => this.#remove(source),
                this);
            this.#tracker.connectObject('notify::focus-app', () => this.#markFocusedSeen(), this);
            for (const source of Main.messageTray.getSources())
                this.#add(source);
            this.#markFocusedSeen();
        } catch (error) {
            this.destroy();
            throw error;
        }
    }

    /** Whether a listed notification arrived since the app last had focus. */
    hasUnseen(appId: string): boolean {
        for (const [source, id] of this.#sources) {
            if (id === appId &&
                source.notifications.some(notification => !notification.isTransient && !this.#seen.has(notification)))
                return true;
        }
        return false;
    }

    #focusedAppId(): string | null {
        return this.#tracker.focus_app?.get_id() ?? null;
    }

    #add(source: Source) {
        const appId = appIdOf(source);
        if (!appId || this.#sources.has(source))
            return;
        this.#sources.set(source, appId);
        source.connectObject(
            'notification-added', (_source: Source, notification: Notification) => {
                // It arrived in front of the user.
                if (this.#focusedAppId() === appId)
                    this.#seen.add(notification);
                this.emit('changed', appId);
            },
            'notification-removed', () => this.emit('changed', appId),
            this);
        if (this.#focusedAppId() === appId)
            this.#markSeen(appId);
        this.emit('changed', appId);
    }

    #remove(source: Source) {
        const appId = this.#sources.get(source);
        if (appId === undefined)
            return;
        this.#sources.delete(source);
        source.disconnectObject(this);
        this.emit('changed', appId);
    }

    #markFocusedSeen() {
        const appId = this.#focusedAppId();
        if (appId && this.#markSeen(appId))
            this.emit('changed', appId);
    }

    /** Return whether any notification was newly marked. */
    #markSeen(appId: string): boolean {
        let marked = false;
        for (const [source, id] of this.#sources) {
            if (id !== appId)
                continue;
            for (const notification of source.notifications) {
                if (!this.#seen.has(notification)) {
                    this.#seen.add(notification);
                    marked = true;
                }
            }
        }
        return marked;
    }

    destroy() {
        Main.messageTray.disconnectObject(this);
        this.#tracker.disconnectObject(this);
        for (const source of this.#sources.keys())
            source.disconnectObject(this);
        this.#sources.clear();
        this.disconnectAll();
    }
}

/**
 * Draw a dot in the top-end corner of an app's tile while the app has unseen
 * notifications.
 *
 * AppIcon stacks its BaseIcon tile and running indicator in _iconContainer, a
 * BinLayout (appDisplay.js). In the dock, that container also spans the
 * background padding across the dock, so bind a layer to the tile. BinLayout
 * allocates the tile first, so the constraint reads its current bounds. The
 * layer isn't reactive, so the tile still gets hover and clicks, and the
 * drag image clones only the tile.
 */
export class NotificationDot {
    readonly #dot = new St.Widget({
        style_class: 'basedock-notification-dot',
        x_expand: true,
        y_expand: true,
        x_align: Clutter.ActorAlign.END,
        y_align: Clutter.ActorAlign.START,
        visible: false,
    });

    constructor(appIcon: AppIcon) {
        const layer = new St.Widget({
            name: 'basedock-notification-layer',
            layout_manager: new Clutter.BinLayout(),
        });
        layer.add_constraint(new Clutter.BindConstraint({
            source: appIcon.icon,
            coordinate: Clutter.BindCoordinate.ALL,
        }));
        layer.add_child(this.#dot);
        const container = (appIcon as unknown as {_iconContainer: St.Widget})._iconContainer;
        container.add_child(layer);
    }

    style(g: Geometry) {
        const size = g.notificationDotSize;
        this.#dot.style = `width: ${size}px; height: ${size}px; border-radius: ${size / 2}px; ` +
            `margin: ${g.notificationDotInset}px;`;
    }

    set shown(shown: boolean) {
        this.#dot.visible = shown;
    }
}
