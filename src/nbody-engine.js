// The many-body sandbox's engine: a PNSim (1PN EIH + 2.5PN, core/nbody.ts) and, optionally, a
// Newtonian "ghost" of the same bodies to compare with. It answers messages, so the same code runs
// in a worker (nbody-worker.js) or, if workers are unavailable, on the page.
import { PNSim } from './core/index.js?v=202612230448';

export function createEngine() {
  let sim = new PNSim();
  let ghost = null;
  let sent = 0; // events already reported

  const pack = (s) => {
    const n = s.n;
    return { ids: s.ids.slice(), m: Array.from(s.m), kind: s.kind.slice(), names: s.names.slice(), x: s.y.slice(0, 3 * n) };
  };

  function snapshot(reached) {
    const events = sim.events.slice(sent);
    sent = sim.events.length;
    return {
      type: 'state',
      t: sim.t,
      reached,
      ...pack(sim),
      ghost: ghost ? pack(ghost) : null,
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
        for (const [a, b] of msg.track || []) sim.track(a, b);
        sent = 0;
        ghost = null;
        if (msg.ghost) {
          ghost = new PNSim({ ...msg.opts, pn1: false, rr: false });
          ghost.setBodies(msg.bodies.map((b) => ({ ...b, id: b.id })));
        }
        return snapshot(true);
      }
      case 'add': {
        const id = sim.add(msg.body);
        if (ghost) ghost.add({ ...msg.body, id });
        if (msg.trackWith) sim.track(id, msg.trackWith);
        return snapshot(true);
      }
      case 'remove': {
        sim.remove(msg.id);
        if (ghost) ghost.remove(msg.id);
        return snapshot(true);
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
