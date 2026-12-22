// Small shared helpers for the 2D panels.

// Sizes a canvas's backing store to its CSS size × devicePixelRatio; returns its 2D context.
export function fitCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { ctx, w, h, s: w / Math.max(canvas.clientWidth, 1) };
}

// A number with about 3 significant figures, plain for everyday sizes.
export function fmt(x, sig = 3) {
  if (x == null || Number.isNaN(x)) return '–';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '−∞';
  const a = Math.abs(x);
  if (a !== 0 && (a < 1e-3 || a >= 1e6)) {
    const [m, e] = x.toExponential(sig - 1).split('e');
    return `${m}×10${sup(e)}`;
  }
  const d = a >= 100 ? 0 : a >= 10 ? Math.max(sig - 2, 0) : a >= 1 ? sig - 1 : sig;
  return x.toFixed(d);
}

function sup(e) {
  const map = { '-': '⁻', '+': '', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  return [...e].map((c) => map[c] ?? c).join('');
}
