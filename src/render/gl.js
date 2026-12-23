// All the WebGL2 plumbing there is. Two conventions keep it this small:
//
//  - Every shared texture lives on a fixed unit for the life of the page. Samplers
//    are matched to units by name once, when a program links, and nothing is ever
//    rebound on the hot path.
//  - Everything that varies per frame but not per draw is in one uniform block
//    (see frame.js), so switching programs costs a useProgram and nothing else.

import common from './glsl/common.glsl'

/** Sampler name -> texture unit. Units 4 and 10 to 15 are free for a layer's own use. */
export const UNITS = {
  uHeight: 0,   // R32F   altitudes; texelFetch only
  uField: 1,    // R16F   the same altitudes, filterable
  uLight: 2,    // RGBA8  baked over the ground: sun, sky visibility, slope, curvature
  uSkin: 3,     // RGBA8  the picture; alpha is where water has run
  uRamp: 5,     // RGBA8  ground colour by altitude (x) and slope (y); alpha is snow
  uNoise: 6,    // RGBA8  tiling: two fbm octave stacks, cells, white noise
  uMirror: 7,   // RGBA8  the scene reflected in the sea
  uScene: 8,    // RGBA8  the finished frame, for display effects
  uDepth: 9,    // DEPTH  and its depth
  uInstances: 10, // RGBA32F what flora has in view: x, z, height, yaw
}

export function createContext(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false, antialias: false, stencil: false, powerPreference: 'high-performance',
  })
  if (!gl) throw new Error('This needs WebGL 2, and this browser will not give it one.')
  return gl
}

function compile(gl, type, source) {
  const s = gl.createShader(type)
  const stage = type === gl.FRAGMENT_SHADER ? '#define FRAGMENT\n' : ''
  gl.shaderSource(s, `#version 300 es\n${stage}precision highp float;\nprecision highp int;\n${common}\n${source}`)
  gl.compileShader(s)
  return s
}

/**
 * Start compiling a program. The result is not checked until first use, so every
 * program in the page can compile in parallel while the picture loads.
 *
 * `p.use()` binds it and returns its uniform locations by name (arrays by base name).
 */
export function program(gl, vert, frag) {
  const id = gl.createProgram()
  const vs = compile(gl, gl.VERTEX_SHADER, vert), fs = compile(gl, gl.FRAGMENT_SHADER, frag)
  gl.attachShader(id, vs)
  gl.attachShader(id, fs)
  gl.linkProgram(id)
  let uniforms = null

  function finish() {
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) {
      const log = [gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs), gl.getProgramInfoLog(id)]
      throw new Error(`shader failed to build:\n${log.filter(Boolean).join('\n')}`)
    }
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    uniforms = {}
    gl.useProgram(id)
    for (let i = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
      const name = gl.getActiveUniform(id, i).name.replace(/\[0\]$/, '')
      const loc = gl.getUniformLocation(id, name)
      if (!loc) continue                              // lives in the uniform block
      uniforms[name] = loc
      if (name in UNITS) gl.uniform1i(loc, UNITS[name])
    }
    const block = gl.getUniformBlockIndex(id, 'Frame')
    if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(id, block, 0)
  }

  return {
    id,
    use() {
      if (!uniforms) finish()
      gl.useProgram(id)
      return uniforms
    },
  }
}

/** Create a texture and leave it bound to `unit` for good. */
export function texture(gl, unit, { filter = gl.LINEAR, min = filter, wrap = gl.CLAMP_TO_EDGE } = {}) {
  const t = gl.createTexture()
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, t)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
  return t
}

/**
 * A framebuffer with a colour texture on `unit`, and depth: false for none, true
 * for a renderbuffer, or a unit number for a depth texture you can sample.
 */
export function target(gl, unit, { filter = gl.LINEAR, depth = false } = {}) {
  const fbo = gl.createFramebuffer()
  const colour = texture(gl, unit, { filter })
  const depthTexture = typeof depth === 'number' ? texture(gl, depth, { filter: gl.NEAREST }) : null
  const depthBuffer = depth === true ? gl.createRenderbuffer() : null
  const t = {
    fbo, colour, width: 0, height: 0,
    resize(width, height) {
      if (width === t.width && height === t.height) return
      t.width = width
      t.height = height
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colour, 0)
      if (depthTexture) {
        gl.activeTexture(gl.TEXTURE0 + depth)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, width, height, 0,
          gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTexture, 0)
      } else if (depthBuffer) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer)
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height)
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuffer)
      }
    },
  }
  return t
}

/** Vertex shader for a triangle that covers the screen. Draw 3 vertices, no buffers. */
export const FULLSCREEN = `
out vec2 vUV;
void main() {
  vUV = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  gl_Position = vec4(vUV * 2.0 - 1.0, 1.0, 1.0);
}`
