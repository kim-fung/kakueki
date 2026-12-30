import * as THREE from "three";
import { size } from "./layout.ts";
import { cityMaterial } from "./models.ts";
import type { Site } from "./site.ts";
import { canvasTexture } from "./textures.ts";

/** Lateral position of the screen doors, half the width of an opening, and the height of the platform. */
const [LINE, REACH, DECK] = [1.98, 1, 1.1];
const SLIDE_TIME = 1.5;
/** How far away the small fittings on a platform can still be made out. */
const FITTINGS = 520;

let glass: THREE.MeshStandardMaterial | undefined;

/** Fills an instanced mesh piece by piece. */
class Pieces {
  readonly mesh: THREE.InstancedMesh;
  private site: Site;

  constructor(site: Site, material: THREE.Material, room: number, solid = true) {
    this.site = site;
    this.mesh = new THREE.InstancedMesh(site.kit.box, material, room);
    this.mesh.castShadow = this.mesh.receiveShadow = solid;
    this.mesh.count = 0;
  }

  put(s: number, lateral: number, y: number, scale: THREE.Vector3, color?: THREE.Color) {
    const { mesh, site } = this;
    mesh.setMatrixAt(mesh.count, site.layout.place(s, lateral, DECK + y, 0, scale));
    if (color) mesh.setColorAt(mesh.count, color);
    mesh.count++;
  }

  done() {
    const { mesh } = this;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
}

const [WHITE, POST, RUBBER, PLINTH] = [0xf0f2f3, 0xc4cacf, 0x24282d, 0x6a7076].map((c) => new THREE.Color(c));

const [OPEN, SHUT] = [new THREE.Color(3, 1.3, 0.15), new THREE.Color(0.03, 0.36, 0.14)];

/** Waist-high screen doors along the edge of a platform. They line up with the doors of whichever train is running. */
export class Gates {
  private fixed: Pieces;
  private moving: Pieces;
  private panes: Pieces;
  private lamps: Pieces;
  private doors: number[] = [];
  private span: [from: number, to: number] = [0, 0];
  private ajar = 0;
  private stop: number;
  /** Lateral position of the gates at each platform edge. */
  private edges: number[];
  private stripe: THREE.Color;

  constructor(site: Site, stop: number, edges: ((x: number) => number)[], color: string) {
    this.stop = stop;
    this.edges = edges.map((at) => at(LINE));
    this.stripe = new THREE.Color(color);
    glass ??= cityMaterial({ color: 0xa9c4cc, roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.3, depthWrite: false }, 0.3, 0);
    this.fixed = new Pieces(site, site.kit.props, 420);
    this.moving = new Pieces(site, site.kit.props, 420);
    this.panes = new Pieces(site, glass, 160, false);
    this.lamps = new Pieces(site, new THREE.MeshBasicMaterial(), 100, false);
    const group = new THREE.Group();
    group.add(...[this.fixed, this.moving, this.panes, this.lamps].map((p) => p.mesh));
    site.layout.addMesh(group, stop);
    site.updates.push((_, __, position) => { group.visible = Math.abs(position - stop) < FITTINGS; });
  }

  fit(doors: number[], length: number) {
    this.doors = doors.map((d) => this.stop - d).sort((a, b) => a - b);
    this.span = [this.stop - length - 2.4, this.stop + 2.8];
    this.ajar = 0;
    const { fixed, lamps } = this;
    fixed.mesh.count = lamps.mesh.count = 0;
    for (const x of this.edges) {
      for (const [a, b] of this.walls()) {
        const [middle, long] = [(a + b) / 2, b - a];
        fixed.put(middle, x, 0.05, size(0.24, 0.1, long), PLINTH);
        fixed.put(middle, x, 0.42, size(0.2, 0.68, long - 0.1), WHITE);
        fixed.put(middle, x, 0.62, size(0.212, 0.1, long - 0.1), this.stripe);
        fixed.put(middle, x, 1.28, size(0.22, 0.07, long - 0.1), WHITE);
        for (const s of [a + 0.06, b - 0.06]) fixed.put(s, x, 0.66, size(0.23, 1.32, 0.12), POST);
      }
      for (const s of this.doors) for (const d of [-1, 1]) lamps.put(s + d * (REACH + 0.3), x, 1.33, size(0.07, 0.035, 0.26));
    }
    fixed.done();
    this.place();
  }

  /** The fixed walls between the openings. */
  private walls() {
    const edges = [this.span[0], ...this.doors.flatMap((s) => [s - REACH, s + REACH]), this.span[1]];
    return Array.from({ length: edges.length / 2 }, (_, i) => [edges[i * 2], edges[i * 2 + 1]]);
  }

  private place() {
    const { moving, panes } = this;
    moving.mesh.count = panes.mesh.count = 0;
    for (const [i, x] of this.edges.entries()) {
      // Only the platform where the player's train stops ever opens
      const eased = i ? 0 : THREE.MathUtils.smoothstep(this.ajar, 0, 1);
      for (const [a, b] of this.walls()) panes.put((a + b) / 2, x, 1.01, size(0.05, 0.5, b - a - 0.2));
      for (const door of this.doors) for (const way of [-1, 1]) {
        const s = door + way * (REACH / 2 + eased * (REACH - 0.06));
        moving.put(s, x, 0.42, size(0.09, 0.66, REACH), WHITE);
        moving.put(s, x, 0.62, size(0.1, 0.1, REACH), this.stripe);
        moving.put(s, x, 1.24, size(0.09, 0.06, REACH), POST);
        moving.put(s - way * (REACH / 2 - 0.02), x, 0.68, size(0.11, 1.16, 0.045), RUBBER);
        panes.put(s, x, 0.98, size(0.03, 0.46, REACH - 0.06));
      }
    }
    moving.done();
    panes.done();
    for (let i = 0; i < this.lamps.mesh.count; i++) this.lamps.mesh.setColorAt(i, this.ajar && i < this.doors.length * 2 ? OPEN : SHUT);
    this.lamps.done();
  }

  slide(open: boolean, dt: number) {
    const next = THREE.MathUtils.clamp(this.ajar + ((open ? 1 : -1) * dt) / SLIDE_TIME, 0, 1);
    if (next === this.ajar) return;
    this.ajar = next;
    this.place();
  }
}

let marks: { material: THREE.MeshStandardMaterial; shape: THREE.BufferGeometry } | undefined;

/** Lines and footprints on the floor that show where to queue. `hand` is -1 for a platform on the right. Returns what moves them to match a train's doors. */
export function buildQueueMarks(site: Site, stop: number, hand: number) {
  marks ??= {
    // Drawn with the train to the right
    material: cityMaterial({
      map: canvasTexture(256, 320, (ctx) => {
        for (const y of [34, 214]) {
          ctx.fillStyle = "rgba(38,120,84,0.5)";
          ctx.fillRect(6, y, 244, 72);
          ctx.strokeStyle = "rgba(250,250,245,0.92)";
          ctx.lineWidth = 6;
          ctx.strokeRect(6, y, 244, 72);
          ctx.fillStyle = "rgba(250,250,245,0.9)";
          for (const x of [60, 140, 216]) for (const d of [-13, 13]) {
            ctx.beginPath();
            ctx.ellipse(x + 6, y + 36 + d, 17, 8, 0, 0, 7);
            ctx.ellipse(x - 18, y + 36 + d, 8, 6.5, 0, 0, 7);
            ctx.fill();
          }
        }
        // Keep the middle clear for people getting off
        ctx.fillStyle = "rgba(250,205,60,0.92)";
        ctx.beginPath();
        for (const [x, y] of [[40, 160], [104, 122], [104, 146], [232, 146], [232, 174], [104, 174], [104, 198]]) ctx.lineTo(x, y);
        ctx.fill();
      }),
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, emissive: 0xffe3b8,
    }, 1, 0.12),
    shape: new THREE.PlaneGeometry(1.55, 1.95).rotateX(-Math.PI / 2),
  };
  const { material, shape } = marks;
  if (!material.emissiveMap) {
    material.emissiveMap = material.map;
    site.kit.glowing(material, 0.02, 0.2);
  }
  const mesh = new THREE.InstancedMesh(shape, material, 24);
  mesh.receiveShadow = true;
  site.layout.addMesh(mesh, stop);
  site.updates.push((_, __, position) => { mesh.visible = Math.abs(position - stop) < 260; });
  return (doors: number[]) => {
    mesh.count = doors.length;
    doors.forEach((d, i) => mesh.setMatrixAt(i, site.layout.place(stop - d, -3.52 * hand, DECK + 0.016, hand < 0 ? Math.PI : 0)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
}
