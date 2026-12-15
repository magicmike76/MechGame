// Scratch preview page for the mech art (not part of the game).
import { MECH_ORDER, type MechClassId } from '@mech/shared';
import { type MechStyle, type MechView, WALK_FRAMES, mechArtInfo, paintMechArm, paintMechBody } from './render/mechArt.ts';

const TEAM = '#3d8bfd';
const params = new URLSearchParams(location.search);
const c = document.getElementById('c') as HTMLCanvasElement;
const ctx = c.getContext('2d')!;

function tinted(src: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const o = out.getContext('2d')!;
  o.drawImage(src, 0, 0);
  o.globalCompositeOperation = 'multiply';
  o.fillStyle = color;
  o.fillRect(0, 0, out.width, out.height);
  o.globalCompositeOperation = 'destination-in';
  o.drawImage(src, 0, 0);
  return out;
}

/** Body + tinted trim + (side view) the weapon arm, composited like the game does. */
function sprite(id: MechClassId, view: MechView, frame: number, style: MechStyle) {
  const body = paintMechBody(id, view, frame, false, false, style);
  const trim = paintMechBody(id, view, frame, false, true, style);
  const out = document.createElement('canvas');
  out.width = body.canvas.width;
  out.height = body.canvas.height;
  const o = out.getContext('2d')!;
  o.drawImage(body.canvas, 0, 0);
  o.drawImage(tinted(trim.canvas, TEAM), 0, 0);
  if (view === 'side') {
    const info = mechArtInfo(id);
    const arm = paintMechArm(id, false, style);
    const armTrim = paintMechArm(id, true, style);
    const sx = body.originX * out.width + info.shoulder.x * 2 - arm.originX * arm.canvas.width;
    const sy = body.originY * out.height - info.shoulder.y * 2 - arm.originY * arm.canvas.height;
    o.drawImage(arm.canvas, sx, sy);
    o.drawImage(tinted(armTrim.canvas, TEAM), sx, sy);
  }
  return { canvas: out, ox: body.originX * out.width, oy: body.originY * out.height };
}

function ground(w: number, h: number) {
  ctx.fillStyle = '#4a6b33';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 3000; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,200,0.06)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 3, 3);
  }
}

function shadow(x: number, y: number, rx: number) {
  const g = ctx.createRadialGradient(x, y, 2, x, y, rx);
  g.addColorStop(0, 'rgba(8,14,6,0.5)');
  g.addColorStop(1, 'rgba(8,14,6,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, rx * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();
}

const SCALE = 2.4; // texture px (already 2x) -> screen

if (!params.has('anim')) {
  // Still sheet: old | new clean | new worn | new battered, side and front views.
  const cols: [string, MechStyle][] = [
    ['Current', { detail: false, wear: 0 }],
    ['New: fresh', { detail: true, wear: 0 }],
    ['New: worn', { detail: true, wear: 1 }],
    ['New: battered', { detail: true, wear: 2 }],
  ];
  const view = (params.get('view') ?? 'side') as MechView;
  const ids = (params.get('mechs')?.split(',') ?? MECH_ORDER) as MechClassId[];
  const colW = 420;
  const rowH = 330;
  c.width = 160 + cols.length * colW;
  c.height = 50 + ids.length * rowH;
  ground(c.width, c.height);
  ctx.fillStyle = '#f2f0e6';
  ctx.font = 'bold 18px Segoe UI, sans-serif';
  cols.forEach(([name], i) => ctx.fillText(name, 160 + i * colW + 110, 32));
  ids.forEach((id, r) => {
    ctx.font = 'bold 18px Segoe UI, sans-serif';
    ctx.fillStyle = '#f2f0e6';
    ctx.fillText(id[0].toUpperCase() + id.slice(1), 20, 60 + r * rowH + rowH / 2);
    cols.forEach(([, style], i) => {
      const s = sprite(id, view, 0, style);
      const fx = 160 + i * colW + colW / 2;
      const fy = 50 + (r + 1) * rowH - 22;
      shadow(fx, fy, 60);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(s.canvas, fx - s.ox * SCALE, fy - s.oy * SCALE, s.canvas.width * SCALE, s.canvas.height * SCALE);
    });
  });
  (window as unknown as { ready: boolean }).ready = true;
} else {
  // Walking in place: current motion (left) vs heavier motion with sway, footfall dust and steam (right).
  const ids = (params.get('mechs')?.split(',') ?? ['striker', 'titan']) as MechClassId[];
  const SCALE = 1.25;
  const colW = 420;
  const rowH = 300;
  c.width = 120 + 2 * colW;
  c.height = 40 + ids.length * rowH;
  const bg = document.createElement('canvas');
  bg.width = c.width;
  bg.height = c.height;
  const real = ctx;
  {
    const b = bg.getContext('2d')!;
    b.fillStyle = '#4a6b33';
    b.fillRect(0, 0, bg.width, bg.height);
    for (let i = 0; i < 3000; i++) {
      b.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,200,0.06)';
      b.fillRect(Math.random() * bg.width, Math.random() * bg.height, 3, 3);
    }
  }
  const frames = ids.map((id) => ({
    old: Array.from({ length: WALK_FRAMES }, (_, f) => sprite(id, 'side', f, { detail: false, wear: 0 })),
    neu: Array.from({ length: WALK_FRAMES }, (_, f) => sprite(id, 'side', f, { detail: true, wear: 1 })),
  }));
  type Puff = { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number; color: string };
  const puffs: Puff[] = [];
  const heavy: Record<string, number> = { scout: 0.6, striker: 0.8, warden: 1, breaker: 1.1, titan: 1.4 };
  let last = performance.now();
  let t = 0;
  const lastStep = new Map<string, number>();
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    real.drawImage(bg, 0, 0);
    real.fillStyle = '#f2f0e6';
    real.font = 'bold 18px Segoe UI, sans-serif';
    real.fillText('Current', 120 + colW / 2 - 30, 28);
    real.fillText('New: heavier steps, sway, steam', 120 + colW + colW / 2 - 130, 28);
    ids.forEach((id, r) => {
      real.fillStyle = '#f2f0e6';
      real.fillText(id[0].toUpperCase() + id.slice(1), 16, 40 + r * rowH + rowH / 2);
      const w = heavy[id];
      // Same stride speed for both; heavier mechs take slower steps.
      const cycle = 0.75 * w + 0.35;
      const phase = ((t / cycle) % 1 + 1) % 1;
      const frame = Math.floor(phase * WALK_FRAMES) % WALK_FRAMES;
      const fy = 40 + (r + 1) * rowH - 30;
      for (const side of [0, 1]) {
        const fx = 120 + side * colW + colW / 2;
        const s = side ? frames[r].neu[frame] : frames[r].old[frame];
        shadow(fx, fy, 55);
        if (!side) {
          real.drawImage(s.canvas, fx - s.ox * SCALE, fy - s.oy * SCALE, s.canvas.width * SCALE, s.canvas.height * SCALE);
          continue;
        }
        // Two footfalls per cycle: the body drops and settles on each, rolls a little side to side,
        // and leans into the walk.
        const a = phase * Math.PI * 2;
        const impact = Math.pow(Math.abs(Math.cos(a)), 6); // peaks as each foot lands
        const bob = (impact * 3.2 - Math.abs(Math.sin(a)) * 1.2) * w * SCALE;
        const roll = Math.sin(a) * 0.022 * w;
        const lean = 0.035;
        real.save();
        real.translate(fx, fy);
        real.rotate(lean + roll);
        real.translate(0, bob * 0.6);
        // Stretch the upper body down onto the legs a little on impact (squash).
        real.scale(1, 1 - impact * 0.02 * w);
        real.drawImage(s.canvas, -s.ox * SCALE, -s.oy * SCALE, s.canvas.width * SCALE, s.canvas.height * SCALE);
        real.restore();
        // Footfall dust when a foot lands.
        const step = Math.floor(phase * 2);
        if (lastStep.get(id) !== step) {
          lastStep.set(id, step);
          const footX = fx + (step ? -8 : 10) * 2 * SCALE;
          for (let k = 0; k < 6 * w; k++)
            puffs.push({ x: footX + (Math.random() - 0.5) * 20, y: fy - 2, vx: (Math.random() - 0.5) * 60, vy: -Math.random() * 15, life: 0.7, max: 0.7, r: 4 + Math.random() * 4 * w, color: '150,130,100' });
        }
        // Steam venting from the back in short bursts.
        const info = mechArtInfo(id);
        const vx = fx + info.thruster.x * 2 * SCALE;
        const vy = fy - info.thruster.y * 2 * SCALE;
        const burst = Math.sin(t * 1.3 + r) > 0.55;
        if (burst && Math.random() < 0.8)
          puffs.push({ x: vx, y: vy, vx: -25 - Math.random() * 20, vy: -30 - Math.random() * 20, life: 1.1, max: 1.1, r: 3, color: '235,238,240' });
      }
    });
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.life -= dt;
      if (p.life <= 0) {
        puffs.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.r += dt * 10;
      const k = p.life / p.max;
      real.fillStyle = `rgba(${p.color},${0.45 * k})`;
      real.beginPath();
      real.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      real.fill();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  (window as unknown as { ready: boolean }).ready = true;
}
