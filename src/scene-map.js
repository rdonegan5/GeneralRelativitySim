// The Play view's scene map: the hole's equatorial plane seen from above (the spin axis points at
// you), with everything in the scene on it as a handle you can drag: the camera, observers, test
// particles and light rays (drag the dot to move it, the arrow tip to aim it and set its speed), and
// the second hole. Distances are Boyer–Lindquist r in units of M, drawn to scale.
//
// By default the map turns with the camera, so the way the camera looks is always up the map and
// its left and right are the view's (setTurn(false): φ = 0 to the right, fixed).
//
// createMap(canvas, hooks) → { draw(), fit(), zoom(f), setTurn(on) }. hooks:
//   scene(): { H, rings: [{r, label, color, dash}], cam: {r, ph, type, yaw, arrow: {v, ang, launch} | null}, holes: [{x, y, r}] | null,
//              items: [{id, kind: 'observer'|'particle'|'photon', r, ph, color, label, trail, arrow: {v, ang} | null}],
//              selected, tool }
//   moveCam(r, ph, phase), move(id, r, ph, phase), aim(id, v, ang, phase), add(tool, r, ph), select(id | null),
//   moveHole(x, y, phase): drag of the second hole (two-hole mode)
// phase: 'start' | 'move' | 'end' (the caller records one undo step per drag at 'end').

export const ARROW_PX = 70; // an arrow this long is the speed of light

export function createMap(canvas, hooks) {
  const ctx = canvas.getContext('2d');
  let half = 30; // half-width of the map, in M
  let auto = true; // follow the camera until the user zooms
  let drag = null;
  let hover = null;
  let W = 0, Hh = 0, dpr = 1;
  let turn = true; // turn with the camera
  let rot = 0; // the map's rotation (rad, counter-clockwise)

  const size = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth;
    Hh = canvas.clientHeight;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(Hh * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(Hh * dpr);
    }
  };
  const k = () => Math.min(W, Hh) / (2 * half); // px per M
  const toPx = (x, y) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    return [W / 2 + (x * c - y * s) * k(), Hh / 2 - (x * s + y * c) * k()];
  };
  const toM = (px, py) => {
    const xr = (px - W / 2) / k(), yr = (Hh / 2 - py) / k();
    const c = Math.cos(rot), s = Math.sin(rot);
    return [xr * c + yr * s, -xr * s + yr * c];
  };
  const polar = (r, ph) => toPx(r * Math.cos(ph), r * Math.sin(ph));
  /** local frame at azimuth ph: outward and east (+φ) unit vectors, in screen px directions */
  const frame = (ph) => ({ out: [Math.cos(ph + rot), -Math.sin(ph + rot)], east: [-Math.sin(ph + rot), -Math.cos(ph + rot)] });
  const arrowTip = (it) => {
    const [x, y] = polar(it.r, it.ph);
    const f = frame(it.ph);
    const L = (it.kind === 'photon' ? 0.55 : it.arrow.v) * ARROW_PX;
    const c = Math.cos(it.arrow.ang), s = Math.sin(it.arrow.ang);
    return [x + L * (c * f.out[0] + s * f.east[0]), y + L * (c * f.out[1] + s * f.east[1])];
  };

  function fit() {
    const sc = hooks.scene();
    let need = Math.max(8, sc.cam.r * 1.15);
    for (const it of sc.items) need = Math.max(need, it.r * 1.15);
    if (sc.holes) for (const h of sc.holes) need = Math.max(need, Math.hypot(h.x, h.y) * 2.5);
    if (sc.H.cosmo) need = Math.min(need, sc.H.cosmo * 1.1);
    half = need;
    auto = true;
    draw();
  }
  function zoom(f) {
    half = Math.min(1e6, Math.max(0.5, half * f));
    auto = false;
    draw();
  }

  function draw() {
    size();
    if (!W || !Hh) return;
    const sc = hooks.scene();
    // turned so the camera's line of sight (to the hole, then turned by the free look) points up;
    // held still while something on the map is being dragged
    if (!drag || drag.kind === 'pan') rot = turn && !sc.holes ? -sc.cam.ph - Math.PI / 2 - (sc.cam.yaw || 0) : 0;
    if (auto) {
      const want = Math.max(8, sc.cam.r * 1.15);
      if (want > half * 1.02 || want < half * 0.6) half = sc.H.cosmo ? Math.min(want, sc.H.cosmo * 1.1) : want;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, Hh);
    ctx.fillStyle = 'rgba(6,8,14,0.92)';
    ctx.fillRect(0, 0, W, Hh);
    const kk = k();
    const [cx, cy] = toPx(0, 0);
    // distance rings for scale: 1, 2, 5 × 10ⁿ M
    const e = Math.floor(Math.log10(half));
    ctx.font = '10px system-ui, sans-serif';
    ctx.lineWidth = 1;
    for (const m of [1, 2, 5, 10]) {
      const R = m * 10 ** e;
      if (R > half * 1.4 || R * kk < 18) continue;
      ctx.strokeStyle = 'rgba(120,135,170,0.13)';
      ctx.beginPath(); ctx.arc(cx, cy, R * kk, 0, 2 * Math.PI); ctx.stroke();
      ctx.fillStyle = 'rgba(150,160,190,0.45)';
      ctx.fillText(`${R} M`, cx + R * kk * 0.71 + 2, cy - R * kk * 0.71 - 2);
    }
    if (sc.holes) {
      for (const h of sc.holes) {
        const [x, y] = toPx(h.x, h.y);
        ctx.fillStyle = '#000'; ctx.strokeStyle = '#ffb547';
        ctx.beginPath(); ctx.arc(x, y, Math.max(3, h.r * kk), 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      }
    } else {
      // the hole: special radii
      for (const ring of sc.rings) {
        if (!(ring.r > 0)) continue;
        const R = ring.r * kk;
        if (R > Math.hypot(W, Hh)) continue;
        ctx.setLineDash(ring.dash || []);
        ctx.strokeStyle = ring.color;
        ctx.beginPath(); ctx.arc(cx, cy, Math.max(R, 0.5), 0, 2 * Math.PI); ctx.stroke();
        ctx.setLineDash([]);
        if (ring.fill) { ctx.fillStyle = ring.fill; ctx.fill(); }
        if (ring.label && R > 14) {
          ctx.fillStyle = ring.color;
          const a = ring.labelAngle ?? -0.35;
          ctx.fillText(ring.label, cx + R * Math.cos(a) + 3, cy + R * Math.sin(a));
        }
      }
      // the spin direction
      if (sc.spin) {
        const R = Math.max(12, (sc.rings[0]?.r || 1) * kk * 0.6);
        // (an arc round the centre: the same whichever way the map is turned)
        ctx.strokeStyle = 'rgba(255,181,71,0.7)';
        ctx.beginPath(); ctx.arc(cx, cy, R, -2.2, -0.9); ctx.stroke();
        const s = Math.sign(sc.spin);
        const ax = cx + R * Math.cos(s > 0 ? -0.9 : -2.2), ay = cy + R * Math.sin(s > 0 ? -0.9 : -2.2);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - 5 * s, ay - 1); ctx.lineTo(ax - 1 * s, ay + 5); ctx.fillStyle = 'rgba(255,181,71,0.7)'; ctx.fill();
      }
    }
    // trails, then items
    for (const it of sc.items) {
      if (!it.trail || it.trail.length < 2) continue;
      ctx.strokeStyle = it.color.replace(')', ',0.55)').replace('rgb(', 'rgba(');
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      it.trail.forEach(([r, ph], i) => { const [x, y] = polar(r, ph); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    for (const it of sc.items) {
      const [x, y] = polar(it.r, it.ph);
      const sel = sc.selected === it.id;
      if (it.arrow && (sel || hover === it.id || it.kind === 'photon')) {
        const [tx, ty] = arrowTip(it);
        ctx.strokeStyle = it.color; ctx.fillStyle = it.color; ctx.lineWidth = sel ? 2 : 1.2;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
        const a = Math.atan2(ty - y, tx - x);
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - 7 * Math.cos(a - 0.4), ty - 7 * Math.sin(a - 0.4)); ctx.lineTo(tx - 7 * Math.cos(a + 0.4), ty - 7 * Math.sin(a + 0.4)); ctx.fill();
        if (sel) { ctx.beginPath(); ctx.arc(tx, ty, 6, 0, 2 * Math.PI); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke(); }
        if (sel && it.kind === 'particle') {
          // the speed of light, for scale
          ctx.setLineDash([2, 3]); ctx.strokeStyle = 'rgba(255,255,255,0.25)';
          ctx.beginPath(); ctx.arc(x, y, ARROW_PX, 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]);
        }
        ctx.lineWidth = 1;
      }
      ctx.fillStyle = it.color;
      if (it.kind === 'observer') ctx.fillRect(x - 4, y - 4, 8, 8);
      else { ctx.beginPath(); ctx.arc(x, y, it.kind === 'photon' ? 3 : 4, 0, 2 * Math.PI); ctx.fill(); }
      if (it.dead) { ctx.strokeStyle = '#ff6b5a'; ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke(); }
      if (sel) { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 8, 0, 2 * Math.PI); ctx.stroke(); }
      if (it.label && (sel || hover === it.id)) { ctx.fillStyle = '#dfe5f2'; ctx.fillText(it.label, x + 8, y - 8); }
    }
    // the camera: a wedge pointing where it looks (at the hole, turned by the free look)
    {
      const c = sc.cam;
      let [x, y] = polar(c.r, c.ph);
      const off = x < 8 || y < 8 || x > W - 8 || y > Hh - 8;
      x = Math.min(W - 8, Math.max(8, x)); y = Math.min(Hh - 8, Math.max(8, y));
      // the free look turns the view left for a positive yaw (play-shader.js), so the wedge turns that way too
      const look = Math.atan2(cy - y, cx - x) - (c.yaw || 0);
      ctx.fillStyle = c.type === 'fall' ? '#ff8a6b' : c.type === 'orbit' ? '#7de0a0' : '#6fb7ff';
      ctx.beginPath();
      ctx.moveTo(x + 9 * Math.cos(look), y + 9 * Math.sin(look));
      ctx.lineTo(x + 7 * Math.cos(look + 2.5), y + 7 * Math.sin(look + 2.5));
      ctx.lineTo(x + 7 * Math.cos(look - 2.5), y + 7 * Math.sin(look - 2.5));
      ctx.fill();
      if (sc.selected === 'cam' || hover === 'cam') { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 10, 0, 2 * Math.PI); ctx.stroke(); }
      if (c.arrow && !off) {
        // its velocity (falling), or the launch arrow to drag (dashed): 70 px is light speed
        const [tx, ty] = arrowTip({ r: c.r, ph: c.ph, arrow: c.arrow });
        ctx.strokeStyle = ctx.fillStyle = c.arrow.launch ? 'rgba(255,138,107,0.85)' : '#ff8a6b';
        ctx.lineWidth = 1.6;
        ctx.setLineDash(c.arrow.launch ? [4, 3] : []);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.setLineDash([]);
        const a = Math.atan2(ty - y, tx - x);
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - 7 * Math.cos(a - 0.4), ty - 7 * Math.sin(a - 0.4)); ctx.lineTo(tx - 7 * Math.cos(a + 0.4), ty - 7 * Math.sin(a + 0.4)); ctx.fill();
        ctx.beginPath(); ctx.arc(tx, ty, 5, 0, 2 * Math.PI); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
        if (sc.selected === 'cam') { ctx.setLineDash([2, 3]); ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.beginPath(); ctx.arc(x, y, ARROW_PX, 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]); }
        ctx.lineWidth = 1;
      }
      ctx.fillStyle = '#dfe5f2';
      // keep the label inside the map: to the left of the camera when it is near the right edge
      const label = off ? `camera ${fmtR(c.r)} M →` : 'camera';
      const lw = ctx.measureText(label).width;
      const lx = x + 10 + lw > W - 4 ? x - 10 - lw : x + 10;
      ctx.fillText(label, lx, y + 12 > Hh - 4 ? y - 6 : y + 12);
    }
    ctx.fillStyle = 'rgba(150,160,190,0.6)';
    ctx.fillText(`${fmtR(2 * half)} M across${sc.note ? ' · ' + sc.note : ''}`, 6, Hh - 6);
  }

  // ---------------------------------------------------------------- picking and dragging
  function pick(px, py) {
    const sc = hooks.scene();
    // arrow tips of the selected item first (the camera's too), then items, then the camera, then holes
    if (sc.cam.arrow) {
      const [tx, ty] = arrowTip({ r: sc.cam.r, ph: sc.cam.ph, arrow: sc.cam.arrow });
      if (Math.hypot(px - tx, py - ty) < 9) return { kind: 'arrow', id: 'cam' };
    }
    for (const it of sc.items) {
      if (it.arrow && (sc.selected === it.id || it.kind === 'photon')) {
        const [tx, ty] = arrowTip(it);
        if (Math.hypot(px - tx, py - ty) < 9) return { kind: 'arrow', id: it.id };
      }
    }
    let best = null, bd = 11;
    for (const it of sc.items) {
      const [x, y] = polar(it.r, it.ph);
      const d = Math.hypot(px - x, py - y);
      if (d < bd) { bd = d; best = { kind: 'item', id: it.id }; }
    }
    {
      const c = sc.cam;
      let [x, y] = polar(c.r, c.ph);
      x = Math.min(W - 8, Math.max(8, x)); y = Math.min(Hh - 8, Math.max(8, y));
      const d = Math.hypot(px - x, py - y);
      if (d < bd) { bd = d; best = { kind: 'cam', id: 'cam' }; }
    }
    if (sc.holes) for (const h of sc.holes.slice(1)) {
      const [x, y] = toPx(h.x, h.y);
      const d = Math.hypot(px - x, py - y);
      if (d < Math.max(bd, h.r * k() + 4)) { bd = d; best = { kind: 'hole', id: 'hole' }; }
    }
    return best;
  }
  const pos = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };

  canvas.addEventListener('pointerdown', (e) => {
    const [px, py] = pos(e);
    canvas.setPointerCapture(e.pointerId);
    const sc = hooks.scene();
    const tool = sc.tool;
    if (tool && tool !== 'move') {
      const [x, y] = toM(px, py);
      hooks.add(tool, Math.hypot(x, y), Math.atan2(y, x));
      return;
    }
    const hit = pick(px, py);
    if (!hit) { hooks.select(null); drag = { kind: 'pan', x: px, y: py }; return; }
    if (hit.kind !== 'arrow') hooks.select(hit.id);
    drag = hit;
    const [x, y] = toM(px, py);
    emit(x, y, px, py, 'start');
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    const [px, py] = pos(e);
    if (!drag) {
      const h = pick(px, py);
      const id = h ? h.id : null;
      if (id !== hover) { hover = id; draw(); }
      canvas.style.cursor = h ? (h.kind === 'arrow' ? 'crosshair' : 'grab') : hooks.scene().tool !== 'move' ? 'copy' : 'default';
      return;
    }
    if (drag.kind === 'pan') return;
    const [x, y] = toM(px, py);
    emit(x, y, px, py, 'move');
  });
  const end = (e) => {
    if (drag && drag.kind !== 'pan') { const [px, py] = pos(e); const [x, y] = toM(px, py); emit(x, y, px, py, 'end'); }
    drag = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); zoom(Math.exp(e.deltaY * 0.0015)); }, { passive: false });

  function emit(x, y, px, py, phase) {
    const r = Math.hypot(x, y), ph = Math.atan2(y, x);
    if (drag.kind === 'cam') hooks.moveCam(r, ph, phase);
    else if (drag.kind === 'item') hooks.move(drag.id, r, ph, phase);
    else if (drag.kind === 'hole') hooks.moveHole(x, y, phase);
    else if (drag.kind === 'arrow') {
      const sc = hooks.scene();
      const it = drag.id === 'cam' ? sc.cam : sc.items.find((i) => i.id === drag.id);
      if (!it) return;
      const [x0, y0] = polar(it.r, it.ph);
      const f = frame(it.ph);
      const dx = px - x0, dy = py - y0;
      const o = dx * f.out[0] + dy * f.out[1], ea = dx * f.east[0] + dy * f.east[1];
      hooks.aim(drag.id, Math.hypot(o, ea) / ARROW_PX, Math.atan2(ea, o), phase);
    }
  }

  new ResizeObserver(() => draw()).observe(canvas);
  const setTurn = (on) => { turn = !!on; draw(); };
  return { draw, fit, zoom, setTurn, turning: () => turn };
}

const fmtR = (r) => (r >= 100 ? Math.round(r).toLocaleString('en') : +r.toPrecision(3));
