# General Relativity Simulator

A Schwarzschild black hole you can play with, in the browser, on a phone or a PC:
**https://rdonegan5.github.io/GeneralRelativitySim/**

- **Light bending**: every pixel traces a real light path around the hole (WebGL2 fragment shader). Drag to look around, pinch or scroll to move closer, and change the mass with the slider.
- **Orbits and precession**: launch a test particle by dragging on the orbit view. It follows the exact geodesic, and the panel shows the measured periapsis advance next to the exact value and Einstein's 6πGM/(c²a(1−e²)).
- **Time dilation**: a far clock, a hovering clock (√(1 − rs/r)) and the particle's own clock, each drawn in the colour a far observer would see.
- **Rubber sheet**: Flamm's paraboloid, with the orbit laid on it.
- **Gravitational waves**: a binary spiralling in (quadrupole formula), the h₊ field it sends out, the chirp, and a ring of free particles.

Every approximation is labelled on screen, and the equations and live numbers are under **Numbers & equations**.

## What is exact and what is not

| Part | Exact | Approximate |
|---|---|---|
| Light | Schwarzschild null geodesics (leapfrog, step ∝ r), the hovering camera's aberration, the disk's redshift for circular orbits | first-order bend outside 60 rs; disk brightness pattern; stars drawn as small discs |
| Orbits | timelike geodesics (RK4, adaptive step) | test particle (no mass, no radiation), equatorial plane |
| Clocks | √(1 − rs/r), (1 − rs/r)/E | the particle clock's Doppler colour is left out |
| Sheet | Flamm's paraboloid | (the picture itself: height is not physical, time is left out) |
| Waves | | Newtonian circular orbits + Peters' quadrupole inspiral, stops at the ISCO, no merger/ringdown |

## Run it on this PC

Double-click `Start GR Simulator.bat` (needs Node.js), or `npm start`. It serves on http://localhost:5191.

## Tests

`npm test` runs the physics checks in node: precession against 6πGM/(c²a(1−e²)) and against the exact elliptic integral, time dilation, the light tracer (the same algorithm as the shader) against 4GM/(c²b) and the exact deflection integral, the shadow size, the embedding, and the inspiral time.

Before each commit that changes `index.html`, `style.css` or `src/*.js`, run `npm run stamp` (cache-busting `?v=` stamps; a test checks them).

`node scripts/shoot.mjs <folder>` takes phone and PC screenshots of each panel through headless Edge (with `npm run serve` running).

## Credits

The shader started from the ray-traced black hole in ColonAI (its blackbody colour ramp and leapfrog photon step); the artistic lensing fade and painted photon ring were removed so the bending is the real one.

## License

GPL-3.0.
