// The ten worlds, as data. Colours are authored and blended in display space, the
// way the hardware this imitates would have done it.
//
//   low..high, snow   ground ramp by altitude      shore  the band kissing the water
//   rock              steep faces                  bed    under the water
//   sky, horizon      zenith and skyline by day    mist   what fog tends towards
//   water, shallow    deep and shoreline water     glow   emissive accent (windows, lava, neon)

const table = {
  alpine: {
    low: 0x5c633f, mid: 0x7a7354, high: 0x8a8376, snow: 0xe6ebf2, shore: 0xa39c82, rock: 0x6b665e, bed: 0x3a4a45,
    sky: 0x3d5f8c, horizon: 0xb4c0c8, mist: 0xa9b4bc, water: 0x16313f, shallow: 0x4d8a8c, glow: 0x000000,
  },
  desert: {
    low: 0xa87f4c, mid: 0xc09555, high: 0xc8a06a, snow: 0xdcc79a, shore: 0xe0cb94, rock: 0x8c5a3c, bed: 0x8a7a52,
    sky: 0x4a78a8, horizon: 0xdcc49a, mist: 0xd8bd94, water: 0x1d4a55, shallow: 0x5fb0a4, glow: 0x000000,
  },
  tundra: {
    low: 0x57615a, mid: 0x74786a, high: 0x8c8f8f, snow: 0xe2e8ee, shore: 0x949a9e, rock: 0x5c5f63, bed: 0x3c4a50,
    sky: 0x4a6478, horizon: 0xb8c4ca, mist: 0xb4c0c6, water: 0x1a2e3a, shallow: 0x6c929c, glow: 0x000000,
  },
  volcanic: {
    low: 0x2b2324, mid: 0x3f302d, high: 0x573e38, snow: 0x80503a, shore: 0x352b29, rock: 0x241d1e, bed: 0x4a1a0a,
    sky: 0x33242a, horizon: 0x8a4634, mist: 0x6b4238, water: 0x3a0e06, shallow: 0xff6a1c, glow: 0xff5a14,
  },
  verdant: {
    low: 0x36562d, mid: 0x4c6b38, high: 0x757856, snow: 0xd4d8dc, shore: 0xa49868, rock: 0x5e5a4a, bed: 0x35483a,
    sky: 0x4478a0, horizon: 0xc2cfb4, mist: 0xaebda6, water: 0x1c3a44, shallow: 0x56907a, glow: 0x000000,
  },
  coral: {
    low: 0x6ea08c, mid: 0x96b48c, high: 0xb8ac86, snow: 0xf0dec8, shore: 0xf2e6c2, rock: 0xa8846c, bed: 0xc8c49c,
    sky: 0x2f82b0, horizon: 0xc4e8e0, mist: 0xbfe0dc, water: 0x14707e, shallow: 0x5fe0cc, glow: 0x000000,
  },
  saltflat: {
    low: 0xb8b2a8, mid: 0xccc6bc, high: 0xdad5cc, snow: 0xeeebe6, shore: 0xe4dccc, rock: 0x9c9488, bed: 0xb4a89c,
    sky: 0x6f94b8, horizon: 0xe0dcd2, mist: 0xdad6cc, water: 0x8a9090, shallow: 0xd8b4b0, glow: 0x000000,
  },
  lunar: {
    low: 0x3a3a3e, mid: 0x58585c, high: 0x7c7c80, snow: 0xa4a4a8, shore: 0x4c4c50, rock: 0x323236, bed: 0x2a2a2e,
    sky: 0x05060a, horizon: 0x0c0c12, mist: 0x14141c, water: 0x10131a, shallow: 0x22262e, glow: 0x000000,
  },
  megastructure: {
    low: 0x34363e, mid: 0x4d4f57, high: 0x6b6e78, snow: 0x8c929e, shore: 0x42454d, rock: 0x2c2e36, bed: 0x20242c,
    sky: 0x222838, horizon: 0x6a6c74, mist: 0x585c66, water: 0x14181f, shallow: 0x2e4650, glow: 0xffd890,
  },
  toxic: {
    low: 0x2f1f2a, mid: 0x4d2930, high: 0x6b4229, snow: 0x8c7333, shore: 0x48243a, rock: 0x241822, bed: 0x3a1030,
    sky: 0x36142a, horizon: 0x9a5030, mist: 0x7a4438, water: 0x2a1020, shallow: 0xc8e030, glow: 0xff2ab0,
  },
}

const rgb = hex => [(hex >> 16) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255]

/** @type {Record<string, Record<string, [number, number, number]>>} */
export const biomes = Object.fromEntries(Object.entries(table).map(([name, colours]) =>
  [name, Object.fromEntries(Object.entries(colours).map(([k, hex]) => [k, rgb(hex)]))]))

/** [value, label] pairs, in the order the panel lists them. */
export const biomeOptions = Object.keys(table).map(k => [k, k === 'saltflat' ? 'salt flat' : k])
