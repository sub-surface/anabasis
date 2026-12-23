// A small honest instrument: frame time from the page's own clock, and from the
// GPU's where the browser will tell us.

export function createStats(renderer, store) {
  const { gl, stats, frame } = renderer
  const el = document.getElementById('stats')
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const queries = []
  let active = null, gpu = 0, cpu = 0, delta = 16, since = 0
  store.on('stats', on => { el.hidden = !on }, true)

  return {
    begin() {
      if (!store.values.stats || !timer || queries.length > 4) return
      active = gl.createQuery()
      gl.beginQuery(timer.TIME_ELAPSED_EXT, active)
    },
    end(ms, dt) {
      if (active) {
        gl.endQuery(timer.TIME_ELAPSED_EXT)
        queries.push(active)
        active = null
      }
      if (!store.values.stats) return
      cpu += (ms - cpu) * 0.1
      delta += (dt * 1000 - delta) * 0.1
      while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = queries.shift()
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
          gpu += (gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 - gpu) * 0.1
        }
        gl.deleteQuery(q)
      }
      since += dt
      if (since < 0.25) return
      since = 0
      el.textContent = [
        `${(1000 / delta).toFixed(0)} fps`,
        `cpu ${cpu.toFixed(2)} ms`,
        timer ? `gpu ${gpu.toFixed(2)} ms` : 'gpu untimed',
        `${frame.width}x${frame.height}`,
        `${(stats.triangles / 1000).toFixed(0)}k tris in ${stats.draws} draws`,
      ].join('\n')
    },
  }
}
