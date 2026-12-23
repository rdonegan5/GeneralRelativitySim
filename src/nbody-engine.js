// The many-body sandbox's engine: a PNSim (1PN EIH + 2.5PN, core/nbody.ts) and, optionally, a
// Newtonian "ghost" of the same bodies to compare with. It answers messages, so the same code runs
// in a worker (nbody-worker.js) or, if workers are unavailable, on the page.
//
// Commands: load {bodies, opts, track, ghost, t}, add {body | bodies, trackWith}, remove {id},
// set {id, body: {m, kind, x, v, R, name}} (edit one body, keep the rest), opts {opts},
// ghost {on}, run {until, budget}. Every answer is a snapshot of the whole state.
import { PNSim } from './core/index.js?v=202612231951';

export function createEngine() {
  let sim = new PNSim();
  let ghost = null;
  let sent = 0; // events already reported

  // positions always; velocities and radii of the real bodies too (the page edits them and keeps
  // them for undo and for links)
  const pack = (s, full) => {
    const n = s.n;
    const out = { ids: s.ids.slice(), m: Array.from(s.m), kind: s.kind.slice(), names: s.names.slice(), x: Array.from(s.y.subarray(0, 3 * n)) };
    if (full) { out.v = Array.from(s.y.subarray(3 * n, 6 * n)); out.R = Array.from(s.R); }
    return out;
  };

  function restartGhost() {
    if (!ghost) return false;
    ghost = new PNSim({ ...sim.o, pn1: false, rr: false });
    ghost.setBodies(sim.bodies());
    ghost.t = sim.t;
    return true;
  }

  function snapshot(reached) {
    const events = sim.events.slice(sent);
    sent = sim.events.length;
    return {
      type: 'state',
      t: sim.t,
      reached,
      ...pack(sim, true),
      track: sim.tracked(),
      ghost: ghost ? pack(ghost, false) : null,
      meas: sim.measurements(),
      pn: sim.pnParameter(),
      steps: sim.steps,
      tree: sim.treeNow && sim.lists ? { n: sim.m.filter((q) => q !== 0).length, pairs: sim.lists.pairs / Math.max(1, sim.n), pnPairs: (sim.lists.pnPairs ?? 0) / Math.max(1, sim.n), theta: sim.o.theta } : null,
      events,
    };
  }

  return function handle(msg) {
    switch (msg.cmd) {
      case 'load': {
        sim = new PNSim(msg.opts);
        sim.setBodies(msg.bodies);
        sim.t = msg.t ?? 0;
        for (const [a, b] of msg.track || []) sim.track(a, b);
        sent = 0;
        ghost = null;
        if (msg.ghost) {
          ghost = new PNSim({ ...msg.opts, pn1: false, rr: false });
          ghost.setBodies(msg.bodies.map((b) => ({ ...b, id: b.id })));
          ghost.t = sim.t;
        }
        return snapshot(true);
      }
      case 'add': {
        // one body, or several at once (a ring) in one rebuild
        const list = msg.bodies || [msg.body];
        const added = list.map((b) => {
          const id = sim.add(b);
          if (ghost) ghost.add({ ...b, id });
          return id;
        });
        if (msg.trackWith && added.length === 1) sim.track(added[0], msg.trackWith);
        return { ...snapshot(true), added: added[added.length - 1], addedAll: added };
      }
      case 'remove': {
        sim.remove(msg.id);
        if (ghost) ghost.remove(msg.id);
        return snapshot(true);
      }
      case 'set': {
        const ok = sim.set(msg.id, msg.body || {});
        // the Newtonian ghost starts again from the edited scene, so the two still compare like with like
        const ghostReset = ok && restartGhost();
        return { ...snapshot(true), ok, ghostReset };
      }
      case 'opts': {
        sim.setOptions(msg.opts);
        if (ghost) ghost.setOptions({ ...msg.opts, pn1: false, rr: false });
        return snapshot(true);
      }
      case 'ghost': {
        ghost = null;
        if (msg.on) {
          ghost = new PNSim({ ...sim.o, pn1: false, rr: false });
          ghost.setBodies(sim.bodies());
          ghost.t = sim.t;
        }
        return snapshot(true);
      }
      case 'run': {
        const t0 = Date.now();
        // trail points for the masses between frames, so an orbit faster than the frame rate still draws smoothly
        const samples = [];
        const minDt = (msg.until - sim.t) / 96;
        let lastT = sim.t;
        sim.onStep = () => {
          if (sim.t - lastT < minDt || samples.length >= 96) return;
          lastT = sim.t;
          const ids = [], xy = [];
          for (let i = 0; i < sim.n; i++) {
            if (sim.m[i] === 0) continue;
            ids.push(sim.ids[i]);
            xy.push(sim.y[3 * i], sim.y[3 * i + 1]);
          }
          samples.push({ ids, xy });
        };
        const reached = sim.advanceTo(msg.until, 2e5, msg.budget);
        sim.onStep = null;
        if (ghost) ghost.advanceTo(sim.t, 2e5, Math.max(2, msg.budget - (Date.now() - t0)));
        return { ...snapshot(reached), samples };
      }
      default:
        return { type: 'error', text: `unknown command ${msg.cmd}` };
    }
  };
}
