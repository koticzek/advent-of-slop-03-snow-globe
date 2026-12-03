# Snow globe: Nowa Kaletka

Day 3 of [Advent of AI Slop](https://advent-of-slop.quesma.com), "Snow globe". Live page:
https://koticzek.github.io/advent-of-slop-03-snow-globe/

A glass snow globe holding the real landscape around Nowa Kaletka in Warmia, Poland: a 2.4 km square of aerial
photo laid over the terrain (relief exaggerated four times). The particles inside follow cloud physics:

- Diameters come from a lognormal distribution; the median and the spread are set with sliders.
- Each particle falls at the terminal speed of its size and type: power laws v = a·D^b for snow
  (Locatelli and Hobbs 1974) and the Atlas et al. (1973) fit for rain. A chart shows the size histogram and v(D).
- The temperature sets the crystal habit from the Nakaya diagram (Magono and Lee 1966): plates, needles, hollow
  columns, sectored plates, stellar dendrites. Above +1 °C the snow turns into rain, with large drops flattened as
  measured by Pruppacher and Beard (1970).
- Shaking stirs the fluid; particles relax back to their fall speed, faster fallers more slowly, as τ = v_t/g.

## Sources

- Aerial photo: orthophotomap of [GUGiK](https://www.geoportal.gov.pl/) (Polish Head Office of Geodesy and
  Cartography), WMS `PZGIK/ORTO/WMS/StandardResolution`, open data.
- Elevation: [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) (Mapzen terrarium tiles).
- Place location: [OpenStreetMap Nominatim](https://nominatim.openstreetmap.org/), © OpenStreetMap contributors.
- 3D: [three.js](https://threejs.org/).

## How it was made

Built in one session with Claude Code (model Claude Opus 5.5), from a short brief: physical snow globe, lognormal
sizes, size-dependent fall speed, temperature-dependent crystal shapes, rain, and the Nowa Kaletka landscape.
The terrain and photo were downloaded once and stored in `public/terrain/`. Tokens used: not recorded.

```sh
pnpm install
pnpm dev      # http://localhost:5173/
pnpm build
```
