// Waves panel: a binary on a shrinking circular orbit (Newtonian + quadrupole radiation), the h+
// field it sends out across its orbital plane, the chirp seen face-on, and a ring of free test
// particles stretched by the wave. Units: total mass M = 1 (G = c = 1).
import { Binary, gwFrequency, inspiralTime, M_SUN_S, M_SUN_KM, MPC_KM } from './physics.js?v=202612231230';
import { fitCanvas, fmt } from './ui.js?v=202612231230';

const DT = 1; // history sample spacing (M)
const N = 150; // map resolution

export function createWaves(canvas) {
  const S = { bin: null, phase: [], a: [], q: 1, a0: 20, mergedAt: null, img: null, pauseUntil: 0 };

  function restart(q = S.q) {
    S.q = q;
    S.bin = new Binary({ q, a0: S.a0, aEnd: 6 });
    S.phase = [0];
    S.a = [S.a0];
    S.mergedAt = null;
  }
  restart();

  const lambda0 = Math.PI * Math.pow(S.a0, 1.5); // first wavelength
  const Rmap = 3 * lambda0;

  function update(dtM, nowMs) {
    const b = S.bin;
    if (b.merged) {
      if (S.mergedAt == null) S.mergedAt = b.t;
      // keep the clock running so the last waves move outward, then start again
      b.t += dtM;
      if (b.t - S.mergedAt > Rmap * 1.5) restart();
      return;
    }
    let left = dtM;
    while (left > 1e-9 && !b.merged) {
      const target = S.phase.length * DT;
      const h = Math.min(left, target - b.t);
      b.step(h);
      left -= h;
      if (b.t >= target - 1e-9) { S.phase.push(b.phase); S.a.push(b.a); }
    }
    if (nowMs) S.pauseUntil = 0;
  }

  // phase and separation at time t (null before the start or after the ISCO)
  function at(t) {
    if (t < 0) return null;
    const i = t / DT;
    const i0 = Math.floor(i);
    if (i0 + 1 >= S.phase.length) return null;
    const f = i - i0;
    return [S.phase[i0] + f * (S.phase[i0 + 1] - S.phase[i0]), S.a[i0] + f * (S.a[i0 + 1] - S.a[i0])];
  }

  function draw(massSun) {
    const { ctx, w, h, s } = fitCanvas(canvas);
    ctx.fillStyle = '#04050a';
    ctx.fillRect(0, 0, w, h);
    const b = S.bin;
    const eta = b.eta;
    // ---- the map (top) ----
    const mapH = Math.round(h * 0.64);
    const size = Math.min(w, mapH);
    if (!S.img) S.img = new ImageData(N, N);
    const data = S.img.data;
    const ref = (2 * eta) / S.a0 / (Rmap * 0.12);
    const t = b.t;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = ((i + 0.5) / N - 0.5) * 2 * Rmap;
        const y = (0.5 - (j + 0.5) / N) * 2 * Rmap;
        const r = Math.hypot(x, y);
        const k = (j * N + i) * 4;
        const st = at(t - r);
        let v = 0;
        if (st) {
          const amp = (2 * eta) / st[1] / Math.max(r, 30);
          v = (amp / ref) * Math.cos(2 * (st[0] - Math.atan2(y, x)));
        }
        v = Math.max(-1, Math.min(1, v));
        const fade = Math.min(1, (Rmap - r) / (Rmap * 0.08) + 0.15);
        const a = Math.abs(v) * Math.max(fade, 0);
        if (v > 0) { data[k] = 255 * a; data[k + 1] = 170 * a; data[k + 2] = 60 * a; }
        else { data[k] = 60 * a; data[k + 1] = 140 * a; data[k + 2] = 255 * a; }
        data[k] += 4; data[k + 1] += 5; data[k + 2] += 10;
        data[k + 3] = 255;
      }
    }
    const off = S.off || (S.off = new OffscreenCanvasShim(N));
    off.ctx.putImageData(S.img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    const mx = (w - size) / 2;
    ctx.drawImage(off.canvas, mx, 0, size, size);
    // the binary in an inset, true separation, zoomed
    const ir = Math.min(50 * s, size * 0.13);
    const ix = mx + size - ir - 10 * s, iy = ir + 10 * s;
    ctx.fillStyle = 'rgba(4,5,10,0.85)';
    ctx.strokeStyle = '#2a3346';
    ctx.lineWidth = 1 * s;
    ctx.beginPath(); ctx.arc(ix, iy, ir, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    const zk = (ir * 0.8) / (S.a0 * Math.max(b.m1, b.m2) / 1);
    const ph = b.phase;
    const r1 = b.a * b.m2, r2 = b.a * b.m1;
    dot(ctx, ix + Math.cos(ph) * r1 * zk, iy - Math.sin(ph) * r1 * zk, (3 + 4 * b.m1) * s, '#fff');
    dot(ctx, ix - Math.cos(ph) * r2 * zk, iy + Math.sin(ph) * r2 * zk, (3 + 4 * b.m2) * s, '#ffd28a');
    ctx.fillStyle = '#8d95a8';
    ctx.font = `${10 * s}px system-ui`;
    ctx.textAlign = 'center';
    ctx.fillText(`binary ×${fmt((zk * 2 * Rmap) / size)}`, ix, iy + ir + 12 * s);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#c3c9d6';
    ctx.font = `${11 * s}px system-ui`;
    ctx.fillText(`h₊ in the orbit's plane · map ${fmt((2 * Rmap * massSun * M_SUN_KM) / 1000)} thousand km across`, mx + 6 * s, mapH - 6 * s);
    if (b.merged) {
      ctx.fillStyle = '#ffb547';
      ctx.fillText('Reached the ISCO: merger and ringdown are not modelled', mx + 6 * s, 16 * s);
    }

    // ---- the chirp seen face-on (bottom left) ----
    const top = mapH + 8 * s, ch = h - top - 22 * s, cw = w * 0.66;
    ctx.strokeStyle = '#1a2131';
    ctx.strokeRect(0.5, top, cw, ch);
    const W = 2400; // M of time shown
    const hmax = S.a0 / 6;
    ctx.strokeStyle = '#6fb7ff';
    ctx.lineWidth = 1.3 * s;
    ctx.beginPath();
    let started = false;
    for (let x = 0; x <= cw; x += 1) {
      const tt = t - W + (x / cw) * W;
      const st = at(tt);
      if (!st) { started = false; continue; }
      const val = ((S.a0 / st[1]) * Math.cos(2 * st[0])) / hmax;
      const yy = top + ch / 2 - val * ch * 0.46;
      if (started) ctx.lineTo(x, yy); else { ctx.moveTo(x, yy); started = true; }
    }
    ctx.stroke();
    ctx.fillStyle = '#8d95a8';
    ctx.font = `${10 * s}px system-ui`;
    ctx.fillText(`h₊ face-on, last ${fmt(W * massSun * M_SUN_S * 1000)} ms`, 4 * s, top + ch + 14 * s);

    // ---- a ring of free particles (bottom right) ----
    const rx = cw + (w - cw) / 2, ry = top + ch / 2, rr = Math.min(w - cw, ch) * 0.3;
    const cur = b.merged ? null : [b.phase, b.a];
    const hp = cur ? ((S.a0 / cur[1]) * Math.cos(2 * cur[0])) / hmax : 0;
    const hx = cur ? ((S.a0 / cur[1]) * Math.sin(2 * cur[0])) / hmax : 0;
    const eps = 0.3;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 2 * Math.PI;
      const x0 = Math.cos(a), y0 = Math.sin(a);
      const dx = (eps / 2) * (hp * x0 + hx * y0), dy = (eps / 2) * (hx * x0 - hp * y0);
      dot(ctx, rx + (x0 + dx) * rr, ry - (y0 + dy) * rr, 2.6 * s, '#e6e9f2');
    }
    ctx.strokeStyle = '#1f2533';
    ctx.beginPath(); ctx.arc(rx, ry, rr, 0, 2 * Math.PI); ctx.stroke();
    ctx.fillStyle = '#8d95a8';
    ctx.textAlign = 'center';
    ctx.fillText('free particles (×10²⁰)', rx, top + ch + 14 * s);
    ctx.textAlign = 'left';
  }

  function readout(massSun) {
    const b = S.bin;
    const sec = massSun * M_SUN_S;
    const km = massSun * M_SUN_KM;
    const f = gwFrequency(b.a) / sec;
    const left = inspiralTime(b.a, b.m1, b.m2, 6) * sec;
    const D = 400 * MPC_KM;
    const hh = (4 * b.eta * km) / (b.a * D);
    const m1 = b.m1 * massSun, m2 = b.m2 * massSun;
    return `Masses ${fmt(m1)} + ${fmt(m2)} M☉ (total = the mass slider)   separation ${fmt(b.a)} GM/c² = ${fmt(b.a * km)} km\n` +
      `wave frequency ${fmt(f)} Hz   time to the ISCO ${b.merged ? '0' : fmt(left * 1000) + ' ms'}\n` +
      `strain 400 Mpc away (face-on): h ≈ ${fmt(hh)}   (a 4 km LIGO arm changes by ${fmt(hh * 4000)} m)`;
  }

  return { S, restart, update, draw, readout };
}

function dot(ctx, x, y, r, c) {
  ctx.fillStyle = c;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
}

// A small canvas to put the ImageData on (OffscreenCanvas where there is one).
function OffscreenCanvasShim(n) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(n, n) : Object.assign(document.createElement('canvas'), { width: n, height: n });
  return { canvas: c, ctx: c.getContext('2d') };
}
