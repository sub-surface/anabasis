/** Import .glsl files as strings, without the comments and indentation. */
const glsl = {
  name: 'glsl',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('.glsl')) return
    const lean = code
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/^ | $/gm, '')
      .replace(/\n{2,}/g, '\n')
      .trim()
    return { code: `export default ${JSON.stringify(lean)}`, map: null }
  },
}

export default {
  base: './',
  plugins: [glsl],
  worker: { format: 'es' },
  build: { outDir: 'dist', target: 'es2022', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
}
