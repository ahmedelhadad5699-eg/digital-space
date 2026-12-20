# فضاء رقمي — عالم ثلاثي الأبعاد لا ينتهي

A browser-only, walkable 3D world. The ground and the buildings are generated in
chunks around the player as they walk, and chunks left behind are dropped. No
server, no install, no account: it is a static page.

- **Open:** https://ahmedelhadad5699-eg.github.io/digital-space/
- **Seed:** every world is determined by a seed. `?seed=1299` gives a fixed world;
  the "عالم جديد" button reloads with a new one.
- **Controls:** the thumb stick moves, dragging anywhere else looks around.
  Keyboard (WASD + mouse) works on a desktop.

## Files

| file | role |
| --- | --- |
| `index.html` | the page, HUD, record panel |
| `main.js` | renderer, camera, input, loop |
| `world.js` | chunked, seed-deterministic city (instanced meshes, distance fog) |
| `records.js` | **the only** place that knows where records come from (reads `records.json`) |
| `records.json` | sample records, one per building |
| `three.module.min.js` | three.js r160 (MIT), vendored so the page has no CDN dependency |

## Moving records to a real database

`world.js` only ever stores a numeric `recordId` per building. Replace the bodies of
`initRecords()` and `getRecordById()` in `records.js` with calls to your API and the
world code does not change.

## Low-end phones

Instanced boxes for all buildings, one 1-unit box geometry, no shadows, no
post-processing, pixel ratio capped at 1.5, fog ends at 92 units, and the visible
world is a 5×5 chunk ring (45 units per chunk).
