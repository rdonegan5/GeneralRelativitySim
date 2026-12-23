// Runs the many-body engine off the page's thread (N = 1000 costs ~29 ms per 1PN evaluation).
import { createEngine } from './nbody-engine.js?v=202612232301';

const handle = createEngine();
self.onmessage = (e) => {
  let reply;
  try {
    reply = handle(e.data);
  } catch (err) {
    reply = { type: 'error', text: String((err && err.message) || err) };
  }
  reply.seq = e.data.seq;
  self.postMessage(reply);
};
