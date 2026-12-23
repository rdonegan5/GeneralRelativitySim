// Rubber-sheet panel: Flamm's paraboloid seen from the side, with the particle's orbit on it.
// Units: rs = 1.
import { embeddingHeight, properRadialDistance } from './physics.js?v=202612230948';
import { fitCanvas, fmt } from './ui.js?v=202612230948';

export function createSheet(canvas) {
  const EL = 0.42; // viewing elevation (rad)

  function draw({ particle, trail, rCam }) {
    const { ctx, w, h, s } = fitCanvas(canvas);
    ctx.fillStyle = '#04050a';
    ctx.fillRect(0, 0, w, h);
    const far = particle ? Math.max(...trail.slice(-3000).map(([x, y]) => Math.hypot(x, y)), particle.r) : 10;
    const Rmax = Math.min(Math.max(far * 1.2, 8), 80);
    const zTop = embeddingHeight(Rmax, 1);
    const ce = Math.cos(EL), se = Math.sin(EL);
    const S = Math.min((w * 0.92) / (2 * Rmax), (h * 0.8) / (zTop * ce + 2 * Rmax * se));
    const cx = w / 2;
    const cy = h * 0.1 + Rmax * se * S; // where the top rim's centre sits
    const P = (r, phi) => {
      const X = r * Math.cos(phi), Y = r * Math.sin(phi), Z = embeddingHeight(r, 1) - zTop;
      return [cx + X * S, cy - (Z * ce + Y * se) * S];
    };
    // rings (log-spaced near the throat) and meridians
    ctx.lineWidth = 1 * s;
    const rings = [];
    for (let r = 1; r <= Rmax * 1.001; r = r < 2 ? r + 0.25 : r * 1.25) rings.push(r);
    rings.push(Rmax);
    for (const r of rings) {
      ctx.strokeStyle = `rgba(111,183,255,${0.18 + 0.25 * (1 - r / Rmax)})`;
      poly(ctx, Array.from({ length: 73 }, (_, i) => P(r, (i / 72) * 2 * Math.PI)));
    }
    for (let i = 0; i < 24; i++) {
      const phi = (i / 24) * 2 * Math.PI;
      ctx.strokeStyle = Math.sin(phi) > 0 ? 'rgba(111,183,255,0.12)' : 'rgba(111,183,255,0.3)';
      const pts = [];
      for (let r = 1; r <= Rmax; r += Math.max(0.02, (r - 1) * 0.08)) pts.push(P(r, phi));
      pts.push(P(Rmax, phi));
      poly(ctx, pts);
    }
    // the throat (horizon)
    ctx.fillStyle = '#000';
    ctx.strokeStyle = '#ffb547';
    ctx.lineWidth = 1.5 * s;
    const throat = Array.from({ length: 73 }, (_, i) => P(1, (i / 72) * 2 * Math.PI));
    poly(ctx, throat, true);
    // photon sphere, ISCO, camera radius
    mark(ctx, P, 1.5, '#c08a3a', s);
    mark(ctx, P, 3, '#4b86c4', s);
    if (rCam && rCam < Rmax) mark(ctx, P, rCam, 'rgba(255,255,255,0.5)', s);
    // the particle's recent path, laid on the surface
    if (trail && trail.length > 1) {
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.3 * s;
      poly(ctx, trail.slice(-1500).map(([x, y]) => P(Math.max(Math.hypot(x, y), 1), Math.atan2(y, x))));
    }
    if (particle) {
      const [px, py] = P(Math.max(particle.r, 1), particle.phi);
      ctx.fillStyle = particle.fell ? '#ff6b5a' : '#fff';
      ctx.beginPath(); ctx.arc(px, py, 4.5 * s, 0, 2 * Math.PI); ctx.fill();
    }
    ctx.font = `${11 * s}px system-ui`;
    ctx.fillStyle = '#c08a3a'; ctx.fillText('photon sphere', 8 * s, h - 38 * s);
    ctx.fillStyle = '#4b86c4'; ctx.fillText('ISCO', 8 * s, h - 24 * s);
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillText('camera\'s radius (white ring)', 8 * s, h - 10 * s);
    ctx.fillStyle = '#8d95a8'; ctx.textAlign = 'right';
    ctx.fillText(`edge: r = ${fmt(Rmax)} rs`, w - 8 * s, h - 10 * s);
    ctx.textAlign = 'left';
  }

  function readout(particle) {
    const r = particle ? Math.max(particle.r, 1) : 3;
    const who = particle ? 'the particle' : 'r = 3 rs';
    const dProper = properRadialDistance(1, r, 1);
    return `From the horizon out to ${who} (r = ${fmt(r)} rs): ${fmt(dProper)} rs of real distance, ` +
      `against ${fmt(r - 1)} rs in flat space.\nFrom 1.5 rs to 3 rs: ${fmt(properRadialDistance(1.5, 3, 1))} rs (flat: 1.5). ` +
      'Circles keep circumference 2πr; the extra room is all radial.';
  }

  return { draw, readout };
}

function poly(ctx, pts, fill) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (fill) { ctx.closePath(); ctx.fill(); }
  ctx.stroke();
}

function mark(ctx, P, r, color, s) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5 * s;
  ctx.setLineDash([4 * s, 3 * s]);
  poly(ctx, Array.from({ length: 73 }, (_, i) => P(r, (i / 72) * 2 * Math.PI)));
  ctx.setLineDash([]);
}
