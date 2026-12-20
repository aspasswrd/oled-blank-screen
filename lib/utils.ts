// SPDX-FileCopyrightText: 2026 aspasswrd
// SPDX-License-Identifier: GPL-2.0-or-later

import type Clutter from 'gi://Clutter';

// Floor for the dim, in percent. A curtain much fainter than this still
// swallows every event, and a screen that looks live but answers nothing reads
// as a wedged session rather than as a setting you got wrong.
export const MIN_OPACITY = 10;

export function opacityFromPercent(percent: number): number {
    return Math.round(Math.max(percent, MIN_OPACITY) * 255 / 100);
}

export function logCaughtError(error: unknown, message: string): void {
    const exception = error instanceof Error ? error : new Error(String(error));
    logError(exception, message);
}

export function sizeToStage(actor: Clutter.Actor | null): void {
    if (!actor)
        return;

    actor.set_position(0, 0);
    actor.set_size(global.stage.width, global.stage.height);
}
