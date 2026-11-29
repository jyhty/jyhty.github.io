(() => {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
  const diameter = 320;

  function circle(context, x, y, r) {
    context.beginPath();
    context.arc(x, y, r, 0, TAU);
  }

  function steppedLine(context, points) {
    context.beginPath();
    context.moveTo(...points[0]);
    for (const point of points.slice(1)) context.lineTo(...point);
    context.stroke();
  }

  function makeOrb(character, image) {
    const stamp = document.createElement('canvas');
    stamp.width = stamp.height = diameter;
    const ctx = stamp.getContext('2d');
    const center = diameter / 2;
    const rim = character.rim || '#9583ae';
    const tint = character.tint || '#e1d9f0';
    const glass = ctx.createLinearGradient(0, 10, 75, diameter);
    glass.addColorStop(0, '#fffaf4');
    glass.addColorStop(0.5, tint);
    glass.addColorStop(1, tint);
    ctx.fillStyle = rim;
    circle(ctx, center, center, center - 1);
    ctx.fill();
    ctx.fillStyle = glass;
    circle(ctx, center, center, center - 8);
    ctx.fill();
    ctx.save();
    circle(ctx, center, center, center - 9);
    ctx.clip();
    if (image.complete && image.naturalWidth) {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 3, 7, diameter - 6, diameter - 6);
    } else {
      ctx.fillStyle = rim;
      ctx.font = 'bold 60px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(character.name.slice(0, 2), center, center);
    }
    ctx.restore();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(center, center, center - 14, Math.PI * 1.02, Math.PI * 1.34);
    ctx.stroke();
    ctx.fillStyle = '#fffafa';
    ctx.globalAlpha = 0.84;
    ctx.fillRect(65, 45, 9, 5);
    ctx.fillRect(72, 40, 6, 5);
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = rim;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(center, center, center - 13, Math.PI * 0.1, Math.PI * 0.75);
    ctx.stroke();
    return stamp;
  }

  // Place the upper row on two supporting circles so that the demo looks like
  // an actual settled pile even though it never advances the game simulation.
  function restingAbove(left, right, radius) {
    const dx = right.x - left.x;
    const dy = right.y - left.y;
    const distance = Math.hypot(dx, dy);
    const reach = left.r + radius - 1;
    const reachRight = right.r + radius - 1;
    const along = (reach * reach - reachRight * reachRight + distance * distance) / (2 * distance);
    const above = Math.sqrt(Math.max(0, reach * reach - along * along));
    return {
      x: left.x + (dx * along + dy * above) / distance,
      y: left.y + (dy * along - dx * above) / distance
    };
  }

  function samplePile({width, height, radii}) {
    const lastLevel = radii.length - 1;
    const base = [[lastLevel - 1, -0.07], [2, 0.11], [lastLevel, 0.06]];
    const balls = [];
    for (const [level, tilt] of base) {
      const r = radii[level];
      const previous = balls[balls.length - 1];
      const x = previous ? previous.x + 2 * Math.sqrt(previous.r * r) : r;
      balls.push({x, y: height - r - 2, r, level, tilt});
    }
    const last = balls[balls.length - 1];
    const offset = (width - last.x - last.r) / 2;
    for (const ball of balls) ball.x += offset;

    // Two smaller pieces lean against the side walls. The centre piece
    // bridges the large pair, leaving the start button clear.
    for (const [support, level, tilt] of [[balls[0], 1, -0.15], [last, 0, 0.14]]) {
      const r = radii[level];
      const x = support === last ? width - r : r;
      const y = support.y - Math.sqrt((support.r + r) ** 2 - (x - support.x) ** 2);
      balls.push({x, y, r, level, tilt});
    }
    const middleLevel = Math.floor(lastLevel / 2);
    const r = radii[middleLevel];
    balls.push({...restingAbove(balls[0], last, r), r, level: middleLevel, tilt: -0.11});
    return balls;
  }

  class ArcadeRenderer {
    constructor(canvas, engine, characters) {
      this.canvas = canvas;
      this.context = canvas.getContext('2d');
      this.engine = engine;
      this.characters = characters;
      this.stamps = [];
      this.images = characters.map((character, level) => {
        const image = new Image();
        image.onload = () => { this.stamps[level] = undefined; };
        image.src = character.imageUrl;
        return image;
      });
      this.samples = samplePile(engine);
      this.effects = [];
    }

    reset() {
      this.effects = [];
    }

    addMerge(event) {
      this.effects.push({...event, startedAt: this.engine.time});
    }

    drawOrb(x, y, r, level, tilt) {
      const ctx = this.context;
      const stamp = this.stamps[level] ||
        (this.stamps[level] = makeOrb(this.characters[level], this.images[level]));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt);
      ctx.drawImage(stamp, -r, -r, 2 * r, 2 * r);
      ctx.restore();
    }

    drawAim(x, y, r) {
      const ctx = this.context;
      let end = this.engine.height - r;
      for (const body of this.engine.bodies) {
        const dx = x - body.x;
        const combinedRadius = body.r + r;
        if (Math.abs(dx) > combinedRadius) continue;
        const contact = body.y - Math.sqrt(combinedRadius * combinedRadius - dx * dx);
        if (contact >= y - r) end = Math.min(end, contact);
      }
      if (end < y + r + 6) return;
      ctx.fillStyle = 'rgba(102,77,137,.34)';
      for (let py = y + r + 6; py < end - 3; py += 10) {
        ctx.fillRect(Math.round(x) - 1, Math.round(py), 2, 4);
      }
      ctx.fillRect(Math.round(x) - 4, Math.floor(end), 8, 2);
    }

    drawClaw(x, y, r, open) {
      const ctx = this.context;
      ctx.save();
      ctx.translate(Math.round(x), 0);
      // The cable and collar stay square, while the forks slide open on release.
      ctx.fillStyle = '#706086';
      ctx.fillRect(-3, 0, 6, 11);
      ctx.fillStyle = '#d9cde9';
      ctx.fillRect(-1, 0, 2, 10);
      const reach = r * (open ? 1.16 : 0.94);
      const tip = y + r * (open ? -0.16 : 0.04);
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'square';
      for (const side of [-1, 1]) {
        const fork = [[7 * side, 10], [(reach - 6) * side, 15], [reach * side, 20],
          [reach * side, tip - 3], [(reach - 3) * side, tip]];
        ctx.strokeStyle = '#77648c';
        ctx.lineWidth = 5;
        steppedLine(ctx, fork);
        ctx.strokeStyle = '#d9c7e7';
        ctx.lineWidth = 2;
        steppedLine(ctx, fork);
      }
      ctx.fillStyle = '#736084';
      ctx.fillRect(-10, 6, 20, 7);
      ctx.fillRect(-7, 13, 14, 2);
      ctx.fillStyle = '#d2bde1';
      ctx.fillRect(-8, 7, 16, 4);
      ctx.fillStyle = '#f4e5f5';
      ctx.fillRect(-6, 7, 8, 1.5);
      ctx.restore();
    }

    drawEffects(reducedMotion) {
      const ctx = this.context;
      this.effects = this.effects.filter(effect => this.engine.time - effect.startedAt < 0.85);
      for (const effect of this.effects) {
        const age = this.engine.time - effect.startedAt;
        const progress = age / 0.85;
        const radius = this.engine.radii[effect.level];
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - progress) * 2.2);
        if (!reducedMotion) {
          for (let i = 0; i < 9; i++) {
            const angle = TAU * i / 9 + effect.id * 0.7;
            const reach = radius * (0.60 + progress * 0.8);
            const px = Math.round(effect.x + Math.cos(angle) * reach);
            const py = Math.round(effect.y + Math.sin(angle) * reach + progress * progress * 15);
            ctx.fillStyle = i % 3 === 0 ? '#fff5ba' : this.characters[effect.level].rim;
            ctx.fillRect(px, py, i % 3 === 0 ? 5 : 3, 3);
            if (i % 3 === 0) ctx.fillRect(px + 1, py - 1, 3, 5);
          }
        }
        const label = '+' + effect.points + (effect.combo > 1 ? '  ×' + effect.combo : '');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 20px ui-monospace, monospace';
        ctx.lineWidth = 4;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#665077';
        ctx.fillStyle = '#fff4ba';
        const halfWidth = ctx.measureText(label).width / 2 + 3;
        const x = clamp(effect.x, halfWidth, this.engine.width - halfWidth);
        const y = Math.max(12, effect.y - radius - 7 - (reducedMotion ? 0 : 18 * progress));
        ctx.strokeText(label, x, y);
        ctx.fillText(label, x, y);
        ctx.restore();
      }
    }

    draw({time = 0, aim, started, reducedMotion = false}) {
      const {canvas, context: ctx, engine} = this;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const width = Math.round(canvas.clientWidth * dpr);
      const height = Math.round(canvas.clientHeight * dpr);
      if (!width || !height) return;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      ctx.setTransform(width / engine.width, 0, 0, height / engine.height, 0, 0);
      ctx.clearRect(0, 0, engine.width, engine.height);
      const level = started ? engine.current : 0;
      const r = engine.radii[level];
      const x = started && Number.isFinite(aim) ? clamp(aim, r, engine.width - r) : engine.width / 2;
      const y = started ? r + 3 : r + 12 + (reducedMotion ? 0 : Math.sin(time * 1.8) * 1.2);
      const open = started && engine.cooldown > 0;
      if (started) {
        if (engine.state !== 'over' && !open) this.drawAim(x, y, r);
        for (const body of engine.bodies) {
          this.drawOrb(body.x, body.y, body.r, body.level, Math.sin(body.angle) * 0.32);
        }
      } else {
        for (const ball of this.samples) this.drawOrb(ball.x, ball.y, ball.r, ball.level, ball.tilt);
      }
      if (engine.state !== 'over') {
        if (!open) this.drawOrb(x, y, r, level, 0);
        this.drawClaw(x, y, r, open);
      }
      if (started && this.effects.length) this.drawEffects(reducedMotion);
    }
  }

  window.ArcadeRenderer = ArcadeRenderer;
})();
