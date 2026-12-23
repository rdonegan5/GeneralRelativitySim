// A short first-run tour: a few bubbles that point at parts of the page, with Back / Next / Skip.
// Shown once per page (remembered in localStorage), again when the address has ?tour=1 (the front
// door's Start button) or when the page's "Tour" button is pressed. While it runs, the body has the
// class "touring" (the Play view keeps its edges visible then).
//
// A step: { at: ['#a', '.b'], title, text, before() }. "at" lists places to point at, first visible
// one wins (so a step can point at a panel on a PC and at the button that opens it on a phone);
// none visible, or no "at": the bubble sits in the middle (or the step is passed over, with
// optional: true). before() runs first (open a tab, say).

const CSS = `
.tour-ring { position: fixed; z-index: 1000; border-radius: 12px; pointer-events: none;
  box-shadow: 0 0 0 2px #ffd79a, 0 0 0 9999px rgba(3, 4, 8, 0.62); transition: all 0.25s ease; }
.tour-ring.none { box-shadow: 0 0 0 9999px rgba(3, 4, 8, 0.62); width: 0 !important; height: 0 !important; }
.tour-tip { position: fixed; z-index: 1001; width: min(340px, calc(100vw - 24px)); background: #111522; color: #e6e9f2;
  border: 1px solid #6b5320; border-radius: 12px; padding: 12px 14px 10px; box-shadow: 0 10px 40px #000a;
  font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; transition: top 0.25s ease, left 0.25s ease; }
.tour-tip h4 { margin: 0 0 4px; font-size: 15px; color: #ffd79a; display: flex; gap: 8px; align-items: baseline; }
.tour-tip h4 small { margin-left: auto; color: #8d95a8; font-weight: 400; font-size: 12px; }
.tour-tip p { margin: 0 0 10px; color: #cfd5e3; }
.tour-tip .tour-nav { display: flex; gap: 6px; justify-content: flex-end; }
.tour-tip button { background: #151a26; color: #e6e9f2; border: 1px solid #1f2533; border-radius: 8px; padding: 6px 12px; font: inherit; font-size: 13px; cursor: pointer; min-height: 32px; }
.tour-tip button.primary { background: #2a2210; border-color: #6b5320; color: #ffd79a; font-weight: 600; }
.tour-tip button.skip { margin-right: auto; background: transparent; border-color: transparent; color: #8d95a8; }
`;

const KEY = (k) => `grsim.tour.${k}`;
function seen(key) {
  try { return localStorage.getItem(KEY(key)) === '1'; } catch { return false; }
}
function markSeen(key) {
  try { localStorage.setItem(KEY(key), '1'); } catch {}
}

// True when the address asks for the tour (?tour=1). Removes it, so a reload doesn't start it again.
export function tourAsked() {
  const u = new URL(location.href);
  if (!u.searchParams.has('tour')) return false;
  u.searchParams.delete('tour');
  history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  return true;
}

function visible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  // drawers slid off the screen (the phone layout) don't count; things further down a page that
  // scrolls do (the tour scrolls to them)
  if (r.right < 8 || r.left > innerWidth - 8) return false;
  if ((r.bottom < 8 || r.top > innerHeight - 8) && inFixed(el)) return false;
  const s = getComputedStyle(el);
  return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
}

function inFixed(el) {
  for (let e = el; e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true;
  return false;
}

let active = null;

export function startTour(steps, { key, onEnd } = {}) {
  if (active) active.end(false);
  if (!document.getElementById('tour-css')) {
    const st = document.createElement('style');
    st.id = 'tour-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  const ring = document.createElement('div');
  ring.className = 'tour-ring';
  const tip = document.createElement('div');
  tip.className = 'tour-tip';
  tip.setAttribute('role', 'dialog');
  tip.setAttribute('aria-live', 'polite');
  document.body.append(ring, tip);
  document.body.classList.add('touring');
  let i = 0;
  let dir = 1;
  let target = null;

  function place() {
    const vw = innerWidth, vh = innerHeight, pad = 6, gap = 12;
    tip.style.maxHeight = `${vh - 24}px`;
    tip.style.overflowY = 'auto';
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    if (!target) {
      ring.classList.add('none');
      ring.style.left = `${vw / 2}px`; ring.style.top = `${vh / 2}px`;
      tip.style.left = `${(vw - tw) / 2}px`;
      tip.style.top = `${Math.max(12, (vh - th) / 2)}px`;
      return;
    }
    ring.classList.remove('none');
    const r = target.getBoundingClientRect();
    const x0 = Math.max(4, r.left - pad), y0 = Math.max(4, r.top - pad);
    const x1 = Math.min(vw - 4, r.right + pad), y1 = Math.min(vh - 4, r.bottom + pad);
    Object.assign(ring.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
    // below, above, right, left of the target, else over its middle
    const cx = Math.min(vw - tw - 12, Math.max(12, (x0 + x1) / 2 - tw / 2));
    const cy = Math.min(vh - th - 12, Math.max(12, (y0 + y1) / 2 - th / 2));
    let x, y;
    if (y1 + gap + th < vh - 8) [x, y] = [cx, y1 + gap];
    else if (y0 - gap - th > 8) [x, y] = [cx, y0 - gap - th];
    else if (x1 + gap + tw < vw - 8) [x, y] = [x1 + gap, cy];
    else if (x0 - gap - tw > 8) [x, y] = [x0 - gap - tw, cy];
    else [x, y] = [cx, Math.max(12, vh - th - 16)];
    tip.style.left = `${Math.max(12, Math.min(vw - tw - 12, x))}px`;
    tip.style.top = `${Math.max(12, Math.min(vh - th - 12, y))}px`;
  }

  function show() {
    const s = steps[i];
    try { s.before?.(); } catch {}
    target = null;
    for (const sel of [].concat(s.at || [])) {
      const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
      if (visible(el)) { target = el; break; }
    }
    // an optional step whose target isn't on screen (a scenario card when there is none) is passed over
    if (s.optional && !target && steps[i + dir]) {
      i += dir;
      return show();
    }
    if (target) {
      const r = target.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) target.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
    const last = i === steps.length - 1;
    tip.innerHTML = `<h4><span></span><small>${i + 1} / ${steps.length}</small></h4><p></p>
      <div class="tour-nav"><button class="skip">${last ? '' : 'Skip tour'}</button>
      ${i ? '<button class="back">Back</button>' : ''}<button class="primary next">${last ? 'Done' : 'Next'}</button></div>`;
    tip.querySelector('h4 span').textContent = s.title;
    tip.querySelector('p').textContent = s.text;
    if (last) tip.querySelector('.skip').style.visibility = 'hidden';
    tip.querySelector('.skip').onclick = () => end(true);
    tip.querySelector('.next').onclick = () => (last ? end(true) : go(1));
    const back = tip.querySelector('.back');
    if (back) back.onclick = () => go(-1);
    // let a "before" that opens a panel finish its transition before measuring
    place();
    setTimeout(place, 280);
    tip.querySelector('.next').focus({ preventScroll: true });
  }
  function go(d) {
    dir = d;
    i = Math.max(0, Math.min(steps.length - 1, i + d));
    show();
  }
  function onKey(e) {
    if (e.key === 'Escape') end(true);
    else if (e.key === 'ArrowRight') { e.preventDefault(); i < steps.length - 1 ? go(1) : end(true); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  }
  const onMove = () => place();
  function end(finished) {
    if (key) markSeen(key);
    ring.remove();
    tip.remove();
    document.body.classList.remove('touring');
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', onMove);
    removeEventListener('scroll', onMove, true);
    active = null;
    onEnd?.(finished);
  }
  addEventListener('keydown', onKey, true);
  addEventListener('resize', onMove);
  addEventListener('scroll', onMove, true);
  active = { end };
  show();
  return active;
}

// Runs the tour if the address asks for it, or if this page's tour has never been seen.
export function firstRun(key, steps, opts = {}) {
  const asked = tourAsked();
  if (!asked && seen(key)) return false;
  setTimeout(() => startTour(steps, { key, ...opts }), opts.delay ?? 600);
  return true;
}

export const tourRunning = () => !!active;
