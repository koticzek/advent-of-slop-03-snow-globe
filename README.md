# Snow globe: cloud physics in a glass sphere

**Live:** https://koticzek.github.io/advent-of-slop-03-snow-globe/

An interactive snow globe built for day 3 of [Advent of AI Slop](https://advent-of-slop.quesma.com) ("Snow globe").
Inside the glass is a real landscape from northern Poland: a 2.4 km square of terrain with its aerial photo
draped over it. The snow follows measured cloud microphysics rather than random sprites.

## What is physical

**Size distribution.** Particle diameters D are drawn from a lognormal distribution, one of the forms used for
precipitation size spectra (exponential and gamma distributions are more common). The median D₀ and the spread σ of ln D are set with sliders, and a live histogram shows the particles
currently in the globe.

**Fall speed.** Every particle falls at the terminal velocity for its size and type:

- snow, v = a·Dᵇ with D (maximum dimension) in mm and v in m/s, from Table 1 of Locatelli and Hobbs (1974). These
  relations were measured for aggregates and are applied here to the closest habit: aggregates of unrimed dendrites
  a = 0.8, b = 0.16 (for dendrites); aggregates of unrimed side planes a = 0.82, b = 0.12 (for plates); aggregates
  of unrimed assemblages of plates, side planes, bullets and columns a = 0.69, b = 0.41 (for columns and needles);
- rain, v = 9.65 − 10.3·exp(−0.6·D), the fit of Atlas, Srivastava and Sekhon (1973).

**Crystal habit from temperature.** The temperature slider picks the shape from the Nakaya diagram
(Magono and Lee 1966): thin plates from 0 to −4 °C, needles to −6 °C, hollow columns to −10 °C, sectored plates to
−12 °C, stellar dendrites from −12 to −16 °C, plates again to −22 °C and columns below. Above +1 °C the snow melts into
rain.

**Drop shape.** Large raindrops are flattened, with axis ratio 1.03 − 0.062·D (Pruppacher and Beard 1970).

**How crystals fall.** Orientation depends on the Reynolds number Re = v·D/ν: at low Re a crystal falls
broadside-down, at higher Re it starts to swing and glide, and at still higher Re it tumbles. The thresholds used here
(10 and 100) are a simplification chosen for the display, not values from a single study.

**Response to shaking.** After a shake, particles relax back to terminal fall with a response time that grows with
the fall speed, as τ = v_t/g. The stirred fluid is an ABC (Arnold–Beltrami–Childress) flow: divergence-free and
chaotic, decaying with time.

**Snow cover.** Landed flakes build up a cover in two layers. Fresh snow settles within about half a minute into packed
snow and loses about 40% of its volume (display values; real snow settles over hours to days). Loose snow slides
wherever it is steeper than an angle of repose of 35°, a typical value for dry snow. A shake
throws fresh snow back into the fluid; packed snow stays. Rain melts the cover.

**Gravity.** Dragging turns the globe while gravity keeps pointing down the screen. Flakes fall towards the new
"down", rest on the glass and slide along it, and fresh snow slides off a landscape tilted past the angle of repose.

## What is scaled

- A 3 mm flake is drawn at about 1/60 of the globe's diameter, so the flakes have their real size for a globe of about
  18 cm. The landscape is a model at roughly 1:16 000 with relief exaggerated four times, as in a real snow globe.
- Time runs about 90 times slower than in air, the job glycerine does in a real globe. All fall speeds keep their real
  ratios.
- The response time τ is slowed in the same spirit so the swirl stays visible.

## Controls

- Temperature, median diameter D₀, spread σ and snowfall intensity (flakes in the air): sliders in the panel. New
  flakes enter at the top at a steady rate, whatever is happening in the globe.
- Shake: button, space bar or double-click.
- Turn the globe: drag. Look at it from another side: the ◀ ▶ arrows or the left and right arrow keys (45° about the
  vertical, gravity unchanged). Zoom: scroll. "Stand it upright" returns it to vertical.
- "Clear the snow" empties the cover. "Keep it snowing" switches between continuous snowfall and a classic globe that
  only snows when shaken.

## Data sources

- Aerial photo: orthophotomap of [GUGiK](https://www.geoportal.gov.pl/) (Polish Head Office of Geodesy and
  Cartography), WMS service `PZGIK/ORTO/WMS/StandardResolution`, open data.
- Elevation: [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) (terrarium encoding).

Both rasters were downloaded once and are stored in `public/terrain/`; the page makes no requests to these services.

## References

- Atlas, D., Srivastava, R. C. and Sekhon, R. S. (1973). Doppler radar characteristics of precipitation at vertical
  incidence. *Reviews of Geophysics*, 11(1), 1–35.
- Libbrecht, K. G. (2005). The physics of snow crystals. *Reports on Progress in Physics*, 68(4), 855–895.
- Locatelli, J. D. and Hobbs, P. V. (1974). Fall speeds and masses of solid precipitation particles. *Journal of
  Geophysical Research*, 79(15), 2185–2197.
- Magono, C. and Lee, C. W. (1966). Meteorological classification of natural snow crystals. *Journal of the Faculty
  of Science, Hokkaido University*, Ser. 7, 2(4), 321–335.
- Pruppacher, H. R. and Beard, K. V. (1970). A wind tunnel investigation of the internal circulation and shape of
  water drops falling at terminal velocity in air. *Quarterly Journal of the Royal Meteorological Society*, 96(408),
  247–256.

## Built with

[three.js](https://threejs.org/), TypeScript and Vite. Published on GitHub Pages by the workflow in
`.github/workflows/pages.yml`.

```sh
pnpm install
pnpm dev      # http://localhost:5173/
pnpm build    # typecheck and build to dist/
```

The physics is in `src/physics.ts` (habits, fall speeds, size distribution); the scene, particles and snow cover are in
`src/main.ts`.

## How it was made

Designed by Katarzyna Nurowska (atmospheric physics, University of Warsaw), who set the physical assumptions and
reviewed each version, and coded with Claude Code (model Claude Opus 5.5) in one session. Tokens used: not recorded.
