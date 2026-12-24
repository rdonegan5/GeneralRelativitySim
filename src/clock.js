// Clocks panel: a far-away clock, a clock hovering at some radius, and the particle's own clock.
// Units: rs = 1, time in rs/c.
import { staticClockRate, redshiftedWavelength, wavelengthToRGB } from './physics.js?v=202612232349';
import { fitCanvas, fmt } from './ui.js?v=202612232349';

const GREEN = 530; // nm, what each clock face glows at

export function createClocks(canvas) {
  const S = { tFar: 0, tHover: 0, tPart: 0, rHover: 2, rate: 1, partRate: null, rev: 300 };

  // dtFar: far-away time that passed; partRate: the particle's dτ/dt (null if none)
  function update(dtFar, rHover, partDtau, partRateNow) {
    S.rHover = rHover;
    S.rate = staticClockRate(rHover, 1);
    S.tFar += dtFar;
    S.tHover += dtFar * S.rate;
    if (partDtau != null) S.tPart += partDtau;
    S.partRate = partRateNow;
  }
  function reset() { S.tFar = S.tHover = S.tPart = 0; }

  function draw() {
    const { ctx, w, h, s } = fitCanvas(canvas);
    ctx.fillStyle = '#04050a';
    ctx.fillRect(0, 0, w, h);
    const R = Math.min(w / 6.6, h / 4.2);
    const y = R + 22 * s;
    const lamH = redshiftedWavelength(GREEN, S.rHover, 1);
    face(ctx, w * 0.18, y, R, S.tFar / S.rev, wavelengthToRGB(GREEN), 'Far away', 'rate 1', s);
    face(ctx, w * 0.5, y, R, S.tHover / S.rev, wavelengthToRGB(lamH), `Hovering at ${fmt(S.rHover)} rs`, `rate ${fmt(S.rate, 4)}`, s, lamH);
    face(ctx, w * 0.82, y, R, S.tPart / S.rev, wavelengthToRGB(GREEN), 'On the particle', S.partRate == null ? 'no particle' : `rate ${fmt(S.partRate, 4)}`, s);
    // rate bars
    const bx = w * 0.2, bw = w * 0.74;
    let by = y + R + 52 * s;
    bar(ctx, bx, by, bw, 1, '#6fb7ff', 'far', s);
    bar(ctx, bx, by + 16 * s, bw, S.rate, rgb(wavelengthToRGB(lamH), '#552'), 'hovering', s);
    if (S.partRate != null) bar(ctx, bx, by + 32 * s, bw, Math.max(S.partRate, 0), '#ddd', 'particle', s);
    // the rate against radius: sqrt(1 - rs/r), log r from 1 to 100 rs
    by += 56 * s;
    const gh = h - by - 22 * s;
    if (gh > 40 * s) {
      const gx = w * 0.2, gw = w * 0.74;
      const X = (r) => gx + (Math.log10(r) / 2) * gw;
      const Y = (k) => by + gh - k * gh;
      ctx.strokeStyle = '#1f2533';
      ctx.lineWidth = 1 * s;
      ctx.strokeRect(gx, by, gw, gh);
      ctx.strokeStyle = '#6fb7ff';
      ctx.lineWidth = 1.5 * s;
      ctx.beginPath();
      for (let i = 0; i <= 200; i++) {
        const r = Math.pow(10, (2 * i) / 200);
        const k = staticClockRate(r, 1);
        i ? ctx.lineTo(X(r), Y(k)) : ctx.moveTo(X(r), Y(k));
      }
      ctx.stroke();
      const rr = Math.min(Math.max(S.rHover, 1), 100);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(X(rr), Y(staticClockRate(rr, 1)), 4 * s, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#8d95a8';
      ctx.font = `${10 * s}px system-ui`;
      ctx.fillText('√(1 − rs/r)', w * 0.03, by + 10 * s);
      ctx.fillText('1 rs', gx, by + gh + 13 * s);
      ctx.textAlign = 'center';
      ctx.fillText('10 rs', X(10), by + gh + 13 * s);
      ctx.textAlign = 'right';
      ctx.fillText('100 rs', gx + gw, by + gh + 13 * s);
      ctx.textAlign = 'left';
    }
  }

  function readout() {
    const lamH = redshiftedWavelength(GREEN, S.rHover, 1);
    const lines = [
      `Hovering at r = ${fmt(S.rHover)} rs: dτ/dt = √(1 − rs/r) = ${fmt(S.rate, 5)}`,
      `  1 hour far away = ${fmtDur(3600 * S.rate)} on this clock; its ${GREEN} nm glow arrives as ${Number.isFinite(lamH) ? fmt(lamH) + ' nm' : '∞ (no light gets out)'}${lamH > 700 ? ' (infrared: invisible)' : ''}`,
    ];
    if (S.partRate != null) lines.push(`On the particle: dτ/dt = (1 − rs/r)/E = ${fmt(S.partRate, 5)} (gravity and its speed together)`);
    return lines.join('\n');
  }

  return { S, update, reset, draw, readout };
}

function fmtDur(sec) {
  if (sec >= 60) return `${Math.floor(sec / 60)} min ${fmt(sec % 60, 2)} s`;
  return `${fmt(sec)} s`;
}

function rgb(c, fallback) {
  return c[0] + c[1] + c[2] < 20 ? fallback : `rgb(${c[0]},${c[1]},${c[2]})`;
}

function face(ctx, x, y, R, turns, color, label, sub, s, lam) {
  const col = rgb(color, '#2a1010');
  const g = ctx.createRadialGradient(x, y, R * 0.2, x, y, R * 1.25);
  g.addColorStop(0, col);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, R * 1.25, 0, 2 * Math.PI); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#080a10';
  ctx.strokeStyle = col;
  ctx.lineWidth = 3 * s;
  ctx.beginPath(); ctx.arc(x, y, R, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  ctx.lineWidth = 1.5 * s;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 2 * Math.PI;
    ctx.beginPath();
    ctx.moveTo(x + Math.sin(a) * R * 0.82, y - Math.cos(a) * R * 0.82);
    ctx.lineTo(x + Math.sin(a) * R * 0.95, y - Math.cos(a) * R * 0.95);
    ctx.stroke();
  }
  // a "minute" hand (1 turn per rev) and an "hour" hand (1 turn per 12)
  hand(ctx, x, y, R * 0.55, (turns / 12) * 2 * Math.PI, 3.5 * s, '#cfd6e6');
  hand(ctx, x, y, R * 0.85, turns * 2 * Math.PI, 2 * s, col);
  ctx.fillStyle = '#e6e9f2';
  ctx.textAlign = 'center';
  ctx.font = `${12 * s}px system-ui`;
  ctx.fillText(label, x, y + R + 18 * s);
  ctx.fillStyle = '#8d95a8';
  ctx.font = `${11 * s}px ui-monospace, Consolas, monospace`;
  ctx.fillText(sub, x, y + R + 33 * s);
  if (lam > 700) ctx.fillText(Number.isFinite(lam) ? 'infrared' : 'no light out', x, y - R - 8 * s);
  ctx.textAlign = 'left';
}

function hand(ctx, x, y, len, a, wdt, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = wdt;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(a) * len, y - Math.cos(a) * len); ctx.stroke();
  ctx.lineCap = 'butt';
}

function bar(ctx, x, y, w, frac, color, label, s) {
  ctx.fillStyle = '#121725';
  ctx.fillRect(x, y, w, 10 * s);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), 10 * s);
  ctx.fillStyle = '#8d95a8';
  ctx.font = `${10 * s}px system-ui`;
  ctx.textAlign = 'right';
  ctx.fillText(label, x - 6 * s, y + 9 * s);
  ctx.textAlign = 'left';
}
