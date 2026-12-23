// The front door (index.html): nothing to compute, just a check that the black hole can draw here,
// and the service worker that lets the site open offline.
const gl = document.createElement('canvas').getContext('webgl2');
if (!gl) {
  document.getElementById('gpuNote').textContent =
    'This browser has no WebGL2, so the black hole views (Play, Learn) can\'t draw here. The workbench and Many bodies still work.';
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
