// General Relativity Simulator: wiring. The physics is in physics.js (tested), the black hole
// view in lens.js + shader.js, and one module per side panel.
import { createLens, QUALITY } from './lens.js?v=202612231230';
import { createOrbit } from './orbit.js?v=202612231230';
import { createClocks } from './clock.js?v=202612231230';
import { createSheet } from './sheet.js?v=202612231230';
import { createWaves } from './waves.js?v=202612231230';
import { fmt } from './ui.js?v=202612231230';
import { firstRun, startTour } from './tour.js?v=202612231230';
import { M_SUN_S, M_SUN_KM, staticClockRate, shadowAngle } from './physics.js?v=202612231230';

const $ = (id) => document.getElementById(id);
const DEG = 180 / Math.PI;

// ---------------------------------------------------------------- state
const view = {
  massSun: 10,
  camKm: 450, // camera distance from the centre, km
  yaw: 0.35,
  pitch: 0.1,
  fovDeg: 60,
  quality: 'med',
  disk: true,
  grid: false,
  shift: true, // starlight blueshift at the hovering camera
};
const rsKm = () => 2 * M_SUN_KM * view.massSun;
const rCam = () => view.camKm / rsKm();
let tab = 'orbit';

// Mass slider: 1 to 100 suns, logarithmic.
const massFromSlider = (v) => Math.pow(10, (2 * v) / 1000);
const sliderFromMass = (m) => (1000 * Math.log10(m)) / 2;

// ---------------------------------------------------------------- URL (shareable state)
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const num = (k, lo, hi) => { const v = parseFloat(p.get(k)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null; };
  view.massSun = num('m', 1, 100) ?? view.massSun;
  view.camKm = num('d', 5, 1e5) ?? view.camKm;
  view.yaw = num('yaw', -100, 100) ?? view.yaw;
  view.pitch = num('pitch', -1.45, 1.45) ?? view.pitch;
  if (p.has('disk')) view.disk = p.get('disk') !== '0';
  if (p.has('grid')) view.grid = p.get('grid') === '1';
  if (p.has('sh')) view.shift = p.get('sh') !== '0';
  if (QUALITY[p.get('q')]) view.quality = p.get('q');
  if (['orbit', 'clock', 'sheet', 'waves'].includes(p.get('tab'))) tab = p.get('tab');
  const ls = (p.get('ls') || '').split('.');
  lessonFromHash = ls[0] ? { id: ls[0], step: Math.max(0, parseInt(ls[1], 10) || 0) } : null;
}
let lessonFromHash = null;
let hashTimer = 0;
function writeHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const p = new URLSearchParams({
      m: view.massSun.toFixed(2), d: view.camKm.toFixed(0), yaw: view.yaw.toFixed(3), pitch: view.pitch.toFixed(3),
      disk: view.disk ? '1' : '0', grid: view.grid ? '1' : '0', sh: view.shift ? '1' : '0', q: view.quality, tab,
    });
    if (lesson) p.set('ls', `${lesson.id}.${lessonStep}`);
    history.replaceState(null, '', `#${p}`);
  }, 300);
}
readHash();

// ---------------------------------------------------------------- black hole view
const canvas = $('sky');
let lens = null;
try {
  lens = createLens(canvas);
} catch (e) {
  console.error(e);
}
if (!lens) $('nogl').hidden = false;

let dirty = true;
const redraw = () => { dirty = true; };

function clampCamera() {
  const minKm = rsKm() * 1.05;
  if (view.camKm < minKm) view.camKm = minKm;
  view.camKm = Math.min(view.camKm, rsKm() * 2000);
}

// drag to look around, pinch / wheel to zoom
const pointers = new Map();
let pinch0 = null;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch0 = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), km: view.camKm };
  }
  $('hint').style.opacity = 0;
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const prev = pointers.get(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2 && pinch0) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    view.camKm = pinch0.km * (pinch0.d / Math.max(d, 1));
  } else if (pointers.size === 1) {
    const k = 3 / Math.max(canvas.clientHeight, 1);
    view.yaw -= (e.clientX - prev[0]) * k;
    view.pitch = Math.max(-1.45, Math.min(1.45, view.pitch + (e.clientY - prev[1]) * k));
  }
  clampCamera();
  redraw();
  writeHash();
});
const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch0 = null; };
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  view.camKm *= Math.exp(e.deltaY * 0.0012);
  clampCamera();
  redraw();
  writeHash();
}, { passive: false });

// controls
const massIn = $('mass');
massIn.value = sliderFromMass(view.massSun);
massIn.addEventListener('input', () => {
  view.massSun = massFromSlider(+massIn.value);
  clampCamera();
  redraw();
  writeHash();
});
$('disk').checked = view.disk;
$('grid').checked = view.grid;
$('shift').checked = view.shift;
$('quality').value = view.quality;
$('disk').addEventListener('change', (e) => { view.disk = e.target.checked; redraw(); writeHash(); });
$('grid').addEventListener('change', (e) => { view.grid = e.target.checked; redraw(); writeHash(); });
$('shift').addEventListener('change', (e) => { view.shift = e.target.checked; redraw(); writeHash(); });
$('quality').addEventListener('change', (e) => { view.quality = e.target.value; redraw(); writeHash(); });
new ResizeObserver(redraw).observe(canvas);

function hudText() {
  const r = rCam();
  const rate = staticClockRate(r, 1);
  return `M = ${fmt(view.massSun)} M☉   rs = ${fmt(rsKm())} km\n` +
    `camera hovering at r = ${fmt(r)} rs (${fmt(view.camKm)} km)\n` +
    `its clock runs at ${fmt(rate, 4)}× · shadow ${fmt(2 * shadowAngle(r) * DEG)}° across`;
}

// ---------------------------------------------------------------- panels
const orbit = createOrbit($('orbitCanvas'));
const clocks = createClocks($('clockCanvas'));
const sheet = createSheet($('sheetCanvas'));
const waves = createWaves($('wavesCanvas'));

orbit.preset('rosette');
orbit.S.onLaunch = () => { clocks.reset(); $('preset').value = ''; };
$('preset').addEventListener('change', (e) => { if (e.target.value) { orbit.preset(e.target.value); clocks.reset(); } });
$('relaunch').addEventListener('click', () => { orbit.preset($('preset').value || 'rosette'); if (!$('preset').value) $('preset').value = 'rosette'; clocks.reset(); });

const clockRIn = $('clockR');
const clockRFromSlider = (v) => 1 + Math.pow(10, -2 + (4 * v) / 1000);
clockRIn.value = 500;
$('clockFollow').addEventListener('change', (e) => { clockRIn.disabled = e.target.checked; });

const qIn = $('q');
qIn.addEventListener('input', () => {
  const q = +qIn.value / 100;
  $('qOut').textContent = `1 : ${fmt(q, 2)}`;
  waves.restart(q);
});
$('wavesRestart').addEventListener('click', () => waves.restart(+qIn.value / 100));

function setTab(name) {
  tab = name;
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  writeHash();
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
setTab(tab);

// ---------------------------------------------------------------- loop
const orbitSpeed = () => Math.pow(10, 1 + (3 * +$('orbitSpeed').value) / 100); // rs/c per second
const wavesSpeed = () => Math.pow(10, 1.5 + (2.5 * +$('wavesSpeed').value) / 100); // M per second
let last = performance.now();
let textTimer = 0;

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const visible = document.visibilityState === 'visible';

  // the particle always runs (the clocks and the sheet use it too)
  const p = orbit.S.particle;
  const proper = $('properTime').checked;
  const before = p ? { t: p.t, tau: p.tau } : null;
  orbit.update(orbitSpeed() * dt, proper);
  const dtFar = p && !p.fell ? p.t - before.t : orbitSpeed() * dt;
  const dTau = p ? p.tau - before.tau : null;
  const follow = $('clockFollow').checked;
  const rHover = follow && p ? Math.max(p.r, 1.0001) : clockRFromSlider(+clockRIn.value);
  clocks.update(dtFar, rHover, dTau, p && !p.fell ? p.clockRate() : p ? 0 : null);
  clocks.S.rev = orbitSpeed();
  if (tab === 'waves') waves.update(wavesSpeed() * dt);

  if (visible) {
    if (lens && dirty) {
      lens.draw({ ...view, rCam: rCam() });
      dirty = false;
      $('hud').textContent = hudText();
      $('massOut').textContent = `${fmt(view.massSun)} M☉`;
    }
    if (tab === 'orbit') orbit.draw();
    if (tab === 'clock') clocks.draw();
    if (tab === 'sheet') sheet.draw({ particle: orbit.S.particle, trail: orbit.S.trail, rCam: rCam() });
    if (tab === 'waves') waves.draw(view.massSun);
    textTimer -= dt;
    if (textTimer <= 0) {
      textTimer = 0.2;
      updateText(rHover);
    }
  }
  requestAnimationFrame(frame);
}

function updateText(rHover) {
  const msPerRs = 2 * view.massSun * M_SUN_S * 1000; // ms per rs/c
  if (tab === 'orbit') $('orbitOut').textContent = orbit.readout(view.massSun, msPerRs);
  if (tab === 'clock') {
    $('clockOut').textContent = clocks.readout();
    $('clockROut').textContent = `${fmt(rHover)} rs`;
  }
  if (tab === 'sheet') $('sheetOut').textContent = sheet.readout(orbit.S.particle);
  if (tab === 'waves') $('wavesOut').textContent = waves.readout(view.massSun);
  if ($('numbers').open) {
    const r = rCam();
    const q = QUALITY[view.quality];
    $('live').textContent = [
      `Black hole   M = ${fmt(view.massSun)} M☉   rs = ${fmt(rsKm())} km   photon sphere ${fmt(1.5 * rsKm())} km   ISCO ${fmt(3 * rsKm())} km`,
      `Camera       r = ${fmt(r)} rs   clock rate √(1 − rs/r) = ${fmt(staticClockRate(r, 1), 5)}   shadow radius ${fmt(shadowAngle(r) * DEG)}° (far away: ${fmt((2.598 / r) * DEG)}°)`,
      `Ray tracer   step = ${q.eta} · r, up to ${q.maxSteps} steps, traced sphere 60 rs, ${canvas.width}×${canvas.height} px`,
      `Time unit    rs/c = ${fmt(msPerRs * 1000)} µs for this mass`,
      '',
      orbit.readout(view.massSun, msPerRs),
      '',
      waves.readout(view.massSun),
    ].join('\n');
  }
}

requestAnimationFrame(frame);

// ---------------------------------------------------------------- guided lessons
// Each step sets up the view and a panel, says what to look at, and how far to trust it.
const km = (x) => `${fmt(x)} km`;
const ACC = {
  light: ['exact', 'Light paths, the shadow, the hovering camera\'s view and the colour shifts are exact for this black hole (Schwarzschild). Far out (beyond 60 rs) the last bit of bending uses the first-order formula.'],
  orbit: ['exact', 'The orbit is an exact path (geodesic) of this spacetime, integrated with an adaptive RK4. The particle is a test mass: it has no gravity of its own and gives off no waves.'],
  clock: ['exact', 'The clock rates are exact for this black hole: √(1 − rs/r) for a hovering clock, (1 − rs/r)/E for the particle.'],
  sheet: ['picture', 'The shape is exact (distances along it are the real distances in the hole\'s equatorial plane), but the height means nothing physical, and the picture leaves out time, which is where most of gravity is.'],
  waves: ['approx', 'Newtonian circular orbits shrinking by the quadrupole formula (Peters 1964): good while the holes are far apart, wrong near the end. The merger and ringdown are not modelled, and the ripples are drawn about 10²⁰ times bigger than they are.'],
};
const LESSONS = [
  {
    id: 'light', title: 'Light bends', acc: ACC.light,
    steps: [
      { set: { massSun: 10, r: 15, yaw: 0.35, pitch: 0.1, disk: false, grid: true, shift: true },
        text: () => 'The sky here is a coloured grid, so you can see what the hole does to light. Rays passing near it are bent, and the grid lines are dragged round it into rings. Light from straight behind the hole comes round on every side at once: that bright ring is the Einstein ring. Drag the view to see it change.' },
      { set: {},
        text: () => `The black disc is the shadow: rays aimed inside it fall in. The horizon is only 1 rs across in radius (${km(rsKm())}), but light that passes closer than 2.6 rs spirals in, so the shadow looks much bigger: ${fmt(2 * shadowAngle(rCam()) * DEG)}° across from here.` },
      { set: { r: 5 },
        text: () => `Closer, at 5 rs (${km(5 * rsKm())}). The shadow is now ${fmt(2 * shadowAngle(5) * DEG)}° across. To hover here the camera has to fire its rockets, and its clock runs at ${fmt(staticClockRate(5, 1), 3)} of a far one, so the starlight it catches is ${fmt(1 / staticClockRate(5, 1), 3)} times bluer and ${fmt(staticClockRate(5, 1) ** -4, 3)} times brighter (untick "Starlight blueshift" to compare).` },
      { set: { r: 15, grid: false, disk: true, pitch: 0.12 },
        acc: ['exact', 'The light paths and the colour shifts (Doppler and gravity) of the gas are exact; how bright the gas is from place to place is a sketch.'],
        text: () => 'Now a disk of hot gas, orbiting the hole. The light from the disk behind the hole is bent over the top and under the bottom, so you see the far side of the disk wrapped round the shadow. One side is brighter and bluer: the gas there is coming towards you (Doppler beaming).' },
      { set: { r: 40, disk: false, grid: false, pitch: 0.02, yaw: 0.35 },
        text: () => 'Stars are drawn as points. Near the shadow the lens moves them and makes them brighter, and each star shows up twice: once on each side of the hole. Real lenses do this to quasars behind galaxies. For spin, charge and flying round, go to Play.' },
    ],
  },
  {
    id: 'orbit', title: 'Orbits that swing round', acc: ACC.orbit,
    steps: [
      { set: { tab: 'orbit', preset: 'weak' },
        text: () => `Far out (p = 50 rs) the orbit is nearly Newton's ellipse, but each lap it turns a little further round: about ${fmt(3 * 180 / 50, 2)}° a lap (Δφ ≈ 3π rs/p). Mercury does the same round the Sun, 43″ a century.` },
      { set: { preset: 'rosette' },
        text: () => 'Closer (p = 12 rs) the swing is big: more than 45° a lap, so the orbit draws a rosette. In Newton\'s gravity it would close on itself every lap.' },
      { set: { preset: 'whirl' },
        text: () => 'Closer still (p = 3.8 rs): the particle whirls round the hole several times before it zooms out again. Newton has nothing like this "zoom-whirl" orbit.' },
      { set: { preset: 'isco' },
        text: () => `At 3 rs (${km(3 * rsKm())}) is the innermost stable circular orbit. Closer than this, the smallest nudge sends the particle spiralling in. This is where disks of gas end.` },
      { set: { preset: 'plunge' },
        text: () => 'Dropped with too little sideways speed, the particle falls in. Seen on the far clock it slows as it nears the horizon and never quite gets there; tick "Run on the particle\'s clock" and it falls straight through. Press and drag on the orbit view to throw your own.' },
    ],
  },
  {
    id: 'clock', title: 'Clocks run slow', acc: ACC.clock,
    steps: [
      { set: { tab: 'clock', preset: 'rosette', follow: true },
        text: () => 'Three clocks: one far away, one hovering at the particle\'s distance from the hole, and one riding the particle. The hovering clock runs slow just from being deep in the hole\'s gravity; the particle\'s clock is slower still because it is also moving.' },
      { set: { follow: false, clockR: 425 },
        text: () => `Now the hovering clock is fixed at 1.5 rs (${km(1.5 * rsKm())}). It ticks at ${fmt(staticClockRate(1.5, 1), 3)} of the far clock: a second for it is ${fmt(1 / staticClockRate(1.5, 1), 3)} far seconds. Drag "Hovering at" towards the horizon and it all but stops.` },
      { set: { follow: false, clockR: 1000 },
        text: () => 'At 100 rs it runs at 0.995. The Earth is much weaker: a GPS satellite\'s clock gains 45 µs a day on one on the ground from this effect, and loses 7 µs from its speed. Without the correction GPS would drift by about 10 km a day.' },
    ],
  },
  {
    id: 'sheet', title: 'The rubber sheet', acc: ACC.sheet,
    steps: [
      { set: { tab: 'sheet', preset: 'rosette' },
        text: () => 'The famous picture: a funnel (Flamm\'s paraboloid). Measured along the surface, distances are the real distances between points round the hole, which are longer than flat space would say. The particle\'s orbit is drawn on it.' },
      { set: {},
        text: () => 'What it gets wrong: the height means nothing, nothing "rolls down" it, and it leaves out time. Slow clocks (the Clocks lesson) do most of the pulling for slow things like planets; the curved space here matters mainly for light and fast things.' },
    ],
  },
  {
    id: 'waves', title: 'Gravitational waves', acc: ACC.waves,
    steps: [
      { set: { tab: 'waves', q: 100 },
        text: () => 'Two equal black holes orbiting each other. As they go round they shake space, sending out ripples (gravitational waves) at twice the orbit\'s frequency. The waves carry energy away, so the holes spiral in.' },
      { set: {},
        text: () => 'Watch the readout: as they get closer they go round faster and lose energy faster, so the waves rise in pitch and strength, a "chirp". LIGO heard the first one in 2015, from two holes of about 30 suns each, 1.3 billion light years away.' },
      { set: { q: 30 },
        text: () => 'Unequal masses (1 : 0.3): weaker waves for the same separation, and a slower chirp. The pattern stops at the innermost orbit: the merger and ringdown after it need numerical relativity, which is not done here.' },
    ],
  },
];
let lesson = null;
let lessonStep = 0;

function applyLesson(set) {
  if ('massSun' in set) { view.massSun = set.massSun; massIn.value = sliderFromMass(view.massSun); }
  if ('r' in set) view.camKm = set.r * rsKm();
  for (const k of ['yaw', 'pitch', 'disk', 'grid', 'shift']) if (k in set) view[k] = set[k];
  $('disk').checked = view.disk; $('grid').checked = view.grid; $('shift').checked = view.shift;
  clampCamera();
  redraw();
  if (set.tab) setTab(set.tab);
  if (set.preset) { $('preset').value = set.preset; orbit.preset(set.preset); clocks.reset(); }
  if ('follow' in set) { $('clockFollow').checked = set.follow; clockRIn.disabled = set.follow; }
  if ('clockR' in set) clockRIn.value = set.clockR;
  if ('q' in set) { qIn.value = set.q; qIn.dispatchEvent(new Event('input')); }
}
function showLesson() {
  $('lsPick').hidden = !!lesson;
  $('lsBody').hidden = !lesson;
  if (!lesson) return;
  const st = lesson.steps[lessonStep];
  $('lsTitle').textContent = lesson.title;
  $('lsStep').textContent = `${lessonStep + 1} / ${lesson.steps.length}`;
  $('lsText').textContent = st.text();
  const acc = st.acc || lesson.acc;
  $('lsAcc').innerHTML = `<span class="tag ${acc[0]}">${{ exact: 'Exact', approx: 'Approximate', picture: 'A picture' }[acc[0]]}</span>`;
  $('lsAcc').append(acc[1]);
  $('lsPrev').disabled = lessonStep === 0;
  const last = lessonStep === lesson.steps.length - 1;
  $('lsNext').hidden = last;
  $('lsDone').hidden = !last;
}
function goLesson(id, step = 0) {
  lesson = LESSONS.find((l) => l.id === id) || null;
  if (!lesson) { showLesson(); writeHash(); return; }
  lessonStep = Math.min(step, lesson.steps.length - 1);
  // replay the steps up to this one, so a shared link lands on the same view
  for (let i = 0; i <= lessonStep; i++) applyLesson(lesson.steps[i].set);
  showLesson();
  writeHash();
  // on a phone the panel is under the view: bring it up, below the lesson card
  if (lesson.id !== 'light' && matchMedia('(max-width: 979px)').matches) {
    const side = document.querySelector('.side');
    side.style.scrollMarginTop = `${$('lesson').offsetHeight + 8}px`;
    side.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
for (const l of LESSONS) {
  const b = document.createElement('button');
  b.className = 'btn';
  b.textContent = l.title;
  b.title = { exact: 'Exact', approx: 'Approximate', picture: 'A picture' }[l.acc[0]];
  b.addEventListener('click', () => goLesson(l.id));
  $('lsPick').append(b);
}
$('lsNext').addEventListener('click', () => goLesson(lesson.id, lessonStep + 1));
$('lsPrev').addEventListener('click', () => {
  lessonStep = Math.max(0, lessonStep - 1);
  applyLesson(lesson.steps[lessonStep].set);
  showLesson();
  writeHash();
});
const closeLesson = () => { lesson = null; showLesson(); writeHash(); };
$('lsClose').addEventListener('click', closeLesson);
$('lsDone').addEventListener('click', closeLesson);
if (lessonFromHash) goLesson(lessonFromHash.id, lessonFromHash.step);

// ---------------------------------------------------------------- first-run tour
const LEARN_TOUR = [
  { at: ['#stage'], title: 'One black hole', text: 'The simplest kind: no spin, no charge (Schwarzschild). Every pixel is a ray of light traced backwards along its real path. Drag to look around; pinch or scroll to move closer.' },
  { at: ['#lesson'], title: 'Guided lessons', text: 'Five short lessons, a few steps each: they set up the view and a panel and say what to look at. Every step says whether what you see is exact, approximate, or only a picture.' },
  { at: ['.mass'], title: 'Its mass', text: 'From 1 to 100 suns. Everything scales with the mass: a heavier hole is bigger, and its clocks and orbits are slower.' },
  { at: ['.tabs'], title: 'Four effects', text: 'Orbits that swing round (precession), three clocks running at different rates, the "rubber sheet" picture of curved space, and gravitational waves from a pair spiralling in.' },
  { at: ['#orbitCanvas'], title: 'Launch an orbit', before: () => document.querySelector('[data-tab="orbit"]').click(), text: 'Press and drag here to throw a particle. Near the hole its orbit swings round every lap; Newton\'s gravity would close it into an ellipse.' },
  { at: ['.honest'], title: 'Exact or approximate', text: 'Under every panel: what is exact, and what is simplified and how. Nothing approximate is passed off as exact.' },
  { at: ['#numbers'], title: 'Numbers & equations', text: 'Open this for the formulas behind each panel, live numbers for this black hole, and a list of what is left out. For spin, charge and more, go to Play.' },
];
$('tourBtn').addEventListener('click', () => startTour(LEARN_TOUR, { key: 'learn' }));
firstRun('learn', LEARN_TOUR, { delay: 900 });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
