import * as THREE from "three";

const MAPS = ["map", "emissiveMap", "roughnessMap", "metalnessMap", "normalMap"] as const;

/**
 * Sends a line's pictures to the graphics card ahead of time.
 * Otherwise each would be sent when it first comes into view, and hold up the train for a moment.
 */
export class Stock {
  private renderer: THREE.WebGLRenderer;
  private waiting: THREE.Texture[] = [];

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
  }

  /** Lists every picture used by things that are out at the moment, some of which may have been sent already. */
  list(root: THREE.Object3D) {
    const found = new Set<THREE.Texture>();
    root.traverse((object) => {
      for (const material of [(object as THREE.Mesh).material ?? []].flat() as THREE.MeshStandardMaterial[]) {
        if (material.visible) for (const name of MAPS) if (material[name]) found.add(material[name]);
      }
    });
    this.waiting = [...found];
  }

  /** Sends the next picture, if there are any left. Call while nothing on the screen is moving much. */
  send() {
    const { properties } = this.renderer;
    while (this.waiting.length) {
      const texture = this.waiting.pop()!;
      if ((properties.get(texture) as { __version?: number }).__version === texture.version) continue;
      this.renderer.initTexture(texture);
      return;
    }
  }
}
