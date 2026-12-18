import { VERTEX, target } from './ink.js';

const NONE = 65535;
const SKIPPED_ABOVE = 4, SKIPPED_BELOW = 18;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D frame;
uniform ivec3 bg;
uniform ivec2 size;
uniform float firstColumn;
uniform float columnWidth;
uniform int firstRow;
uniform int lastRow;
out vec4 edge;
bool inked(int x, int y) {
  ivec3 d = abs(ivec3(round(texelFetch(frame, ivec2(x, y), 0).rgb * 255.0)) - bg);
  return d.r + d.g + d.b > 90;
}
bool joined(int x, int y) {
  return inked(x - 1, y) || inked(x + 1, y) || inked(x, y - 1)
    || inked(x - 1, y - 1) || inked(x + 1, y - 1);
}
void main() {
  float from = firstColumn + floor(gl_FragCoord.x) * columnWidth, to = from + columnWidth;
  int row = ${NONE};
  if (to > 1.0 && from < float(size.x - 1)) {
    int x0 = max(1, int(floor(from)));
    int x1 = min(size.x - 1, max(x0 + 1, int(floor(to))));
    for (int r = firstRow; r < lastRow && row == ${NONE}; r++) {
      int y = size.y - 1 - r;
      for (int x = x0; x < x1; x++) {
        if (inked(x, y) && joined(x, y)) {
          row = r;
          break;
        }
      }
    }
  }
  edge = vec4(float(row & 255) / 255.0, float(row >> 8) / 255.0, 0.0, 1.0);
}`;

function compile(gl) {
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`edge shader: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

export function edgeReader(gl) {
  let program = null;
  try {
    program = compile(gl);
  } catch (err) {
    console.warn(`Hands edge: ${err.message}`);
    return () => null;
  }
  const vao = gl.createVertexArray();
  const at = Object.fromEntries(
    ['frame', 'bg', 'size', 'firstColumn', 'columnWidth', 'firstRow', 'lastRow']
      .map((name) => [name, gl.getUniformLocation(program, name)]));
  const format = gl.getContextAttributes().alpha ? gl.RGBA8 : gl.RGB8;
  let size = '', frame, row, pbo, bytes, tops, blits = null, reading = false;

  function resize(W, H, columns) {
    for (const t of [frame, row]) {
      if (!t) continue;
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fbo);
    }
    if (pbo) gl.deleteBuffer(pbo);
    frame = target(gl, format, W, H);
    row = target(gl, gl.RGBA8, columns, 1);
    pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, columns * 4, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    bytes = new Uint8Array(columns * 4);
    tops = new Float32Array(columns);
  }

  return function start(columns, left, columnWidth, ratio, bgHex) {
    if (blits === false || reading) return null;
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const key = [W, H, columns].join();
    if (key !== size) {
      size = key;
      resize(W, H, columns);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frame.fbo);
    gl.disable(gl.SCISSOR_TEST);
    if (blits === null) while (gl.getError() !== gl.NO_ERROR);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    if (blits === null) {
      blits = gl.getError() === gl.NO_ERROR;
      if (!blits) {
        console.warn('Hands edge: the canvas cannot be copied on the GPU');
        return null;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, row.fbo);
    gl.viewport(0, 0, columns, 1);
    for (const cap of [gl.DEPTH_TEST, gl.STENCIL_TEST, gl.BLEND, gl.CULL_FACE,
      gl.SAMPLE_ALPHA_TO_COVERAGE, gl.POLYGON_OFFSET_FILL, gl.RASTERIZER_DISCARD]) gl.disable(cap);
    gl.colorMask(true, true, true, true);
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, frame.tex);
    gl.uniform1i(at.frame, 0);
    gl.uniform3i(at.bg, bgHex >> 16, (bgHex >> 8) & 255, bgHex & 255);
    gl.uniform2i(at.size, W, H);
    gl.uniform1f(at.firstColumn, -left * ratio);
    gl.uniform1f(at.columnWidth, columnWidth * ratio);
    gl.uniform1i(at.firstRow, Math.ceil(SKIPPED_ABOVE * ratio));
    gl.uniform1i(at.lastRow, H - Math.ceil(SKIPPED_BELOW * ratio));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 4);
    gl.readPixels(0, 0, columns, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    reading = true;
    return {
      ready: () => gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED,
      take() {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.deleteSync(fence);
        reading = false;
        for (let i = 0; i < columns; i++) {
          const r = bytes[i * 4] | (bytes[i * 4 + 1] << 8);
          tops[i] = r === NONE ? Infinity : r / ratio;
        }
        return tops;
      },
    };
  };
}
