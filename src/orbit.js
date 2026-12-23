// Orbit panel: a test particle on an exact Schwarzschild geodesic, seen from above.
// Units: rs = 1 (M = 0.5), time in rs/c.
import { Particle, orbitFromPE, launch, classifyOrbit, exactPrecession, weakFieldPrecession, circularSpeed } from './physics.js?v=202612232301';
import { fitCanvas, fmt } from './ui.js?v=202612232301';

const M = 0.5;
const DEG = 180 / Math.PI;

export const PRESETS = {
  rosette: { p: 12, e: 0.5 },
  weak: { p: 50, e: 0.4 },
  whirl: { p: 3.8, e: 0.6 },
  isco: { circular: 3 },
  plunge: { r: 8, vr: 0, vt: 0.12 },
};

export function createOrbit(canvas) {
  const S = {
    particle: null,
    trail: [],
    info: null, // classifyOrbit result
    viewR: 20,
    launchDrag: null, // {x0, y0, x1, y1} in rs while the user drags
    preview: [],
  };

  function start(part, info) {
    S.particle = part;
    S.info = info;
    S.trail = [[part.r * Math.cos(part.phi), part.r * Math.sin(part.phi)]];
    const far = info.kind === 'bound' ? info.rApo : Math.max(part.r, 8);
    S.viewR = Math.min(Math.max(far * 1.15, 4.5), info.kind === 'escape' ? Math.max(part.r * 2.5, 20) : 120);
  }

  function preset(name) {
    const pr = PRESETS[name];
    if (pr.p) {
      const o = orbitFromPE(pr.p, pr.e, M);
      const part = new Particle({ r: o.rApo, phi: Math.PI / 2, ur: 0, E: o.E, L: o.L, M });
      start(part, classifyOrbit(o.E, o.L, M, o.rApo));
    } else if (pr.circular) {
      const r = pr.circular;
      const l = launch(r, 0, circularSpeed(r, M), M);
      start(new Particle({ r, phi: Math.PI / 2, ur: l.ur, E: l.E, L: l.L, M }), { kind: 'circular', rApo: r, rPeri: r });
    } else {
      const l = launch(pr.r, pr.vr, pr.vt, M);
      start(new Particle({ r: pr.r, phi: Math.PI / 2, ur: l.ur, E: l.E, L: l.L, M }), classifyOrbit(l.E, l.L, M, pr.r));
    }
  }

  // ---- launching by drag ----
  function toWorld(ev) {
    const rect = canvas.getBoundingClientRect();
    const k = S.viewR / (Math.min(rect.width, rect.height) / 2);
    return [(ev.clientX - rect.left - rect.width / 2) * k, -(ev.clientY - rect.top - rect.height / 2) * k];
  }
  function launchFromDrag(d) {
    const r = Math.hypot(d.x0, d.y0);
    const rect = canvas.getBoundingClientRect();
    const k = S.viewR / (Math.min(rect.width, rect.height) / 2);
    const lenPx = Math.hypot(d.x1 - d.x0, d.y1 - d.y0) / k;
    const speed = Math.min(lenPx / (Math.min(rect.width, rect.height) * 0.5), 0.97);
    const phi = Math.atan2(d.y0, d.x0);
    const ang = Math.atan2(d.y1 - d.y0, d.x1 - d.x0);
    const vr = speed * Math.cos(ang - phi);
    const vt = speed * Math.sin(ang - phi);
    const l = launch(r, vr, vt, M);
    return { r, phi, speed, l, info: classifyOrbit(l.E, l.L, M, r) };
  }
  canvas.addEventListener('pointerdown', (ev) => {
    const [x, y] = toWorld(ev);
    if (Math.hypot(x, y) < 1.05) return;
    canvas.setPointerCapture(ev.pointerId);
    S.launchDrag = { x0: x, y0: y, x1: x, y1: y };
    S.preview = [];
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!S.launchDrag) return;
    const [x, y] = toWorld(ev);
    S.launchDrag.x1 = x;
    S.launchDrag.y1 = y;
    // a quick preview of the path
    const L = launchFromDrag(S.launchDrag);
    const p = new Particle({ r: L.r, phi: L.phi, ur: L.l.ur, E: L.l.E, L: L.l.L, M, eta: 0.01 });
    const pts = [];
    for (let i = 0; i < 2500 && p.step(); i++) if (i % 4 === 0) pts.push([p.r * Math.cos(p.phi), p.r * Math.sin(p.phi)]);
    S.preview = pts;
    S.previewInfo = L;
  });
  const end = (ev) => {
    if (!S.launchDrag) return;
    const d = S.launchDrag;
    S.launchDrag = null;
    S.preview = [];
    if (Math.hypot(d.x1 - d.x0, d.y1 - d.y0) < 1e-6) return;
    const L = launchFromDrag(d);
    start(new Particle({ r: L.r, phi: L.phi, ur: L.l.ur, E: L.l.E, L: L.l.L, M }), L.info);
    S.onLaunch && S.onLaunch();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', () => { S.launchDrag = null; S.preview = []; });

  // Advance by `dt` of far-away time (or of the particle's own time if proper).
  function update(dt, proper) {
    const p = S.particle;
    if (!p || p.fell) return;
    const before = p.periapses.length;
    const end = proper ? p.tau + dt : p.t + dt;
    const minGap = S.viewR * 0.006;
    for (let n = 0; n < 40000 && (proper ? p.tau : p.t) < end; n++) {
      if (!p.step()) break;
      const last = S.trail[S.trail.length - 1];
      const x = p.r * Math.cos(p.phi), y = p.r * Math.sin(p.phi);
      if (!last || Math.hypot(x - last[0], y - last[1]) > minGap) S.trail.push([x, y]);
    }
    if (S.trail.length > 8000) S.trail.splice(0, S.trail.length - 8000);
    if (p.periapses.length !== before && S.onPeri) S.onPeri();
  }

  function draw() {
    const { ctx, w, h } = fitCanvas(canvas);
    const cx = w / 2, cy = h / 2;
    const k = Math.min(w, h) / 2 / S.viewR; // px per rs
    const X = (x) => cx + x * k, Y = (y) => cy - y * k;
    ctx.fillStyle = '#04050a';
    ctx.fillRect(0, 0, w, h);
    // distance rings
    ctx.lineWidth = 1;
    const stepR = niceStep(S.viewR);
    ctx.strokeStyle = '#141a28';
    ctx.fillStyle = '#4a5468';
    ctx.font = `${11 * (w / canvas.clientWidth)}px system-ui`;
    for (let r = stepR; r < S.viewR * 1.5; r += stepR) {
      ctx.beginPath(); ctx.arc(cx, cy, r * k, 0, 2 * Math.PI); ctx.stroke();
      ctx.fillText(`${fmt(r)} rs`, cx + r * k * 0.707 + 3, cy - r * k * 0.707);
    }
    // ISCO, photon sphere, horizon
    ring(ctx, cx, cy, 3 * k, '#2c5d8f', [4, 4]);
    ring(ctx, cx, cy, 1.5 * k, '#8f6a2c', [2, 3]);
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(k, 1.5), 0, 2 * Math.PI); ctx.fill();
    ctx.strokeStyle = '#ffb547'; ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(k, 1.5), 0, 2 * Math.PI); ctx.stroke();

    const p = S.particle;
    // periapsis spokes: each new periapsis further round = the precession
    if (p) {
      const n = p.periapses.length;
      p.periapses.slice(-12).forEach((pe, i, arr) => {
        const a = 0.15 + (0.6 * (i + 1)) / arr.length;
        ctx.strokeStyle = `rgba(255,181,71,${a})`;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(X(pe.r * Math.cos(pe.phi)), Y(pe.r * Math.sin(pe.phi))); ctx.stroke();
      });
      if (n) {
        const pe = p.periapses[n - 1];
        ctx.fillStyle = '#ffb547';
        ctx.beginPath(); ctx.arc(X(pe.r * Math.cos(pe.phi)), Y(pe.r * Math.sin(pe.phi)), 3.5, 0, 2 * Math.PI); ctx.fill();
      }
    }
    // trail
    const tr = S.trail;
    if (tr.length > 1) {
      ctx.lineWidth = 1.4 * (w / canvas.clientWidth);
      const N = tr.length;
      for (let i = 1; i < N; i++) {
        const a = 0.12 + 0.88 * (i / N) ** 2;
        ctx.strokeStyle = `rgba(111,183,255,${a})`;
        ctx.beginPath(); ctx.moveTo(X(tr[i - 1][0]), Y(tr[i - 1][1])); ctx.lineTo(X(tr[i][0]), Y(tr[i][1])); ctx.stroke();
      }
    }
    if (p) {
      ctx.fillStyle = p.fell ? '#ff6b5a' : '#fff';
      ctx.beginPath(); ctx.arc(X(p.r * Math.cos(p.phi)), Y(p.r * Math.sin(p.phi)), 4.5 * (w / canvas.clientWidth), 0, 2 * Math.PI); ctx.fill();
    }
    // launch preview
    if (S.launchDrag) {
      const d = S.launchDrag;
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      S.preview.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      ctx.stroke();
      // circle: the drag length that gives a circular orbit here
      const rr = Math.hypot(d.x0, d.y0);
      if (rr > 1.5) {
        const vc = circularSpeed(rr, M);
        const px = vc * Math.min(canvas.clientWidth, canvas.clientHeight) * 0.5 * (w / canvas.clientWidth);
        ring(ctx, X(d.x0), Y(d.y0), px, 'rgba(111,183,255,0.5)', [2, 4]);
      }
      ctx.setLineDash([]);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(X(d.x0), Y(d.y0)); ctx.lineTo(X(d.x1), Y(d.y1)); ctx.stroke();
    }
    // legend
    ctx.font = `${11 * (w / canvas.clientWidth)}px system-ui`;
    ctx.fillStyle = '#8f6a2c'; ctx.fillText('photon sphere 1.5 rs', 8 * (w / canvas.clientWidth), h - 26 * (w / canvas.clientWidth));
    ctx.fillStyle = '#4b86c4'; ctx.fillText('ISCO 3 rs (last stable circle)', 8 * (w / canvas.clientWidth), h - 10 * (w / canvas.clientWidth));
  }

  function readout(massSun, msPerRs) {
    const p = S.particle;
    if (S.launchDrag && S.previewInfo) {
      const L = S.previewInfo;
      const i = L.info;
      return `Launch at r = ${fmt(L.r)} rs, speed ${fmt(L.speed)} c (circular here: ${L.r > 1.5 ? fmt(circularSpeed(L.r, M)) + ' c' : 'none'})\n` +
        (i.kind === 'bound' ? `→ bound: p = ${fmt(i.p)} rs, e = ${fmt(i.e)}, precesses ${fmt(exactPrecession(i.p, i.e, M) * DEG)}° per orbit`
          : i.kind === 'escape' ? '→ escapes to infinity' : '→ falls in');
    }
    if (!p) return '';
    const lines = [];
    lines.push(`r = ${fmt(p.r)} rs   φ = ${fmt((p.phi * DEG) % 360)}°   orbits: ${Math.max(p.periapses.length - 1, 0)}`);
    const info = S.info;
    if (info && info.kind === 'bound') {
      const ex = exactPrecession(info.p, info.e, M) * DEG;
      const wf = weakFieldPrecession(info.p, M) * DEG;
      const meas = p.lastPrecession();
      lines.push(`p = ${fmt(info.p)} rs, e = ${fmt(info.e)}   precession per orbit:`);
      lines.push(`  measured ${meas == null ? '(after 2 periapses)' : fmt(meas * DEG) + '°'} · exact ${fmt(ex)}° · 6πGM/(c²a(1−e²)) ${fmt(wf)}°`);
    } else if (info && info.kind === 'circular') {
      lines.push('circular orbit at the ISCO: any nudge inward and it falls in');
    } else if (info && info.kind === 'escape') {
      lines.push('unbound: it swings past and escapes');
    } else {
      lines.push(p.fell ? 'crossed the horizon (far away it would seem to freeze there; see "Run on the particle\'s clock")' : 'plunging: no turning point outside the horizon');
    }
    const unit = msPerRs * 1000; // µs per rs/c
    lines.push(`far-away time t = ${fmt(p.t)} rs/c (${fmtTime(p.t * unit)})   own time τ = ${fmt(p.tau)} rs/c (${fmtTime(p.tau * unit)})   for M = ${fmt(massSun)} M☉`);
    return lines.join('\n');
  }

  return { S, preset, update, draw, readout };
}

function fmtTime(us) {
  if (us < 1000) return `${fmt(us)} µs`;
  if (us < 1e6) return `${fmt(us / 1000)} ms`;
  return `${fmt(us / 1e6)} s`;
}

function ring(ctx, x, y, r, color, dash) {
  ctx.strokeStyle = color;
  ctx.setLineDash(dash);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.stroke();
  ctx.setLineDash([]);
}

function niceStep(R) {
  const raw = R / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
