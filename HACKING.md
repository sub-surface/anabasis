# Hacking on ANABASIS

No runtime dependencies, no framework, no build magic beyond Vite. Read `src/main.js`
first; it is short and everything hangs off it.

## Shape

    picture -> world/ (worker: blur, curve, coast, erosion) -> field of altitudes
    field   -> render/terrain.js bakes it into textures     -> layers draw
    params.js  one table of controls -> panel, permalink, dice, keyboard

- `world.field` always *eases towards a target*. Nothing special-cases loading versus
  editing versus eroding: they all just change the target.
- Anything that can be computed when something changes is not computed per frame.
- Nothing allocates per frame. No closures, no array literals, no `new` in `update` or `draw`.

## A feature is a module

It exports `params` (rows for the control table, see the top of `params.js`) and one
`create...(context)` function returning an object with optional methods:

    update(f)   once per frame
    draw(f)     render layers only: once per pass (main view, then again for the sea's
                reflection with f.mirror set, unless reflections are off)

`context` is `{ canvas, store, world, camera, renderer, ui, air }`; render layers get
`{ gl, store, world, camera, air }`. Features add to it what others may want: `title` and
`places` (map: what the survey named), `audioStream` (audio: for recording).

Anything a visit can do without is behind an `import()`: the synthesiser, the survey, the
trees, every exporter and every drawing tool. Keep it so.

    store.values.relief        read a control            store.set(id, v)   write one
    store.on(ids, fn, now)     hear about changes        store.extra(...)   add to the permalink
    world.groundAt(x, z)       ground height, world Y    world.waterY       sea level, world Y
    world.normalAt(x, z, out)  surface normal            world.scale        world units per unit altitude
    world.seed                 hash of the picture: seed everything from it, never Math.random
    world.on('source' | 'settled', fn)                   new picture in | ground stopped moving
    camera.eye, yaw, pitch     looking along (sin yaw cos pitch, sin pitch, cos yaw cos pitch)
    air.night, .rain, .wind, .wet, .flash, .cloud        weather, already smoothed
    air.strike                 { count, x, z } of the last lightning strike
    ui.toast(text)             say something briefly     renderer.still(w, h, snap)   one frame, any size
    save(blob, name)           (from ui/dom.js) hand the visitor a file
    camera.hold = true         you are steering: the camera leaves its own fields alone

The world is 800 units square, centred on the origin, y up. A person is about 1.7 units
tall, near enough. `f` (see `renderer.js`) has the time, matrices, frustum planes and size.

## Shaders

`gl.js` prepends `glsl/common.glsl` to everything: the per-frame uniform block, `project()`
(vertex snap), `airTo()` (fog; call it in the vertex shader), `skyGlow()`, `groundUV()`,
`finish()` (dither and 15-bit colour; every opaque shader ends with it).

Shared textures sit on fixed units and are matched by sampler *name* (table in `gl.js`):
`uHeight`, `uField`, `uLight`, `uSkin`, `uRamp`, `uNoise`, `uMirror`. Declare the sampler and
use it. A layer with a texture of its own takes a free unit in the same table. To place something
on the ground, read `uHeight` or `uField` in the vertex shader, so that it rides along while
the ground moves.

- No `discard` in anything large. It costs the early depth test.
- Leave GL state as you found it: depth test on, blend off, cull on, colour mask full.
- Never call `gl.activeTexture`/`bindTexture` on a unit that is not yours.
- A branch on a uniform is free on a GPU and paid for twice in software. If a whole effect is
  usually absent, compile it out: see the variants in `sky.js`, `water.js` and
  `terrain.js`.
- Instancing something of a few triangles costs more than drawing it. Repeat it in a buffer,
  or make it from `gl_VertexID`, as `flora.js` and `weather.js` do.

## Look

Late-90s console, played straight: few polygons, nearest-neighbour upscaling, 15-bit
dithered colour, lightmaps, vertex snap, heavy air. No bloom, no antialiasing, no PBR, no
rounded cards, no gradients in the interface, no emoji. If it looks like a modern engine
demo, it is wrong. If it looks like a place you half remember, it is right.

## Tools

    npm test                                          unit tests, node only
    node tools/smoke.mjs <url>                        every control, export, link and way of moving; leaks
    node tools/shot.mjs <url> out.png --set biome=desert --look x,y,z,yaw,pitch
    node tools/bench.mjs <url> [--software]           cost of a frame, honestly measured

`smoke.mjs` and `shot.mjs` exit non-zero if the page logs a single warning. `window.anabasis` is the context.

## Style

Two spaces, no semicolons, single quotes. Comments say *why*; the code says what. Small
functions, early returns, no classes, no premature options. If a special case can be
designed out, design it out. Delete what you do not use.
