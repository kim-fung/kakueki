import * as THREE from "three";

/** Layer for things that never move, whose shadows can be kept from one frame to the next. */
export const STILL = 1;
/** Kept shadows are redrawn at least this often, in milliseconds, in case something came into range. */
const KEEP = 1000;

/**
 * Keeps a picture of the shadows of everything on the still layer, and only draws the moving ones each frame.
 * The kept picture is redrawn whenever the light or the area it covers changes.
 */
export function keepShadows(renderer: THREE.WebGLRenderer, light: THREE.DirectionalLight, camera: THREE.Camera) {
  const { shadowMap, state, properties } = renderer;
  const { shadow } = light;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const draw = shadowMap.render;
  const position = new THREE.Vector3();
  const target = new THREE.Vector3();
  let kept: THREE.WebGLRenderTarget | undefined;
  let drawn: THREE.WebGLRenderTarget | undefined;
  let drawnAt = -Infinity;
  camera.layers.enable(STILL);

  const buffer = (map: THREE.WebGLRenderTarget) => (properties.get(map) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer;
  const copy = (from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget) => {
    const { width, height } = from;
    state.setScissorTest(false);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, buffer(from));
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, buffer(to));
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  };

  shadowMap.render = (lights, scene, view) => {
    if (!shadowMap.enabled || !shadowMap.autoUpdate || !lights.length) return;
    const current = renderer.getRenderTarget();
    const now = performance.now();
    if (!shadow.map || (shadow.map as object) !== drawn || now - drawnAt > KEEP || !position.equals(light.position) || !target.equals(light.target.position)) {
      shadow.camera.layers.set(STILL);
      draw.call(shadowMap, lights, scene, view);
      drawn = shadow.map as unknown as THREE.WebGLRenderTarget;
      drawnAt = now;
      position.copy(light.position);
      target.copy(light.target.position);
      const { width, height } = drawn;
      if (!kept || kept.width !== width || kept.height !== height) {
        kept?.dispose();
        kept = new THREE.WebGLRenderTarget(width, height, { depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType) });
        renderer.initRenderTarget(kept);
      }
      copy(drawn, kept);
    } else copy(kept!, drawn!);

    // Moving things are drawn over the kept shadows, so this time the picture mustn't be wiped first
    const { clear } = renderer;
    renderer.clear = () => {};
    shadow.camera.layers.set(0);
    view.layers.disable(STILL);
    draw.call(shadowMap, lights, scene, view);
    view.layers.enable(STILL);
    renderer.clear = clear;
    renderer.setRenderTarget(current);
  };

  return {
    /** Draws every shadow afresh, for when the scenery has changed. */
    refresh() {
      drawnAt = -Infinity;
    },
  };
}
