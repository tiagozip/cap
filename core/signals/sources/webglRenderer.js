export default () => {
  const gl = document.createElement("canvas").getContext("webgl");
  if (!gl) return null;
  const info =
    typeof window.mozInnerScreenX === "number"
      ? null
      : gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = gl.getParameter(
    info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER,
  );
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return renderer == null ? null : String(renderer);
};
