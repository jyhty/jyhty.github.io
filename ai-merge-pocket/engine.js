(() => {
  'use strict';

  const STEP = 1 / 120;
  const GRAVITY = 1240;
  const DROP_DELAY = 0.43;
  const DANGER_HOLD = 1.5;
  const SOLVER_PASSES = 5;
  const DEFAULT_RADII = [30, 38, 47, 57, 68, 78, 88, 99, 109];
  const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

  class MergeEngine {
    constructor(options = {}) {
      this.width = options.width ?? 500;
      this.height = options.height ?? 560;
      this.dangerY = options.dangerY ?? 77;
      this.radii = [...(options.radii ?? DEFAULT_RADII)];
      this.random = options.random ?? Math.random;
      this.onEvent = options.onEvent ?? (() => {});
      this.clearBoard();
    }

    clearBoard() {
      this.bodies = [];
      this.state = 'playing';
      this.score = 0;
      this.highestLevel = 0;
      this.won = false;
      this.cooldown = 0;
      this.danger = 0;
      this.current = 0;
      this.next = 0;
      this.combo = 0;
      this.time = 0;
      this.lastMergeTime = -Infinity;
      this.remainder = 0;
      this.nextId = 1;
    }

    reset() {
      this.clearBoard();
      this.onEvent({type: 'reset'});
    }

    drawLevel() {
      const roll = this.random();
      if (this.highestLevel < 3) {
        return roll < 0.75 ? 0 : Math.min(1, this.radii.length - 1);
      }
      let level = 0;
      if (roll >= 0.40) level = 1;
      if (roll >= 0.70) level = 2;
      if (roll >= 0.90) level = 3;
      return Math.min(level, this.radii.length - 1);
    }

    setPaused(paused) {
      if (this.state === 'over') return;
      const nextState = paused ? 'paused' : 'playing';
      if (this.state === nextState) return;
      this.state = nextState;
      this.remainder = 0;
      this.onEvent({type: paused ? 'pause' : 'resume'});
    }

    makeBody(level, x, y) {
      const r = this.radii[level];
      return {
        id: this.nextId++, level, r, x: clamp(x, r, this.width - r), y: Math.min(y, this.height - r),
        vx: 0, vy: 0, angle: 0, inverseMass: 1 / (r * r), born: this.time, touchedSupport: false
      };
    }

    drop(x) {
      if (this.state !== 'playing' || this.cooldown > 0 || !Number.isFinite(x)) return false;
      const level = this.current;
      const body = this.makeBody(level, x, this.radii[level] + 3);
      // A small offset in velocity breaks mathematically perfect vertical balancing.
      body.vx = Math.sin(body.id * 2.4) * 0.9;
      this.bodies.push(body);
      this.current = this.next;
      this.highestLevel = Math.max(this.highestLevel, level);
      this.next = this.drawLevel();
      this.cooldown = DROP_DELAY;
      this.onEvent({type: 'drop', id: body.id, x: body.x, y: body.y, level});
      return true;
    }

    update(dt) {
      if (this.state !== 'playing' || !Number.isFinite(dt) || dt <= 0) return;
      // Discard wall-clock backlog after tab switches instead of fast-forwarding a round.
      this.remainder += Math.min(dt, 0.2);
      while (this.remainder >= STEP && this.state === 'playing') {
        this.remainder -= STEP;
        this.advance();
      }
    }

    advance() {
      this.time += STEP;
      this.cooldown = Math.max(0, this.cooldown - STEP);
      for (const body of this.bodies) {
        body.vy += GRAVITY * STEP;
        body.x += body.vx * STEP;
        body.y += body.vy * STEP;
        body.angle += body.vx * STEP / body.r;
      }

      // Reserving both bodies before solving another pair prevents double spending
      // when three matching bodies touch in the same simulation tick.
      const mergedIds = new Set();
      const pairs = [];
      const topLevel = this.radii.length - 1;
      for (let pass = 0; pass < SOLVER_PASSES; pass++) {
        for (let i = 0; i < this.bodies.length; i++) {
          const a = this.bodies[i];
          if (mergedIds.has(a.id)) continue;
          this.resolveWalls(a);
          for (let j = i + 1; j < this.bodies.length; j++) {
            const b = this.bodies[j];
            if (mergedIds.has(b.id)) continue;
            let dx = b.x - a.x;
            const dy = b.y - a.y;
            const reach = a.r + b.r;
            const distanceSquared = dx * dx + dy * dy;
            if (distanceSquared > reach * reach) continue;
            if (a.level === b.level && a.level < topLevel) {
              mergedIds.add(a.id);
              mergedIds.add(b.id);
              pairs.push([a, b]);
              break;
            }
            let distance = Math.sqrt(distanceSquared);
            if (distance < 0.00001) {
              dx = 0.00001;
              distance = 0.00001;
            }
            this.resolveContact(a, b, dx / distance, dy / distance, reach - distance);
          }
        }
      }

      for (const body of this.bodies) {
        this.resolveWalls(body);
        if (body.y >= this.height - body.r - 0.1) {
          body.vx *= 0.988;
          if (Math.abs(body.vx) < 0.35) body.vx = 0;
        }
      }
      if (pairs.length) {
        this.bodies = this.bodies.filter(body => !mergedIds.has(body.id));
        for (const [a, b] of pairs) this.merge(a, b);
      }

      // Only a piece that has already hit a support can contribute to overflow.
      // Freely falling pieces always enter from above the line.
      const overflowing = this.bodies.some(body =>
        body.touchedSupport && body.y - body.r < this.dangerY && this.time - body.born >= 0.28
      );
      this.danger = overflowing ? Math.min(1, this.danger + STEP / DANGER_HOLD) : 0;
      if (this.danger >= 1) {
        this.state = 'over';
        this.onEvent({type: 'over', score: this.score, highestLevel: this.highestLevel});
      }
    }

    resolveWalls(body) {
      if (body.x < body.r) {
        body.x = body.r;
        if (body.vx < 0) body.vx = Math.abs(body.vx) > 45 ? -body.vx * 0.19 : 0;
      } else if (body.x > this.width - body.r) {
        body.x = this.width - body.r;
        if (body.vx > 0) body.vx = body.vx > 45 ? -body.vx * 0.19 : 0;
      }
      const floor = this.height - body.r;
      if (body.y >= floor) {
        body.y = floor;
        body.touchedSupport = true;
        if (body.vy > 0) body.vy = body.vy > 75 ? -body.vy * 0.13 : 0;
      }
    }

    resolveContact(a, b, nx, ny, depth) {
      const massSum = a.inverseMass + b.inverseMass;
      const shareA = a.inverseMass / massSum;
      const shareB = b.inverseMass / massSum;
      const shift = Math.max(0, depth - 0.025) * 0.88;
      a.x -= nx * shift * shareA;
      a.y -= ny * shift * shareA;
      b.x += nx * shift * shareB;
      b.y += ny * shift * shareB;
      if (ny > 0.38) a.touchedSupport = true;
      if (ny < -0.38) b.touchedSupport = true;

      const dx = b.vx - a.vx;
      const dy = b.vy - a.vy;
      const along = dx * nx + dy * ny;
      if (along >= 0) return;
      const impulse = -along * (along < -85 ? 1.1 : 1);
      const tangential = clamp(-(-dx * ny + dy * nx), -impulse * 0.12, impulse * 0.12);
      const ix = impulse * nx - tangential * ny;
      const iy = impulse * ny + tangential * nx;
      a.vx -= ix * shareA;
      a.vy -= iy * shareA;
      b.vx += ix * shareB;
      b.vy += iy * shareB;
    }

    merge(a, b) {
      const level = a.level + 1;
      const body = this.makeBody(level, (a.x + b.x) / 2, (a.y + b.y) / 2);
      body.vx = (a.vx + b.vx) * 0.4;
      body.vy = Math.min(50, (a.vy + b.vy) * 0.35) - 42;
      body.angle = (a.angle + b.angle) / 2;
      body.touchedSupport = a.touchedSupport || b.touchedSupport;
      this.bodies.push(body);
      this.highestLevel = Math.max(this.highestLevel, level);
      this.combo = this.time - this.lastMergeTime <= 1.2 ? this.combo + 1 : 1;
      this.lastMergeTime = this.time;
      const points = level * (level + 1) / 2;
      this.score += points;
      const event = {id: body.id, level, x: body.x, y: body.y, points, score: this.score, combo: this.combo};
      this.onEvent({type: 'merge', ...event});
      if (level === this.radii.length - 1 && !this.won) {
        this.won = true;
        this.onEvent({type: 'win', ...event});
      }
    }
  }

  globalThis.MergeEngine = MergeEngine;
})();
