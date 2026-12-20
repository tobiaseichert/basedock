// SPDX-FileCopyrightText: 2026 Tobias Eichert
// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import test from 'node:test';

import {dockGrowthCap, dockSizeAt, fitDock, geometryAt, MAX_ICON_SIZE, MIN_ICON_SIZE} from '../dist/geometry.js';

const measurements = {
    alongBorder: 2,
    acrossBorder: 2,
    alongPadding: 12,
    acrossPadding: 0,
    edgeGap: 8,
    dividerLine: 1,
    spacing: 0,
    appSlots: 3,
    dividers: 2,
    maxLength: 406,
    maxThickness: 94,
};

test('an exact fit counts both length and thickness', () => {
    assert.deepEqual(dockSizeAt(measurements, 48), {
        length: 406,
        thickness: 94,
        fixedLength: 196,
        backgroundThickness: 86,
    });
    assert.equal(fitDock(measurements).iconSize, 48);
    assert.ok(fitDock({...measurements, maxLength: 405}).iconSize < 48);
    assert.ok(fitDock({...measurements, maxThickness: 93}).iconSize < 48);
});

test('only the apps strip scrolls when the minimum size overflows', () => {
    assert.deepEqual(fitDock({...measurements, maxLength: 141}), {
        iconSize: 16,
        overflows: false,
        scrollRoom: 69,
    });
    assert.deepEqual(fitDock({...measurements, maxLength: 140}), {
        iconSize: 16,
        overflows: true,
        scrollRoom: 68,
    });
});

test('the drop placeholder takes one app slot and its spacing', () => {
    const withoutPlaceholder = {...measurements, spacing: 2, maxLength: 418};
    const withPlaceholder = {...withoutPlaceholder, appSlots: 4};
    assert.equal(dockSizeAt(withoutPlaceholder, 48).length, 418);
    assert.equal(dockSizeAt(withPlaceholder, 48).length, 490);
    assert.equal(fitDock(withoutPlaceholder).iconSize, 48);
    assert.ok(fitDock(withPlaceholder).iconSize < 48);
});

test('increasing the icon size never makes the dock thinner', () => {
    let previous = dockSizeAt(measurements, MIN_ICON_SIZE).backgroundThickness;
    for (let size = MIN_ICON_SIZE + 1; size <= MAX_ICON_SIZE; size++) {
        const {backgroundThickness} = dockSizeAt(measurements, size);
        assert.ok(backgroundThickness >= previous,
            `${size - 1} to ${size}px icons: ${previous} to ${backgroundThickness}px dock`);
        previous = backgroundThickness;
    }
});

test('a tiled window with room for 44px icons lets the dock grow past 42px', () => {
    const room = dockSizeAt(measurements, 44).backgroundThickness -
        dockSizeAt(measurements, 42).backgroundThickness;
    assert.equal(dockGrowthCap(measurements, 42, room), 44);
});

test('window marks grow smoothly with room for their gap and edge clearance', () => {
    let previous = geometryAt(MIN_ICON_SIZE);
    for (let size = MIN_ICON_SIZE + 1; size <= MAX_ICON_SIZE; size++) {
        const g = geometryAt(size);
        for (const key of ['dotSize', 'barLength', 'markInset']) {
            const change = g[key] - previous[key];
            assert.ok(change > 0 && change < 0.5, `${key} at ${size}px`);
        }
        assert.equal(g.barLength, g.dotSize * 2.5);
        assert.ok(g.dotGap >= 1 && g.markInset >= 1);
        previous = g;
    }
});
