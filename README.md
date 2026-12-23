# ANABASIS

*A march inland from the image.*

Feed the machine a photograph and it forgets the photograph. What survives is only
the brightness of each pixel, which the renderer reads as elevation — and from that
it hallucinates the one kind of world it knows how to make: a terrain, fogged and
memoryless, that was never anywhere.

A real-time, PS1/PS2-era topographic apparatus, after Joan Fontcuberta's *Orogenesis*
(2002–2006). Plain WebGL2 with no runtime dependencies, deployed as a Cloudflare Worker.

Live: **[anabasis.subsurfaces.net](https://anabasis.subsurfaces.net)**

## How it works

    picture ──► worker: blur, curve, coast, erosion ──► a field of altitudes
                                                             │
                               baked once per change ◄───────┘
                 shadow · sky visibility · slope · curvature · colour ramp
                                      │
                                      ▼
            a frame: ground, sea, sky, trees, weather ──► dither to 15-bit ──► 2× nearest

The look is the vocabulary of 90s console hardware, and every retro artifact is the
*cheap* path, not a cost: a low-resolution framebuffer scaled up without filtering,
vertices snapped to whole pixels, light baked into textures, fog hiding the far plane,
and everything dithered down to 32,768 colours.

The rule underneath is that anything which only changes when *you* change something is
never computed per frame. Shadows and ambient light are baked into one texture, a band
at a time, when the ground or the sun moves. Biomes are one small table of colours.
The ground is a single grid drawn at three levels of detail.

## Controls

Drop a picture on the page, paste one, or press **import image**. Or don't: *sources* will
raise a word you type into a mountain range, let you paint the land, read your camera, or
hand you a fingerprint, a circuit board, a test card. Nothing you give it leaves your machine.

| | |
|---|---|
| **W A S D**, arrows, drag | move, look |
| **Q** / **E**, **Shift**, scroll | down / up, faster, zoom |
| **Space** | march inland: from the shore to the summit, by itself |
| **V** | go on foot (then Space jumps, and you can swim) |
| **B** | back to the shore |
| **C**, **I** | cinematic drift, the diorama |
| **G**, **M** | survey sheet: contours, place names, a gazetteer; the picture you came from |
| **T**, **N** | let time pass, sound |
| **F**, **R** | keep a frame, record a film |
| **H**, **P** | hide the interface, statistics |

On a phone the left thumb moves and the right one looks. A gamepad works too.

There are ten biomes, five weathers, five ways of drawing (wireframe scan, contour map,
copperplate engraving, the photograph itself), and six displays to see it on, from a CRT
to one-bit. *Capture* also makes a framed print, a turntable, a heightmap and an STL to
3D-print.

A link carries the whole world, including a picture of your own, squeezed into 1500
characters. Links made by the first version still open.

## Weight

A first visit is about 190 KB, half of it the painting. A frame is about 1 ms at 4K on a desktop
GPU and about 40 ms with no GPU at all (SwiftShader, 960x540), where the governor will
lower the resolution until it moves. `tools/bench.mjs` measures it; please do before and after.

## Develop

```bash
npm install
npm run dev       # vite dev server
npm test          # unit tests, node only
npm run build     # → dist/
npm run deploy    # build + wrangler deploy
```

[HACKING.md](HACKING.md) explains the shape of the code and how to add to it.

After [Joan Fontcuberta](https://www.artsy.net/show/photo-edition-berlin-joan-fontcuberta-orogenesis-landscapes-without-memory).
Named for [Xenophon's *Anabasis*](https://en.wikipedia.org/wiki/Anabasis_(Xenophon)).
