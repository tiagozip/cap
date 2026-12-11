const SLANT = 0.36;
const BASE_DURATION = 390;
const RISE = 0.42;

const vertex = "attribute vec2 corner;void main(){gl_Position=vec4(corner,0.0,1.0);}";

const fragment = `
precision highp float;
uniform vec2 size;
uniform float line;
uniform float radius;
uniform float sheen;

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 center = pixel - size * 0.5;
  vec2 corner = abs(center) - (size * 0.5 - radius);
  float outside = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - radius;
  float coverage = clamp(0.5 - outside, 0.0, 1.0);

  float span = size.x + size.y * ${SLANT.toFixed(2)};
  float unit = max(line, span * 0.05);
  float reach = unit * 15.0;
  float offset = pixel.x + pixel.y * ${SLANT.toFixed(2)} - mix(-reach, span + reach, sheen);
  float envelope = smoothstep(0.0, 0.2, sheen) * (1.0 - smoothstep(0.8, 1.0, sheen));
  float calm = mix(1.0, 0.35, smoothstep(10.0, 70.0, (span + size.y * 2.0) / line));

  float core = exp(-pow(offset / (unit * 1.6), 2.0)) * envelope * calm;
  float bloom = exp(-pow(offset / (unit * 5.5), 2.0)) * envelope * calm;
  float rim = exp(-pow(offset / (unit * 10.0), 2.0)) * envelope;

  vec2 normal = corner.x > 0.0 && corner.y > 0.0
    ? normalize(corner) * sign(center)
    : corner.x > corner.y ? vec2(sign(center.x), 0.0) : vec2(0.0, sign(center.y));
  float facing = 0.67 - 0.33 * normal.y;
  float depth = max(-outside, 0.0);
  float hairline = max(line * 0.035, 1.0);
  float glow = max(line * 0.13, 1.0);
  float edge = facing * mix(exp(-depth / glow), exp(-depth * depth / (hairline * hairline)), 0.6);

  float light = core * 0.3 + bloom * 0.17 + edge * (rim * 0.55 + bloom * 0.45);
  gl_FragColor = vec4(clamp(light, 0.0, 1.0) * coverage);
}`;

let painter;
let stop;

const createPainter = () => {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  canvas.className = "copy-shine";
  canvas.setAttribute("aria-hidden", "true");
  return { canvas, gl, uniform: (name) => gl.getUniformLocation(program, name) };
};

const wave = (x) => (1 - Math.cos(x * Math.PI)) / 2;

export const shine = (block) => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  stop?.();
  const style = getComputedStyle(block);
  const width = block.clientWidth;
  const height = block.clientHeight;
  const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
  const amplitude = Math.min(0.016, (line * 0.1) / Math.max(Math.max(width, height) / 2, 1));
  const duration = BASE_DURATION * (1 + 0.6 * Math.min(1, Math.max(0, ((width + height * 2.36) / line - 10) / 60)));

  if (!painter || painter.gl.isContextLost()) painter = createPainter();
  if (painter) {
    const { canvas, gl, uniform } = painter;
    const ratio = devicePixelRatio;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uniform("size"), canvas.width, canvas.height);
    gl.uniform1f(uniform("line"), line * ratio);
    gl.uniform1f(
      uniform("radius"),
      Math.min(
        (Number.parseFloat(style.borderTopLeftRadius) || 0) - (Number.parseFloat(style.borderTopWidth) || 0),
        width / 2,
        height / 2,
      ) * ratio,
    );
    block.append(canvas);
  }

  let target = block;
  for (let el = block.parentElement; el && !el.classList.contains("vp-doc"); el = el.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(el);
    if (overflowX !== "visible" || overflowY !== "visible") target = el;
  }
  target.style.willChange = "transform";
  const sheen = painter?.uniform("sheen");
  let start;
  let frame = requestAnimationFrame(function step(now) {
    start ??= now;
    const progress = (now - start) / duration;
    if (progress >= 1) return stop();
    const pop = wave(progress < RISE ? progress / RISE : (1 - progress) / (1 - RISE));
    const sweep = progress / (2 * RISE);
    target.style.scale = `${1 + amplitude * pop}`;
    if (painter) {
      painter.gl.uniform1f(sheen, sweep <= 1 ? wave(sweep) : -1);
      painter.gl.clear(painter.gl.COLOR_BUFFER_BIT);
      if (sweep <= 1) painter.gl.drawArrays(painter.gl.TRIANGLES, 0, 3);
    }
    frame = requestAnimationFrame(step);
  });

  stop = () => {
    cancelAnimationFrame(frame);
    painter?.canvas.remove();
    target.style.scale = "";
    target.style.willChange = "";
    stop = undefined;
  };
};
