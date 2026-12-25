# General Relativity Simulator

Einstein's gravity to play with, in the browser, on a phone or a PC:
**https://rdonegan5.github.io/GeneralRelativitySim/**

The front page explains what is here and has a **Start** button: a two-minute guided tour of a black hole. Every page has a short tour the first time you open it (the **?** button shows it again).

| Page | What it is |
|---|---|
| **Play** (`play.html`) | Fly round a black hole and edit everything live, in the scene: mass, spin, charge, Λ, c and G, the camera, the sky, time; particles, light and observers dragged on a map; your own typed metric. Every light ray traced exactly. Guided scenarios, presets, undo, shareable links. |
| **Learn** (`learn.html`) | One simple (Schwarzschild) black hole and five effects: light bending, orbits that precess, three clocks, the rubber sheet, gravitational waves, with lessons and the equations. |
| **Many bodies** (`sandbox.html`) | Stars and black holes under post-Newtonian gravity (1PN + 2.5PN): precession and inspirals, up to thousands of masses. Drag bodies and their velocity arrows, edit any body's numbers, undo. |

The metric **workbench** (`workbench.html`, linked at the foot of the front page) is the full table view of any spacetime, for the maths; its formulas and typed metrics are also in Play (the Equations tab and Add a metric).

**Real and What-if.** Every page has the same switch. *Real* allows only what nature allows (the measured constants, black holes with a horizon, matter that passes the energy conditions). *What-if* lets you break those rules, and a badge says which one you broke. Every approximation is labelled on screen.

## Run it on this PC

Double-click **`Start GR Simulator.bat`** (needs [Node.js](https://nodejs.org)); it opens the simulator in its own window. Keep the black console window open while you use it; close it to stop. Or run `npm start`.

- It serves on http://localhost:5191. If another program has that port it tries 5192, 5193 … up to 5199 and says which one it took.
- Started a second time, it finds the copy that is already running (on any of those ports) and just opens it.
- `"Start GR Simulator.bat" --lan` also prints an address a phone on the same Wi-Fi can open.
- `PORT=6191 npm start` starts the search at another port.

Opening `index.html` straight from the folder doesn't work (browsers block modules on `file://`), so use the .bat or the online version.

## Learn (`learn.html`)

**Guided lessons** sit above the view: *Light bends*, *Orbits that swing round*, *Clocks run slow*, *The rubber sheet* and *Gravitational waves*, a few steps each. A step sets up the view and a panel, says what to look at, and carries a label: **Exact**, **Approximate** or **A picture**, with what that means for this step. A lesson step has its own link (`learn.html#ls=orbit.2`).

- **Light bending**: every pixel traces a real light path around the hole (WebGL2 fragment shader). Drag to look around, pinch or scroll to move closer, and change the mass with the slider.
- **Orbits and precession**: launch a test particle by dragging on the orbit view. It follows the exact geodesic, and the panel shows the measured periapsis advance next to the exact value and Einstein's 6πGM/(c²a(1−e²)).
- **Time dilation**: a far clock, a hovering clock (√(1 − rs/r)) and the particle's own clock, each drawn in the colour a far observer would see.
- **Rubber sheet**: Flamm's paraboloid, with the orbit laid on it.
- **Gravitational waves**: a binary spiralling in (quadrupole formula), the h₊ field it sends out, the chirp, and a ring of free particles.

The equations and live numbers are under **Numbers & equations**. Links shared before the front page existed (`…/#m=10&tab=orbit`) open here.

## Play (`play.html`)

A full-screen black hole with **mass, spin, charge and a cosmological constant**, every light ray traced through the exact Kerr–Newman–de Sitter metric (Carter's separable Hamiltonian, RK4 in the fragment shader; `core/kerr.ts` is its double-precision twin, tested against the closed forms for photon orbits, the ISCO, critical impact parameters and the shadow).

- **Home**: guided scenarios (the shadow; a spinning hole and its D-shaped shadow; a charged hole; clocks; a hole in an expanding universe; two holes; falling in; beyond the rules) next to the sandbox. Every step is labelled **Exact** or **Approximate**, with what that covers. Each scenario ends with "Continue in sandbox".
- **Edges that hide when idle**: the field equation with the constants (click for **Preview, then Apply**: the view shows the change before you commit to it) and Real/What-if at the top; the black hole's sliders on the left; readings on the right (horizons, photon orbit, ISCO, the camera's clock rate and frame dragging, curvature and the matter there from the workbench's core); the time bar at the bottom.
- **Camera: Hover or Fall in**: hover at a fixed distance, or let go and fall freely from rest far away (an exact geodesic with no angular momentum). The falling camera's view is aberrated by its speed: the shadow ahead looks smaller than a hovering observer sees it and the sky behind reddens. Seen from far away the fall never ends; the view stops just outside the horizon.
- **Stars are points**: each star's image stays a point and gets brighter by the lens's magnification (worked out from how the sky shifts between neighbouring pixels), and by g⁴ when its light is blueshifted (g = the frequency the camera sees ÷ the frequency far away). The sky's colour shifts with g.
- **Three clocks**: far away (t), the camera (a zero-angular-momentum observer, dτ/dt = α) and the gas at the ISCO; the speed slider is for whichever clock you pick. The disk turns at the gas's real angular speed, seen with the light-travel delay.
- **Free look**: right-drag or Shift-drag (or tick "Drag looks around") turns the camera's gaze without moving it; double-click looks back at the hole.
- **Zoom** snaps at powers of ten of the distance, with a scale bar at the hole's distance.
- **Real / What-if**: Real keeps a horizon, the measured constants and Λ = 0 or the observed value; What-if allows naked singularities, huge Λ and other constants, and the badge says which rule broke.

### The scene is the editor

- **Every value is a slider and a typed box** (Enter applies; `1e6`, `4.3×10⁶`, `2,000` all work): mass, spin, charge, ΛM², c and G (What-if), the second mass and separation, the camera's distance, latitude, longitude, field of view and gaze, star density and brightness, time speed. In Real mode a change that would leave real physics is refused, with the reason.
- **Camera: Hover, Orbit or Fall in.** Orbit rides a circular geodesic in the equatorial plane; the view is aberrated by its speed.
- **The map** (bottom right): the equatorial plane from above, with the horizons, ergosphere, photon orbits and ISCOs. Drag the camera, a particle, or the tip of its velocity arrow (70 px is the speed of light); wheel zooms.
- **Objects tab**: add test particles, light rays, hovering and orbiting observers (pick a tool, click the map), select one to type its start, speed and direction, launch it again, or put it on the circular orbit there. Each shows its clock rate, speed, E, L, proper time, laps, tidal stretch. Particles and light are exact geodesics of the current spacetime (`advanceGeodesic` in `core/kerr.ts`); change the hole and they carry on from where they are.
- **Start from** a preset (stellar, Sgr A*, M87*, near-extreme spin, charged, two holes, naked singularity, huge Λ, slow light, a wormhole, a regular black hole, a playground of particles and light). **Undo / Redo / Reset** (Ctrl+Z, Ctrl+Shift+Z); the whole scene, objects included, is in the URL, so a link reopens it.
- **Add a metric**: swap the black hole for a typed static, spherical spacetime ds² = −A(r)dt² + B(r)dr² + C(r)dΩ², or pick one: Schwarzschild, Reissner–Nordström, Schwarzschild–de Sitter, negative mass, the Ellis wormhole (two-sided: light through the throat shows another universe), Bardeen and Hayward regular black holes, Janis–Newman–Winicour. `src/sph-metric.js` parses A, B, C with the workbench's whitelisted parser, finds the horizons (A = 0), photon spheres (C/A extremal), circular orbits (Ω² = A′/C′) and the ISCO, runs particles and light, and compiles A, B, C to GLSL dual numbers (value and exact r-derivative) for the tracer (`src/play-sph-shader.js`, which traces each ray in its own plane). The Real/What-if check runs the energy conditions on the typed metric.
- **Equations tab**: the line element being traced (the Kerr–Newman–de Sitter member the sliders give, or your typed metric), the field equations, and live at the camera the Ricci scalar, Kretschmann, curvature radius, tidal stretch, the matter the metric implies (energy density, pressures, Hawking–Ellis type) and the four energy conditions; under it the exact SymPy formulas for that family (precomputed) or computed in the browser for a typed metric.

## Many bodies (`sandbox.html`)

Stars and black holes moving under each other's gravity with Einstein's first corrections: the 1PN Einstein–Infeld–Hoffmann equations (precession) and the 2.5PN radiation reaction (pairs spiralling in as they give off gravitational waves), integrated in a Web Worker with an adaptive Dormand–Prince step. Scenarios include Mercury, the S2 star round Sgr A*, a neutron-star binary and **300 stars round Sgr A\*** (the v1 cap is 300 bodies).

From 512 masses up the Newtonian pull comes from a **Barnes–Hut octree** (monopole + quadrupole, opening angle 0.5, in double precision): about 5× faster than the exact sum at 4000 masses, with a typical error of 5 × 10⁻⁴ of each body's pull. The relativistic terms are then added for near pairs only, those pulling at least 10⁻³ of a body's total. The page says when the tree is on ("Approximate: 1PN + 2.5PN, tree"). Below 512 masses, or with any negative mass, every pair is summed exactly.

## Metric workbench (`workbench.html`)

Pick a spacetime from the catalogue (Minkowski, Schwarzschild, negative-mass Schwarzschild, Kerr, Reissner–Nordström, de Sitter, Schwarzschild–de Sitter, FLRW with any k and Λ, flat ΛCDM, Morris–Thorne wormhole, Alcubierre warp bubble, Tangherlini in D dimensions) or type your own (a matrix g_μν or a line element ds², parsed by a whitelisted expression parser, never `eval`). At a probe point it shows:

- the invariants first (Ricci scalar, Kretschmann), then heat grids of g, Γ, Ricci, Einstein and the implied stress–energy T_μν = (c⁴/8πG)(G_μν + Λg_μν), in coordinates or in the static (or Eulerian) observer's orthonormal frame, with a hover explanation for every cell;
- the Hawking–Ellis type of T, its rest-frame energy density and principal pressures, and the NEC/WEC/SEC/DEC verdicts with margins, plus a one-line plain-language reading;
- **Real / What-if**: Real is checked (real constants; the matter passes the energy conditions at every sampled point); What-if lists every broken rule;
- constants c, G, Λ with **Preview, then Apply**; SI, geometric (G = c = 1) or human units;
- "Checked against the books": each preset's closed forms (e.g. Kretschmann 48M²/r⁶, ρ = Q²/8πr⁴, the Friedmann equations, ρ = b′/8πr² for the wormhole) next to the computed numbers;
- exact formulas: precomputed with SymPy for the presets, or computed in your browser (SymPy in Pyodide, 20 s limit) for typed metrics. Kerr and Kerr–Newman–de Sitter are done by `tools/gen_kerr_u.py`, which writes everything with u = cos θ (and sin θ = s, s² = 1 − u²) so every term is a ratio of polynomials that SymPy can cancel and factor quickly; the results are checked against the 30-digit values before they are written.

Numbers come from forward-mode automatic differentiation (Taylor jets) in double precision, so they are exact to rounding for any metric. The maths core is TypeScript in `core/`, built to `src/core/` by `npm run build` (Node's own type stripper, no dependencies).

`bench.html` measures the performance numbers the plan had estimated (SymPy in the browser, generic-metric light tracing, 1PN many-body gravity) on your device.

## What is exact and what is not

| Part | Exact | Approximate |
|---|---|---|
| Light (Play) | Kerr–Newman–de Sitter null geodesics (RK4, float32 on the GPU), the hovering (ZAMO) or falling (E = 1, L = 0 geodesic) camera and its aberration, the disk's redshift for circular orbits, the light-travel delay of the disk pattern, stars as points brightened by the magnification and by g⁴ for their blueshift | rays leaving past max(1.5 × camera distance, 60 M) go to the sky by their direction then (the bend still to come is ≲ 4M/r); rays passing within 10⁻³ rad of the spin axis are traced over the pole; rays reaching the ring singularity of a naked hole are drawn black; disk brightness pattern; magnification from neighbouring pixels (capped at 300); star colours are blackbodies; the falling camera stops just outside the horizon (Boyer–Lindquist coordinates end there) |
| Light | Schwarzschild null geodesics (leapfrog, step ∝ r), the hovering camera's aberration and blueshift, the disk's redshift for circular orbits, stars as points that brighten | first-order bend outside 60 rs; disk brightness pattern; magnification from neighbouring pixels |
| Orbits | timelike geodesics (RK4, adaptive step) | test particle (no mass, no radiation), equatorial plane |
| Typed metrics (Play) | null and timelike geodesics of the typed static spherical metric (RK4; exact derivatives by dual numbers), horizons, photon spheres, ISCO, curvature and matter by automatic differentiation | the disk uses the same illustrative brightness pattern; the far side of a wormhole is drawn with a tinted copy of the sky |
| Many bodies | | 1PN + 2.5PN post-Newtonian; from 512 masses a Barnes–Hut tree for the Newtonian pull and PN terms for near pairs only |
| Clocks | √(1 − rs/r), (1 − rs/r)/E | the particle clock's Doppler colour is left out |
| Sheet | Flamm's paraboloid | (the picture itself: height is not physical, time is left out) |
| Waves | | Newtonian circular orbits + Peters' quadrupole inspiral, stops at the ISCO, no merger/ringdown |

## Tests

`npm test` also runs the workbench checks: automatic differentiation against SymPy's symbolic derivatives evaluated to 30 digits (`test/fixtures/sympy-values.json`) and against finite differences; the contracted Bianchi identity ∇_μG^μ_ν = 0 for every preset; every closed form from the literature; the energy-condition and Hawking–Ellis logic; the parser's whitelist; and the unit conversions. After changing a preset, run `npm run formulas` (needs Python with SymPy) to refresh the fixtures and formulas.

`npm test` runs the physics checks in node: precession against 6πGM/(c²a(1−e²)) and against the exact elliptic integral, time dilation, the light tracer (the same algorithm as the shader) against 4GM/(c²b) and the exact deflection integral, the shadow size, the embedding, and the inspiral time.

Before each commit that changes an `.html` page, a stylesheet or `src/*.js`, run `npm run stamp` (cache-busting `?v=` stamps; a test checks them).

`node scripts/shoot.mjs <folder>` takes phone and PC screenshots of each panel through headless Edge (with `npm run serve` running).

## Credits

The shader started from the ray-traced black hole in ColonAI (its blackbody colour ramp and leapfrog photon step); the artistic lensing fade and painted photon ring were removed so the bending is the real one.

## License

GPL-3.0.
