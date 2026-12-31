import * as THREE from "three";

/** The parts of three.js that filter the picture of the sky. They aren't public, so its version is fixed in package.json. */
interface Filters {
  _cubeMapGenerator: {
    render(target: THREE.WebGLCubeRenderTarget, level: number, material: THREE.ShaderMaterial): void;
    _cubeCamera: THREE.CubeCamera;
    _boxMesh: THREE.Mesh;
  };
}

/** Some of the sides of a cube, at one level of blur. */
interface Slice {
  level: number;
  material: THREE.ShaderMaterial;
  roughness: number;
  bias?: number;
  from: number;
  to: number;
}

/** How many sides to do at once for each level of blur. The first was already done with the sky, and the second takes the most work. */
const SIDES = [6, 1, 3, 3, 6, 6];

/**
 * Lights the scene from a picture of the sky, blurred to match every kind of surface.
 * Blurring it all at once would hold up the journey for a moment, so it is spread over a few frames.
 */
export class Relight {
  private renderer: THREE.WebGLRenderer;
  private generator: THREE.PMREMGenerator;
  private current?: THREE.WebGLCubeRenderTarget;
  private next?: THREE.WebGLCubeRenderTarget;
  private slices: Slice[] = [];
  /** Taking the picture was enough work for one frame. */
  private started = false;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.generator = new THREE.PMREMGenerator(renderer);
  }

  get busy() {
    return this.next !== undefined;
  }

  /** The light in use, which stays the same until the next is complete. */
  get texture() {
    return this.current?.texture ?? null;
  }

  /** Takes a picture of the sky as it is now. Call `advance` until it is ready, unless it was wanted at once. */
  begin(sky: THREE.Scene, atOnce: boolean) {
    this.next?.dispose();
    this.slices = [];
    const cube = (this.generator as unknown as Filters)._cubeMapGenerator;
    const { render } = cube;
    cube.render = (target, level, material) => {
      if (level === 0) return render.call(cube, target, level, material);
      const { roughness, lodBias } = material.uniforms;
      for (let from = 0; from < 6; from += SIDES[level]) this.slices.push({ level, material, roughness: roughness.value, bias: lodBias?.value, from, to: from + SIDES[level] });
    };
    this.next = this.generator.fromScene(sky, 0, 0.1, 100) as unknown as THREE.WebGLCubeRenderTarget;
    cube.render = render;
    this.started = false;
    if (atOnce) this.advance(true);
  }

  /** Does a little more, or `all` that is left. */
  advance(all = false) {
    if (!all && !this.started) {
      this.started = true;
      return;
    }
    while (this.next) {
      const slice = this.slices.shift();
      if (slice) this.draw(slice, this.next);
      // The last levels are so small that they go together
      if (this.slices.length && !all && slice!.level < SIDES.length - 2) return;
      if (this.slices.length) continue;
      this.current?.dispose();
      this.current = this.next;
      this.next = undefined;
    }
  }

  private draw({ level, material, roughness, bias, from, to }: Slice, target: THREE.WebGLCubeRenderTarget) {
    const { renderer } = this;
    const { _cubeCamera: camera, _boxMesh: box } = (this.generator as unknown as Filters)._cubeMapGenerator;
    material.uniforms.roughness.value = roughness;
    if (bias !== undefined) material.uniforms.lodBias.value = bias;
    box.material = material;
    target.viewport.set(0, 0, target.width >> level, target.width >> level);
    for (let side = from; side < to; side++) {
      renderer.setRenderTarget(target, side, level);
      renderer.render(box, camera.children[side] as THREE.Camera);
    }
    target.viewport.set(0, 0, target.width, target.width);
    renderer.setRenderTarget(null);
  }

  /** Forgets everything, for when no light from the sky is needed or its pictures were lost. */
  clear() {
    this.current?.dispose();
    this.next?.dispose();
    this.current = this.next = undefined;
    this.slices = [];
  }
}
