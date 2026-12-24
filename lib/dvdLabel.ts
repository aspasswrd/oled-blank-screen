// SPDX-FileCopyrightText: 2026 aspasswrd
// SPDX-License-Identifier: GPL-3.0-or-later

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

const LABEL_TEXT = 'OLED Blank Screen';
const LABEL_SPEED = 80;

// Coprime odd ratios keep the component speeds constant while still landing
// on the screen corners exactly. p,q >= 3 means a few wall bounces happen
// before each corner instead of flying straight from corner to corner.
const CORNER_TRACKS = [
    [3, 5], [3, 7], [5, 7], [5, 3], [7, 5],
] as const;

export class DvdLabel {
    private _curtain: St.Widget | null;
    private _actor: St.Label | null;
    private _width = 0;
    private _height = 0;
    private _x = 0;
    private _y = 0;
    private _vx = 0;
    private _vy = 0;
    private _lastTick = 0;
    private _timeline: Clutter.Timeline | null = null;
    private _frameId = 0;

    constructor(curtain: St.Widget) {
        this._curtain = curtain;
        this._actor = new St.Label({
            text: LABEL_TEXT,
            style_class: 'blank-screen-label',
            reactive: false,
            can_focus: false,
        });
        curtain.add_child(this._actor);

        this._resetMotion();
        this._timeline = new Clutter.Timeline({
            duration: 1000,
            repeat_count: -1,
            actor: curtain,
        });
        this._frameId = this._timeline.connect('new-frame',
            () => this._step());
        this._timeline.start();
    }

    relayout(): void {
        this._resetMotion();
    }

    destroy(): void {
        if (this._timeline) {
            if (this._frameId) {
                this._timeline.disconnect(this._frameId);
                this._frameId = 0;
            }
            this._timeline.stop();
            this._timeline = null;
        }

        if (this._actor) {
            this._actor.destroy();
            this._actor = null;
        }

        this._curtain = null;
    }

    private _resetMotion(): void {
        if (!this._actor || !this._curtain)
            return;

        const [, width] = this._actor.get_preferred_width(-1);
        const [, height] = this._actor.get_preferred_height(width);
        this._width = width;
        this._height = height;

        const maxX = Math.max(this._curtain.width - this._width, 0);
        const maxY = Math.max(this._curtain.height - this._height, 0);
        this._x = maxX / 2;
        this._y = maxY / 2;

        const suitableTracks = CORNER_TRACKS.filter(([p, q]) => {
            const dx = p * maxX;
            const dy = q * maxY;
            return Math.min(dx, dy) >= 0.35 * Math.max(dx, dy);
        });
        const tracks = suitableTracks.length > 0
            ? suitableTracks
            : CORNER_TRACKS;
        const [p, q] = tracks[Math.floor(Math.random() * tracks.length)];
        const dx = p * maxX;
        const dy = q * maxY;
        const norm = Math.hypot(dx, dy);
        const vx = norm > 0 ? LABEL_SPEED * dx / norm : 0;
        const vy = norm > 0 ? LABEL_SPEED * dy / norm : 0;

        this._vx = Math.random() < 0.5 ? -vx : vx;
        this._vy = Math.random() < 0.5 ? -vy : vy;
        this._lastTick = GLib.get_monotonic_time() / 1e6;
        this._actor.set_position(this._x, this._y);
    }

    private _step(): void {
        if (!this._actor || !this._curtain)
            return;

        const now = GLib.get_monotonic_time() / 1e6;
        const dt = Math.min(Math.max(now - this._lastTick, 0), 0.1);
        this._lastTick = now;

        const maxX = Math.max(this._curtain.width - this._width, 0);
        const maxY = Math.max(this._curtain.height - this._height, 0);
        const stepX = Math.abs(this._vx) * dt;
        const stepY = Math.abs(this._vy) * dt;

        this._x += this._vx * dt;
        this._y += this._vy * dt;

        let hitX = false;
        let hitY = false;

        if (this._vx < 0 && this._x <= 0) {
            this._x = 0;
            hitX = true;
        } else if (this._vx > 0 && this._x >= maxX) {
            this._x = maxX;
            hitX = true;
        }

        if (this._vy < 0 && this._y <= 0) {
            this._y = 0;
            hitY = true;
        } else if (this._vy > 0 && this._y >= maxY) {
            this._y = maxY;
            hitY = true;
        }

        if (hitX && !hitY) {
            if (this._vy < 0 && this._y <= stepY) {
                this._y = 0;
                hitY = true;
            } else if (this._vy > 0 && this._y >= maxY - stepY) {
                this._y = maxY;
                hitY = true;
            }
        }

        if (hitY && !hitX) {
            if (this._vx < 0 && this._x <= stepX) {
                this._x = 0;
                hitX = true;
            } else if (this._vx > 0 && this._x >= maxX - stepX) {
                this._x = maxX;
                hitX = true;
            }
        }

        if (hitX)
            this._vx = -this._vx;
        if (hitY)
            this._vy = -this._vy;

        this._actor.set_position(this._x, this._y);
    }
}
