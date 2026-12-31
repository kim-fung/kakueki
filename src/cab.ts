import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { detail } from "./detail.ts";
import { driverGeometry, limb } from "./figures.ts";
import { FLEET, type TrainId } from "./fleet.ts";
import { block, cityMaterial, merge, paint, tube } from "./models.ts";
import { MAX_NOTCH, MIN_NOTCH, notchLabel, type Sim } from "./sim.ts";
import { JP_FONT, canvasTexture } from "./textures.ts";

type Ctx = CanvasRenderingContext2D;

interface Theme {
  shell: number;
  desk: number;
  grip: number;
  /** Older cabs have dials and two handles instead of screens and one. */
  dials: boolean;
}

const THEMES: Record<TrainId, Theme> = {
  local: { shell: 0x707a80, desk: 0x2b3036, grip: 0x1a1c1f, dials: false },
  express: { shell: 0x4c586b, desk: 0x1e2530, grip: 0xb8862f, dials: false },
  sleeper: { shell: 0x6f8794, desk: 0x3a4a54, grip: 0x1b1d20, dials: true },
  bullet: { shell: 0x565a72, desk: 0x191c28, grip: 0x8f7fd0, dials: false },
  commuter: { shell: 0x8d979b, desk: 0x22282b, grip: 0x7cc242, dials: false },
  metro: { shell: 0xa6a29a, desk: 0x34302f, grip: 0xc8202c, dials: false },
  railcar: { shell: 0xa9b39a, desk: 0x54604f, grip: 0x9a3a28, dials: true },
  steam: { shell: 0x3a3d40, desk: 0x202326, grip: 0xc08a34, dials: true },
};

const GLASS_WIDTH = 640;
const GLASS_HEIGHT = 300;
const PIVOT = { x: 235, y: 292 };
const WIPER_REACH = 215;
const TOP_SPEED = 120;

/** Seconds between new pictures for the main screen, the other screens and the wet windscreen. Sending them is slow on a phone. */
const REDRAW = detail.phone ? { main: 0.12, others: 0.5, glass: 0.08 } : { main: 0.06, others: 0.25, glass: 0 };

/** A screen or gauge panel that is redrawn while the train runs. */
class Panel {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private ctx: Ctx;
  private texture: THREE.CanvasTexture;
  private size: [width: number, height: number];
  private shown?: string;

  constructor(width: number, height: number, w: number, h: number) {
    const canvas = document.createElement("canvas");
    canvas.width = width * detail.pictures;
    canvas.height = height * detail.pictures;
    this.size = [width, height];
    this.ctx = canvas.getContext("2d")!;
    this.ctx.scale(detail.pictures, detail.pictures);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.texture, color: 0xc4c4c4, fog: false }));
  }

  /** `shows` can list everything the picture depends on. If that is the same as before, the picture stays as it is. */
  draw(paintPanel: (ctx: Ctx, width: number, height: number) => void, shows?: unknown[]) {
    const { ctx } = this;
    const key = JSON.stringify(shows);
    if (shows && key === this.shown) return;
    this.shown = key;
    ctx.save();
    paintPanel(ctx, ...this.size);
    ctx.restore();
    this.texture.needsUpdate = true;
  }
}

const text = (ctx: Ctx, value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "left", weight = 600) => {
  ctx.font = `${weight} ${size}px ${JP_FONT}`;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
};

const clockText = (seconds: number) =>
  [seconds / 3600, (seconds / 60) % 60, seconds % 60].map((n) => String(Math.floor(n)).padStart(2, "0")).join(":");

/** Angle of a dial needle for a share of the full scale, sweeping 260 degrees. */
const sweep = (share: number) => ((140 + 260 * Math.min(Math.max(share, 0), 1)) * Math.PI) / 180;

interface Dial {
  x: number;
  y: number;
  r: number;
  max: number;
  step: number;
  label: string;
  unit: string;
  needles: [value: number, color: string][];
}

/** A round gauge with a printed face, like those in older cabs. */
function drawDial(ctx: Ctx, { x, y, r, max, step, label, unit, needles }: Dial, night: number) {
  ctx.fillStyle = "#14171a";
  ctx.beginPath();
  ctx.arc(x, y, r * 1.13, 0, 7);
  ctx.fill();
  const face = ctx.createRadialGradient(x, y - r * 0.4, 0, x, y, r);
  face.addColorStop(0, night > 0.5 ? "#e8d9a8" : "#f4efdf");
  face.addColorStop(1, night > 0.5 ? "#a08a55" : "#d8d1bb");
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fill();
  const spoke = (share: number, from: number, to: number, width: number, color: string) => {
    const a = sweep(share);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * from, y + Math.sin(a) * r * from);
    ctx.lineTo(x + Math.cos(a) * r * to, y + Math.sin(a) * r * to);
    ctx.stroke();
  };
  for (let v = 0; v <= max; v += step / 2) {
    const major = Math.round(v / (step / 2)) % 2 === 0;
    spoke(v / max, major ? 0.8 : 0.87, 0.95, major ? r * 0.03 : r * 0.015, "#1c1f22");
    if (!major) continue;
    const a = sweep(v / max);
    text(ctx, String(v), x + Math.cos(a) * r * 0.63, y + Math.sin(a) * r * 0.63 + r * 0.07, r * 0.19, "#1c1f22", "center", 700);
  }
  text(ctx, label, x, y - r * 0.24, r * 0.15, "#3a3d40", "center");
  text(ctx, unit, x, y + r * 0.72, r * 0.15, "#3a3d40", "center");
  for (const [value, color] of needles) spoke(value / max, -0.16, 0.82, r * 0.045, color);
  ctx.fillStyle = "#17191b";
  ctx.beginPath();
  ctx.arc(x, y, r * 0.1, 0, 7);
  ctx.fill();
}

/** Readings worked out from how the train is moving, for show only. */
function readings(sim: Sim) {
  const braking = sim.notch < 0 ? -sim.notch / -MIN_NOTCH : 0;
  const working = sim.notch > 0 && sim.velocity < 40;
  return {
    /** Brake cylinder pressure in kPa. */
    cylinder: sim.tripped ? 440 : braking * 440,
    /** Main reservoir pressure, which the compressor keeps topping up. */
    reservoir: 800 + 55 * Math.sin(sim.clock * 0.05),
    volts: 1500 - (working ? sim.notch * 14 : 0) + (sim.notch < 0 && sim.velocity > 4 ? 45 : 0) + Math.sin(sim.clock * 1.7) * 5,
    amps: working ? sim.notch * 105 * Math.min(1, 6 / Math.max(sim.velocity, 6) + 0.25) : sim.notch < 0 && sim.velocity > 3 ? sim.notch * 62 : 0,
  };
}

/** Lengths of the driver's upper arms and forearms, and where the shoulders are above the bottom of the chair. */
const ARM = { upper: 0.33, fore: 0.33, out: 0.19, y: 0.955 };
const UPWARDS = new THREE.Vector3(0, 1, 0);

/** Someone in uniform at the controls, seen from behind. */
class Driver {
  readonly root = new THREE.Group();
  private arms: { side: number; upper: THREE.Mesh; fore: THREE.Mesh }[];

  constructor(material: THREE.Material) {
    const add = (geometry: THREE.BufferGeometry) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = -1;
      this.root.add(mesh);
      return mesh;
    };
    add(driverGeometry());
    this.arms = [-1, 1].map((side) => ({
      side,
      upper: add(merge([paint(limb([0, 0, 0], [0, ARM.upper, 0], 0.058, 0.05, 12), 0x1d2947), paint(new THREE.SphereGeometry(0.05, 12, 8).translate(0, ARM.upper, 0), 0x1d2947)])),
      // Sleeve with gold rings, and a white glove
      fore: add(merge([
        paint(limb([0, 0, 0], [0, ARM.fore - 0.03, 0], 0.05, 0.042, 12), 0x1d2947), ...[0.05, 0.07].map((d) => paint(new THREE.CylinderGeometry(0.0445, 0.0455, 0.008, 14).translate(0, ARM.fore - d, 0), 0xd8b04a)),
        paint(new THREE.SphereGeometry(0.043, 12, 8).scale(0.95, 1.35, 0.8).translate(0, ARM.fore + 0.012, 0), 0xf3f4f4),
      ])),
    }));
  }

  /** Puts the left and right hands at two places in the cab. */
  reach(hands: THREE.Vector3[]) {
    this.arms.forEach(({ side, upper, fore }, i) => {
      const shoulder = new THREE.Vector3(side * ARM.out, ARM.y, 0);
      const way = hands[i].clone().sub(this.root.position).sub(shoulder);
      const far = Math.min(way.length(), (ARM.upper + ARM.fore) * 0.985);
      way.normalize();
      // The elbow hangs down and a little outwards
      const along = (ARM.upper ** 2 - ARM.fore ** 2 + far ** 2) / (2 * far);
      const bend = new THREE.Vector3(side * 0.5, -1, 0.1);
      bend.addScaledVector(way, -bend.dot(way)).normalize();
      const elbow = shoulder.clone().addScaledVector(way, along).addScaledVector(bend, Math.sqrt(Math.max(ARM.upper ** 2 - along ** 2, 0)));
      const hand = shoulder.clone().addScaledVector(way, far);
      upper.position.copy(shoulder);
      upper.quaternion.setFromUnitVectors(UPWARDS, elbow.clone().sub(shoulder).normalize());
      fore.position.copy(elbow);
      fore.quaternion.setFromUnitVectors(UPWARDS, hand.sub(elbow).normalize());
    });
  }
}

/** Joins the fixed parts that share a material, so the cab stays quick to draw. */
function flatten(group: THREE.Object3D) {
  const shared = new Map<THREE.Material, THREE.Mesh[]>();
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh)) continue;
    const material = child.material as THREE.Material;
    shared.set(material, [...(shared.get(material) ?? []), child]);
  }
  for (const [material, meshes] of shared) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((mesh) => {
      mesh.updateMatrix();
      return (mesh.geometry as THREE.BufferGeometry).clone().applyMatrix4(mesh.matrix);
    });
    group.remove(...meshes);
    group.add(new THREE.Mesh(mergeGeometries(parts), material));
  }
}

export class Cab {
  root = new THREE.Group();
  private single = new THREE.Group();
  private double = new THREE.Group();
  private lever = new THREE.Group();
  private controller = new THREE.Group();
  private brake = new THREE.Group();
  private fan = new THREE.Group();
  private blades = new THREE.Group();
  private wiper = new THREE.Group();
  private glass: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private rain: Ctx;
  private phase = 0;
  /** Whether anything has landed on the windscreen. */
  private wet = false;
  private angle = -1.25;
  private shell: THREE.MeshStandardMaterial;
  private desk: THREE.MeshStandardMaterial;
  private grip: THREE.MeshStandardMaterial;
  private doorLamp = new THREE.MeshBasicMaterial({ color: 0x2a1c08, fog: false });
  private ats = new Panel(384, 400, 0.25, 0.26);
  private main = new Panel(960, 512, 0.5, 0.267);
  private info = new Panel(768, 512, 0.4, 0.267);
  private theme = THEMES.local;
  private driver: Driver;
  private sinceMain = 1;
  private sinceOther = 1;
  private sinceGlass = 0;

  constructor() {
    const inside = (options: THREE.MeshStandardMaterialParameters) => cityMaterial(options, 0, 0);
    this.shell = inside({ color: 0x59636b, roughness: 0.62, emissive: 0x0e1216, side: THREE.DoubleSide });
    this.desk = inside({ color: 0x2b3036, roughness: 0.7, emissive: 0x090b0e });
    this.grip = inside({ color: 0x1a1c1f, roughness: 0.4 });
    const metal = inside({ color: 0xc8cdd2, roughness: 0.25, metalness: 0.9 });
    const rubber = inside({ color: 0x0c0d0f, roughness: 0.75 });
    const fittings = inside({ vertexColors: true, roughness: 0.5, metalness: 0.15 });
    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    const part = (parent: THREE.Object3D, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) =>
      add(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);
    const { root, shell, desk } = this;

    // Windscreen frame
    for (const [x, w] of [[-1.36, 0.1], [1.36, 0.1], [0.66, 0.06]]) {
      part(root, shell, x, 2.6, -1.5, w, 1.3, 0.1);
      part(root, rubber, x + w / 2, 2.6, -1.47, 0.02, 1.1, 0.03);
      part(root, rubber, x - w / 2, 2.6, -1.47, 0.02, 1.1, 0.03);
    }
    part(root, shell, 0, 3.3, -1.5, 2.8, 0.26, 0.14);
    part(root, shell, 0, 2.05, -1.53, 2.8, 0.14, 0.1);
    part(root, rubber, 0, 2.13, -1.5, 2.66, 0.025, 0.03);

    // Side walls, each with an opening window, then the roof, floor and back wall
    for (const side of [-1, 1]) {
      const x = side * 1.39;
      part(root, shell, x, 1.6, -0.3, 0.05, 1.1, 2.5);
      part(root, shell, x, 3.2, -0.3, 0.05, 0.36, 2.5);
      part(root, shell, x, 2.6, -1.36, 0.05, 0.95, 0.3);
      part(root, shell, x, 2.6, 0.44, 0.05, 0.95, 1);
      part(root, rubber, x - side * 0.03, 2.16, -0.63, 0.02, 0.03, 1.18);
      part(root, rubber, x - side * 0.03, 3.02, -0.63, 0.02, 0.03, 1.18);
      for (const z of [-1.2, -0.62, -0.07]) part(root, z === -0.62 ? metal : rubber, x - side * 0.03, 2.59, z, 0.025, 0.86, 0.03);
      // Cab door with its handle
      part(root, rubber, x - side * 0.03, 2.1, 0.12, 0.008, 2, 0.012);
      part(root, rubber, x - side * 0.03, 2.1, 0.78, 0.008, 2, 0.012);
      part(root, metal, x - side * 0.055, 2.05, 0.24, 0.03, 0.03, 0.14);
      add(root, new THREE.CylinderGeometry(0.014, 0.014, 0.8, 10), metal, x - side * 0.08, 2.35, 0.04);
    }
    part(root, shell, 0, 3.4, -0.3, 2.8, 0.05, 2.5);
    part(root, rubber, 0, 1.06, -0.3, 2.8, 0.04, 2.5);
    this.buildBack(part, add, fittings, metal);
    this.buildNotices(add, inside, rubber);
    const lamp = part(root, new THREE.MeshBasicMaterial({ color: 0x55534c, fog: false }), 0.1, 3.365, -0.4, 0.9, 0.02, 0.16);
    lamp.name = "ceiling light";

    // Desk: a flat top, a raised panel for the instruments and a hood that keeps the sun off them
    part(root, desk, 0, 1.94, -1.1, 2.76, 0.06, 0.8);
    part(root, shell, 0, 1.5, -0.78, 2.76, 0.84, 0.05);
    part(root, metal, 0, 1.955, -0.695, 2.76, 0.02, 0.012);
    const panel = new THREE.Group();
    panel.position.set(-0.3, 2.125, -1.37);
    panel.rotation.x = -0.2;
    root.add(panel);
    part(panel, desk, 0, 0, -0.05, 1.86, 0.31, 0.09);
    part(panel, desk, 0, 0.165, 0, 1.9, 0.025, 0.2);
    for (const x of [-0.94, 0.94]) part(panel, desk, x, 0.03, -0.01, 0.022, 0.29, 0.17);
    const screens: [Panel, number, number, number][] = [[this.ats, -0.76, 0.25, 0.26], [this.main, -0.05, 0.5, 0.267], [this.info, 0.56, 0.4, 0.267]];
    for (const [screen, x, w, h] of screens) {
      part(panel, rubber, x, 0, -0.004, w + 0.03, h + 0.024, 0.014);
      screen.mesh.position.set(x, 0, 0.0045);
      panel.add(screen.mesh);
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        add(panel, new THREE.CylinderGeometry(0.004, 0.004, 0.004, 8).rotateX(Math.PI / 2), metal, x + dx * (w / 2 + 0.009), dy * (h / 2 + 0.006), 0.004);
      }
    }
    // Amber lamp that lights once every door is shut
    part(panel, rubber, 0.275, 0.095, 0, 0.05, 0.05, 0.016);
    part(panel, this.doorLamp, 0.275, 0.095, 0.009, 0.036, 0.036, 0.004);
    const doorPlate = canvasTexture(64, 32, (ctx) => {
      ctx.fillStyle = "#e9e6dc";
      ctx.fillRect(0, 0, 64, 32);
      text(ctx, "戸閉", 32, 24, 22, "#16181a", "center");
    });
    add(panel, new THREE.PlaneGeometry(0.044, 0.022), inside({ map: doorPlate }), 0.275, 0.052, 0.006);
    add(root, this.switchgear(), fittings);
    this.buildHandles(part, add, metal, rubber);

    // Vintage cabs cool the driver with a small fan
    this.fan.position.set(0.98, 3.12, -1.22);
    add(this.fan, new THREE.CylinderGeometry(0.018, 0.018, 0.14, 8), metal, 0, 0.12, 0);
    for (const r of [0.13, 0.09, 0.045]) add(this.fan, new THREE.TorusGeometry(r, 0.0035, 5, 28), metal, 0, 0, 0.05);
    for (let i = 0; i < 8; i++) add(this.fan, new THREE.BoxGeometry(0.26, 0.003, 0.003).rotateZ((i * Math.PI) / 8), metal, 0, 0, 0.05);
    for (let i = 0; i < 4; i++) {
      add(this.blades, new THREE.BoxGeometry(0.05, 0.1, 0.004).rotateY(0.4).translate(0, 0.06, 0).rotateZ((i * Math.PI) / 2), this.grip);
    }
    this.fan.add(this.blades);
    this.fan.rotation.set(0.2, -0.75, 0);
    root.add(this.fan);

    const canvas = document.createElement("canvas");
    canvas.width = GLASS_WIDTH;
    canvas.height = GLASS_HEIGHT;
    this.rain = canvas.getContext("2d")!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    this.glass = new THREE.Mesh(
      new THREE.PlaneGeometry(2.64, 1.1),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, fog: false }),
    );
    this.glass.position.set(0, 2.67, -1.53);
    this.glass.visible = false;
    root.add(this.glass);

    this.wiper.position.set((PIVOT.x / GLASS_WIDTH - 0.5) * 2.64, 2.67 + (0.5 - PIVOT.y / GLASS_HEIGHT) * 1.1, -1.56);
    part(this.wiper, rubber, 0, 0.4, 0, 0.018, 0.84, 0.018);
    this.wiper.rotation.z = -this.angle;
    root.add(this.wiper);
    this.driver = new Driver(fittings);
    root.add(this.driver.root);
    // Nothing solid is ever in front of the cab, and it hides a lot of the view
    root.traverse((o) => { if (o instanceof THREE.Mesh && !(o.material as THREE.Material).transparent) o.renderOrder = -1; });
    for (const group of [root, panel, this.fan, this.blades, this.single, ...this.double.children]) flatten(group);
  }

  /** The wall behind the driver, with a view into the passenger car. */
  private buildBack(
    part: (parent: THREE.Object3D, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => THREE.Mesh,
    add: (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x?: number, y?: number, z?: number) => THREE.Mesh,
    fittings: THREE.Material, metal: THREE.Material,
  ) {
    const { root, shell } = this;
    part(root, shell, 0, 2.2, 0.97, 2.8, 2.4, 0.05);
    const saloon = canvasTexture(256, 256, (ctx) => {
      ctx.fillStyle = "#c9c2ae";
      ctx.fillRect(0, 0, 256, 256);
      const quad = (color: string, ...points: [number, number][]) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        points.forEach(([x, y]) => ctx.lineTo(x, y));
        ctx.fill();
      };
      quad("#8d8a80", [0, 256], [256, 256], [150, 150], [106, 150]);
      quad("#eeeade", [0, 0], [256, 0], [150, 96], [106, 96]);
      for (const side of [0, 1]) {
        const x = (v: number) => (side ? 256 - v : v);
        quad("#35424d", [x(0), 60], [x(92), 108], [x(92), 128], [x(0), 128]);
        quad("#2d5f78", [x(0), 168], [x(100), 134], [x(100), 150], [x(0), 236]);
      }
      quad("#fffbe8", [96, 0], [122, 0], [126, 92], [118, 92]);
      quad("#fffbe8", [134, 0], [160, 0], [138, 92], [130, 92]);
      ctx.fillStyle = "#565b5e";
      ctx.fillRect(112, 100, 32, 50);
    });
    const window = new THREE.MeshBasicMaterial({ map: saloon, color: 0x8a8a8a, fog: false });
    for (const [x, w] of [[-0.85, 0.62], [0.05, 0.5], [0.9, 0.62]]) {
      add(root, new THREE.PlaneGeometry(w, 0.72), window, x, 2.62, 0.94).rotation.y = Math.PI;
      for (const y of [2.25, 2.99]) part(root, metal, x, y, 0.935, w + 0.04, 0.02, 0.02);
      for (const dx of [-0.5, 0.5]) part(root, metal, x + dx * (w + 0.02), 2.62, 0.935, 0.02, 0.76, 0.02);
    }
    add(root, merge([
      // Fire extinguisher, first aid box and coat hook
      tube(0.06, 0.4, 1.22, 1.42, 0.8, 0xc4271b, 16), tube(0.022, 0.08, 1.22, 1.66, 0.8, 0x17181a, 10), block(0.1, 0.02, 0.03, 1.2, 1.7, 0.8, 0x17181a),
      block(0.3, 0.2, 0.1, 0.42, 1.9, 0.9, 0xeeeade), block(0.1, 0.03, 0.105, 0.42, 1.9, 0.899, 0xc4271b), block(0.03, 0.1, 0.105, 0.42, 1.9, 0.899, 0xc4271b),
      block(0.04, 0.05, 0.05, -0.35, 1.95, 0.92, 0xb9bdc1),
    ]), fittings);
  }

  /** Safety notices, vents and panel joints on the walls. */
  private buildNotices(
    add: (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x?: number, y?: number, z?: number) => THREE.Mesh,
    inside: (options: THREE.MeshStandardMaterialParameters) => THREE.MeshStandardMaterial, rubber: THREE.Material,
  ) {
    const { root } = this;
    const notice = (title: string, lines: string[], color: string) => inside({
      map: canvasTexture(256, 320, (ctx) => {
        ctx.fillStyle = "#d9d6ca";
        ctx.fillRect(0, 0, 256, 320);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 256, 74);
        text(ctx, title, 128, 52, 42, "#ffffff", "center", 700);
        lines.forEach((line, i) => text(ctx, line, 22, 122 + i * 46, 28, "#1c1f22"));
      }),
      roughness: 0.5,
    });
    const point = notice("指差確認", ["① 信号よし", "② 時刻よし", "③ 戸閉よし", "④ 出発進行"], "#1f6b45");
    const care = notice("非常時", ["1 非常ブレーキ", "2 無線で連絡", "3 指令の指示", "4 車内放送"], "#a32a1e");
    add(root, new THREE.PlaneGeometry(0.17, 0.21), point, -1.362, 2.72, 0.45).rotation.y = Math.PI / 2;
    add(root, new THREE.PlaneGeometry(0.17, 0.21), care, 1.362, 2.72, 0.45).rotation.y = -Math.PI / 2;
    add(root, new THREE.PlaneGeometry(0.17, 0.21), care, -0.36, 2.72, 0.943).rotation.y = Math.PI;
    for (const side of [-1, 1]) {
      const x = side * 1.362;
      // Vent under each window, and the joints between wall panels
      for (let i = 0; i < 7; i++) add(root, new THREE.BoxGeometry(0.008, 0.008, 0.34), rubber, x, 1.68 + i * 0.026, -0.42);
      for (const z of [-0.72, -0.1]) add(root, new THREE.BoxGeometry(0.004, 0.94, 0.006), rubber, x, 1.62, z);
      add(root, new THREE.BoxGeometry(0.004, 0.006, 1.14), rubber, x, 2.02, -0.6);
    }
  }

  /** Switches, breakers, radio and other fixed equipment. */
  private switchgear() {
    const parts: THREE.BufferGeometry[] = [];
    const caps = [0xe6e3d8, 0x2c3034, 0x2f8f58, 0xe6e3d8, 0xd9a62b, 0x2c3034];
    // Two rows of push buttons along the desk
    for (let i = 0; i < 9; i++) {
      const x = -0.52 + i * 0.075;
      parts.push(block(0.05, 0.012, 0.05, x, 1.974, -1.17, 0x121416), block(0.034, 0.022, 0.034, x, 1.984, -1.17, caps[i % 6]));
    }
    // Toggle switches with small name plates
    for (let i = 0; i < 6; i++) {
      const x = 0.24 + i * 0.07;
      parts.push(block(0.05, 0.004, 0.02, x, 1.972, -0.98, 0xe9e6dc), tube(0.014, 0.012, x, 1.976, -1.02, 0xaeb3b7, 10));
      parts.push(paint(new THREE.CylinderGeometry(0.004, 0.006, 0.04, 8).rotateX(i % 3 ? 0.4 : -0.4).translate(x, 2, -1.02), 0xd3d7da));
    }
    // Emergency stop button on its yellow base
    parts.push(tube(0.042, 0.016, -1.12, 1.976, -0.98, 0xe5b820, 20), tube(0.028, 0.03, -1.12, 1.995, -0.98, 0xc4271b, 20));
    // Key switch
    parts.push(tube(0.022, 0.014, -1.02, 1.976, -0.86, 0xb9bdc1, 16), block(0.006, 0.05, 0.022, -1.02, 2, -0.86, 0xd8dadc));
    // Radio with its handset and coiled lead
    parts.push(block(0.24, 0.15, 0.16, 0.98, 2.045, -1.3, 0x24282c), block(0.13, 0.05, 0.004, 0.94, 2.075, -1.218, 0x79a88c));
    for (let i = 0; i < 4; i++) parts.push(block(0.02, 0.014, 0.008, 0.89 + i * 0.032, 2.02, -1.217, 0xd8d4c6));
    parts.push(block(0.05, 0.035, 0.2, 1.18, 2.0, -1.12, 0x17191b), block(0.055, 0.05, 0.05, 1.18, 2.01, -1.2, 0x17191b), block(0.055, 0.05, 0.05, 1.18, 2.01, -1.04, 0x17191b));
    for (let i = 0; i < 12; i++) parts.push(paint(new THREE.TorusGeometry(0.011, 0.003, 5, 10).rotateY(Math.PI / 2).translate(1.09 + Math.sin(i * 0.5) * 0.02, 1.985, -1.24 + i * 0.016), 0x17191b));
    // Breakers and speaker over the windscreen
    parts.push(block(1.1, 0.16, 0.12, -0.1, 3.27, -1.38, 0x3a4046));
    for (let i = 0; i < 13; i++) parts.push(block(0.045, 0.075, 0.012, -0.58 + i * 0.066, 3.27, -1.315, 0x16181a), block(0.02, 0.026, 0.02, -0.58 + i * 0.066, i % 5 ? 3.284 : 3.256, -1.308, i % 5 ? 0xd8d4c6 : 0xc4271b));
    for (let i = 0; i < 6; i++) parts.push(block(0.13, 0.006, 0.006, 0.36, 3.22 + i * 0.02, -1.318, 0x0d0e10));
    // Folded sun blind above the driver, then pipes down the corner
    parts.push(block(0.72, 0.05, 0.03, -0.98 + 0.36, 3.16, -1.4, 0x20252a));
    for (const [x, r] of [[-1.31, 0.016], [-1.27, 0.011], [1.31, 0.016]]) parts.push(tube(r, 2.2, x, 2.2, 0.88, 0x9aa1a6, 10));
    // Working timetable holder and a pair of white gloves on the far desk
    parts.push(block(0.09, 0.012, 0.13, 0.62, 1.976, -0.86, 0xb9b7ae), block(0.09, 0.012, 0.13, 0.67, 1.986, -0.84, 0xc4c2b9));
    parts.push(block(0.2, 0.05, 0.27, 0.93, 1.99, -0.92, 0x2f2620), block(0.03, 0.008, 0.05, 0.93, 2.02, -0.8, 0xc9a24a));
    return merge(parts);
  }

  private buildHandles(
    part: (parent: THREE.Object3D, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => THREE.Mesh,
    add: (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x?: number, y?: number, z?: number) => THREE.Mesh,
    metal: THREE.Material, rubber: THREE.Material,
  ) {
    // One T-shaped lever: pull for power, push for the brakes
    this.single.position.set(-0.72, 1.97, -1.04);
    part(this.single, this.desk, 0, 0.02, 0, 0.2, 0.05, 0.3);
    part(this.single, rubber, 0, 0.046, 0, 0.022, 0.004, 0.24);
    const scale = canvasTexture(64, 256, (ctx) => {
      ctx.fillStyle = "#0e1013";
      ctx.fillRect(0, 0, 64, 256);
      for (let n = MIN_NOTCH; n <= MAX_NOTCH; n++) {
        text(ctx, notchLabel(n), 32, 24 + ((n - MIN_NOTCH) / (MAX_NOTCH - MIN_NOTCH)) * 224, 21, n > 0 ? "#7fd6a2" : n < 0 ? "#ffb089" : "#f2efe6", "center", 700);
      }
    });
    add(this.single, new THREE.PlaneGeometry(0.05, 0.24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: scale, color: 0x999999, fog: false }), 0.055, 0.0465, 0);
    this.lever.position.y = 0.02;
    add(this.lever, new THREE.CylinderGeometry(0.011, 0.014, 0.13, 12), metal, 0, 0.075, 0);
    add(this.lever, new THREE.CapsuleGeometry(0.021, 0.13, 6, 16).rotateZ(Math.PI / 2), this.grip, 0, 0.15, 0);
    part(this.lever, metal, 0, 0.128, 0, 0.05, 0.012, 0.024);
    this.single.add(this.lever);
    this.root.add(this.single);

    // Older trains have a turning controller on the left and a brake valve on the right
    const drum = (group: THREE.Group, x: number, reach: number) => {
      const base = new THREE.Group();
      base.position.set(x, 1.97, -1.03);
      add(base, new THREE.CylinderGeometry(0.075, 0.085, 0.07, 28), this.desk, 0, 0.03, 0);
      add(base, new THREE.CylinderGeometry(0.066, 0.066, 0.006, 28), metal, 0, 0.068, 0);
      for (let i = 0; i < 7; i++) part(base, rubber, Math.sin(i * 0.42 - 1.2) * 0.055, 0.072, -Math.cos(i * 0.42 - 1.2) * 0.055, 0.004, 0.003, 0.012);
      group.position.y = 0.085;
      add(group, new THREE.CylinderGeometry(0.02, 0.024, 0.04, 16), metal);
      part(group, metal, 0, 0.012, -reach / 2, 0.022, 0.014, reach);
      add(group, new THREE.CapsuleGeometry(0.017, 0.055, 6, 14), this.grip, 0, 0.055, -reach);
      base.add(group);
      this.double.add(base);
    };
    drum(this.controller, -0.72, 0.1);
    drum(this.brake, 0.06, 0.12);
    this.root.add(this.double);
  }

  /** Fits out the cab to match the train. */
  setTrain(id: TrainId) {
    const theme = (this.theme = THEMES[id]);
    for (const key of ["shell", "desk", "grip"] as const) this[key].color.setHex(theme[key]);
    this.single.visible = !theme.dials;
    this.double.visible = theme.dials;
    this.fan.visible = id === "railcar";
    this.sinceMain = this.sinceOther = 1;
    // Engine drivers sit further over, to see past the boiler
    const { lateral, height } = FLEET[id].seat ?? { lateral: 0, height: 0 };
    this.driver.root.position.set(-0.35 + lateral * 0.7, 1.38 + height * 0.5, -0.42);
  }

  /** Shows the driver when looking on from behind, rather than through their eyes. */
  set manned(shown: boolean) {
    this.driver.root.visible = shown;
  }

  /** Where something fixed to one of the handles is in the cab. */
  private held(handle: THREE.Object3D, x: number, y: number, z: number) {
    const point = new THREE.Vector3(x, y, z);
    for (let o: THREE.Object3D = handle; o !== this.root; o = o.parent!) {
      o.updateMatrix();
      point.applyMatrix4(o.matrix);
    }
    return point;
  }

  /** Moves the handles and redraws the instruments. */
  update(sim: Sim, dt: number, night: number, automatic: boolean) {
    const ease = Math.min(1, dt * 12);
    const towards = (group: THREE.Group, axis: "x" | "y", value: number) => { group.rotation[axis] += (value - group.rotation[axis]) * ease; };
    towards(this.lever, "x", sim.notch * 0.1);
    towards(this.controller, "y", 1.1 - Math.max(sim.notch, 0) * 0.42);
    towards(this.brake, "y", 1.0 + Math.min(sim.notch, 0) * 0.34);
    this.blades.rotation.z += dt * 21;
    if (this.driver.root.visible) {
      this.driver.reach(this.theme.dials
        ? [this.held(this.controller, 0, 0.09, -0.1), this.driver.root.position.x < -0.5 ? new THREE.Vector3(-0.42, 2.02, -0.92) : this.held(this.brake, 0, 0.09, -0.12)]
        : [this.held(this.lever, 0, 0.18, 0.01), new THREE.Vector3(0.02, 2.02, -0.88)]);
    }
    this.doorLamp.color.setHex(sim.doorsOpen ? 0x2a1c08 : 0xffa928);

    this.sinceMain += dt;
    this.sinceOther += dt;
    if (this.sinceMain > REDRAW.main) {
      this.sinceMain = 0;
      this.main.draw((ctx, w, h) => (this.theme.dials ? this.drawDials(ctx, w, h, sim, night) : drawSpeed(ctx, w, h, sim, automatic)));
    }
    if (this.sinceOther > REDRAW.others) {
      this.sinceOther = 0;
      const { theme: { dials }, info, ats } = this;
      const { nextSignal: signal, service, stops, current, target, doorsOpen } = sim;
      ats.draw((ctx, w, h) => drawAts(ctx, w, h, sim, automatic), [warned(sim), sim.tripped, signal?.aspect, signal && Math.ceil(signal.distance / 10), automatic]);
      const { volts, amps } = readings(sim);
      const trip = [dials, service.route, service.back, service.train, stops, target, clockText(sim.dueAt)];
      if (dials) info.draw((ctx, w, h) => drawTimetable(ctx, w, h, sim, night), [...trip, current, night > 0.5]);
      else info.draw((ctx, w, h) => drawInfo(ctx, w, h, sim), [...trip, clockText(sim.clock), Math.round(sim.distanceToStop), doorsOpen, Math.round(volts), Math.round(amps), amps < 0]);
    }
  }

  private drawDials(ctx: Ctx, w: number, h: number, sim: Sim, night: number) {
    ctx.fillStyle = `#${this.desk.color.getHexString()}`;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    const { cylinder, reservoir, amps } = readings(sim);
    drawDial(ctx, { x: 480, y: 262, r: 205, max: TOP_SPEED, step: 20, label: "速度計", unit: "km/h", needles: [[sim.kmh, "#b3261a"]] }, night);
    drawDial(ctx, { x: 140, y: 300, r: 108, max: 1000, step: 200, label: "圧力", unit: "kPa", needles: [[reservoir, "#b3261a"], [cylinder, "#17191b"]] }, night);
    const { engine } = sim.train;
    // Steam pressure sinks a little while the engine works hard, and a diesel engine never quite stops turning
    const right = engine === "steam" ? { max: 2000, step: 400, label: "蒸気圧", unit: "kPa", value: 1520 - Math.max(sim.notch, 0) * 45 + 20 * Math.sin(sim.clock * 0.2) }
      : engine === "diesel" ? { max: 2500, step: 500, label: "回転数", unit: "rpm", value: 640 + Math.max(sim.notch, 0) * 310 + 12 * Math.sin(sim.clock * 5) }
        : { max: 600, step: 100, label: "電流", unit: "A", value: Math.abs(amps) };
    drawDial(ctx, { x: 820, y: 300, r: 108, max: right.max, step: right.step, label: right.label, unit: right.unit, needles: [[right.value, "#17191b"]] }, night);
    for (const [x, name] of [[140, "ブレーキ"], [820, engine === "steam" ? "ボイラー" : engine === "diesel" ? "機関" : "主電動機"]] as const) {
      ctx.fillStyle = "#e9e6dc";
      ctx.fillRect(x - 78, 104, 156, 42);
      text(ctx, name, x, 135, 28, "#17191b", "center");
    }
    text(ctx, `制限 ${sim.limit}`, 480, 402, 26, "#8c2018", "center", 700);
  }

  clearGlass() {
    this.rain.clearRect(0, 0, GLASS_WIDTH, GLASS_HEIGHT);
    this.glass.material.map!.needsUpdate = true;
    // There is nothing to draw until the first drop lands
    this.glass.visible = this.wet = false;
    this.phase = 0;
    this.angle = -1.25;
    this.wiper.rotation.z = -this.angle;
  }

  /** Adds drops or melting snowflakes to the windscreen, as many as are falling, and sweeps them away with the wiper. */
  updateGlass(dt: number, speed: number, falling: number, snow = false) {
    const ctx = this.rain;
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = `rgba(0,0,0,${Math.min(dt * 0.22, 0.05)})`;
    ctx.fillRect(0, 0, GLASS_WIDTH, GLASS_HEIGHT);
    ctx.globalCompositeOperation = "source-over";
    const drops = falling ? Math.floor(dt * falling * (120 + speed * 14) * (snow ? 0.45 : 1) + Math.random()) : 0;
    if (drops) this.wet = true;
    for (let i = 0; i < drops; i++) {
      const x = Math.random() * GLASS_WIDTH;
      const y = Math.random() * GLASS_HEIGHT;
      const r = (0.8 + Math.random() ** 3 * 4) * (snow ? 1.25 : 1);
      const g = ctx.createRadialGradient(x - r * 0.3, y + r * 0.4, 0, x, y, r);
      g.addColorStop(0, snow ? "rgba(240,244,250,0.6)" : "rgba(225,232,245,0.5)");
      g.addColorStop(0.6, snow ? "rgba(225,232,242,0.35)" : "rgba(150,165,190,0.2)");
      g.addColorStop(1, snow ? "rgba(225,232,242,0)" : "rgba(10,14,22,0.35)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.85, r * 1.1, 0, 0, 7);
      ctx.fill();
    }

    this.phase = (this.phase + dt / 1.5) % 1;
    const previous = this.angle;
    this.angle = -1.25 * Math.cos(this.phase * Math.PI * 2);
    this.wiper.rotation.z = -this.angle;
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.moveTo(PIVOT.x, PIVOT.y);
    const [from, to] = [Math.min(previous, this.angle) - 0.02, Math.max(previous, this.angle) + 0.02];
    ctx.arc(PIVOT.x, PIVOT.y, WIPER_REACH, from - Math.PI / 2, to - Math.PI / 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    this.sinceGlass += dt;
    if (this.sinceGlass <= REDRAW.glass) return;
    this.sinceGlass = 0;
    this.glass.visible = this.wet;
    this.glass.material.map!.needsUpdate = true;
  }
}

/** Speedometer screen, with the speed the safety system allows marked round the edge. */
function drawSpeed(ctx: Ctx, w: number, h: number, sim: Sim, automatic: boolean) {
  ctx.fillStyle = "#04070a";
  ctx.fillRect(0, 0, w, h);
  const [x, y, r] = [w / 2, 270, 212];
  const ring = (from: number, to: number, radius: number, width: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(x, y, radius, sweep(from / TOP_SPEED), sweep(to / TOP_SPEED));
    ctx.stroke();
  };
  ring(0, TOP_SPEED, r + 10, 3, "#3b4650");
  ring(0, sim.limit, r, 13, "#1f9d63");
  ring(sim.limit, TOP_SPEED, r, 13, "#7c1f1a");
  for (let v = 0; v <= TOP_SPEED; v += 5) {
    const a = sweep(v / TOP_SPEED);
    const major = v % 20 === 0;
    ctx.strokeStyle = "#e8edf0";
    ctx.lineWidth = major ? 5 : 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r - 12), y + Math.sin(a) * (r - 12));
    ctx.lineTo(x + Math.cos(a) * (r - (major ? 38 : v % 10 ? 22 : 30)), y + Math.sin(a) * (r - (major ? 38 : v % 10 ? 22 : 30)));
    ctx.stroke();
    if (major) text(ctx, String(v), x + Math.cos(a) * (r - 66), y + Math.sin(a) * (r - 66) + 12, 34, "#e8edf0", "center", 700);
  }
  // Pointer for the permitted speed
  const limit = sweep(sim.limit / TOP_SPEED);
  ctx.save();
  ctx.translate(x + Math.cos(limit) * (r + 12), y + Math.sin(limit) * (r + 12));
  ctx.rotate(limit);
  ctx.fillStyle = "#ffcf3a";
  ctx.beginPath();
  ctx.moveTo(-8, 0);
  ctx.lineTo(18, -13);
  ctx.lineTo(18, 13);
  ctx.fill();
  ctx.restore();

  const over = sim.kmh > sim.limit + 3;
  const needle = sweep(sim.kmh / TOP_SPEED);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(needle);
  ctx.fillStyle = over ? "#ff5a47" : "#ff9a3d";
  ctx.beginPath();
  ctx.moveTo(56, -8);
  ctx.lineTo(r - 18, -2.5);
  ctx.lineTo(r - 18, 2.5);
  ctx.lineTo(56, 8);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#0d141a";
  ctx.beginPath();
  ctx.arc(x, y, 62, 0, 7);
  ctx.fill();
  text(ctx, String(Math.round(sim.kmh)), x, y + 21, 62, over ? "#ff6a58" : "#ffffff", "center", 700);
  text(ctx, "km/h", x, y + 104, 24, "#93a1ab", "center");
  text(ctx, automatic ? "自動運転" : "手動運転", x, y + 150, 26, automatic ? "#6fc3ff" : "#93a1ab", "center");

  // Air pressure on the left
  const { cylinder, reservoir } = readings(sim);
  for (const [bx, name, value, max, color] of [[54, "BC", cylinder, 500, "#ffb545"], [146, "MR", reservoir, 1000, "#56d7c4"]] as const) {
    ctx.fillStyle = "#111a21";
    ctx.fillRect(bx, 96, 46, 300);
    ctx.fillStyle = color;
    ctx.fillRect(bx, 396 - (value / max) * 300, 46, (value / max) * 300);
    ctx.fillStyle = "#04070a";
    for (let i = 1; i < 10; i++) ctx.fillRect(bx, 96 + i * 30, 46, 2);
    text(ctx, name, bx + 23, 78, 26, "#c9d3da", "center", 700);
    text(ctx, String(Math.round(value / 5) * 5), bx + 23, 434, 26, "#ffffff", "center", 700);
  }
  text(ctx, "kPa", 123, 474, 22, "#93a1ab", "center");

  // Handle position on the right
  for (let n = MAX_NOTCH, row = 0; n >= MIN_NOTCH; n--, row++) {
    const lit = n === sim.notch;
    ctx.fillStyle = lit ? (n > 0 ? "#2fbf78" : n < 0 ? (n === MIN_NOTCH ? "#ff3b2b" : "#ff8a3d") : "#e8edf0") : "#111a21";
    ctx.fillRect(816, 34 + row * 40, 104, 35);
    text(ctx, notchLabel(n), 868, 61 + row * 40, 26, lit ? "#071015" : "#6d7b86", "center", 700);
  }
}

/** Whether the lamp that says to slow down is lit, which it is on and off. */
const warned = (sim: Sim) => !sim.doorsOpen && sim.clock % 1 < 0.6 && (sim.suggestedBrake() > 0 || sim.kmh > sim.limit + 1);

/** Indicator lamps for the automatic train stop. */
function drawAts(ctx: Ctx, w: number, h: number, sim: Sim, automatic: boolean) {
  ctx.fillStyle = "#1a1e22";
  ctx.fillRect(0, 0, w, h);
  const signal = sim.nextSignal;
  const lamps: [label: string, on: boolean, color: string][] = [
    ["P電源", true, "#46e08c"], ["ATS-P", true, "#46e08c"],
    ["パターン接近", warned(sim), "#ffb52e"], ["ブレーキ動作", sim.tripped, "#ff4a38"],
    ["停止信号", signal?.aspect === "red", "#ff4a38"], ["注意信号", signal?.aspect === "yellow", "#ffb52e"],
    ["自動運転", automatic, "#63bcff"], ["故障", false, "#ff4a38"],
  ];
  text(ctx, "ATS 表示器", w / 2, 38, 26, "#d9dde0", "center");
  lamps.forEach(([label, on, color], i) => {
    const [x, y] = [14 + (i % 2) * 181, 54 + Math.floor(i / 2) * 63];
    ctx.fillStyle = "#050607";
    ctx.fillRect(x, y, 175, 56);
    ctx.fillStyle = on ? color : "#23282d";
    ctx.fillRect(x + 4, y + 4, 167, 48);
    if (on) {
      const g = ctx.createRadialGradient(x + 87, y + 28, 0, x + 87, y + 28, 90);
      g.addColorStop(0, "rgba(255,255,255,0.45)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x + 4, y + 4, 167, 48);
    }
    text(ctx, label, x + 87, y + 37, label.length > 5 ? 24 : 27, on ? "#0b0d0f" : "#7c868e", "center", 700);
  });
  // Distance and aspect of the next signal
  ctx.fillStyle = "#050607";
  ctx.fillRect(14, 312, 356, 74);
  text(ctx, "信号まで", 28, 358, 24, "#93a1ab");
  text(ctx, signal ? `${Math.ceil(signal.distance / 10) * 10}` : "----", 300, 368, 52, "#ff7a3a", "right", 700);
  text(ctx, "m", 312, 366, 28, "#ff7a3a");
}

/** Train information screen. */
function drawInfo(ctx: Ctx, w: number, h: number, sim: Sim) {
  const { stations } = sim.route.data;
  const last = stations[sim.stops[sim.stops.length - 1]];
  const next = sim.target === undefined ? undefined : stations[sim.target];
  ctx.fillStyle = "#071521";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#14507a";
  ctx.fillRect(0, 0, w, 58);
  text(ctx, "運転情報", 18, 41, 32, "#ffffff", "left", 700);
  text(ctx, clockText(sim.clock), w - 18, 42, 34, "#ffffff", "right", 700);

  text(ctx, "種別", 18, 102, 24, "#7fb2d1");
  text(ctx, sim.train.kanji, 86, 104, 32, "#ffb545", "left", 700);
  text(ctx, "行先", 390, 102, 24, "#7fb2d1");
  text(ctx, last.kanji, 458, 104, 32, "#ffffff", "left", 700);
  ctx.fillStyle = "#0d2436";
  ctx.fillRect(14, 122, w - 28, 118);
  text(ctx, next ? "次駅" : "終点", 30, 160, 24, "#7fb2d1");
  text(ctx, (next ?? last).kanji, 30, 218, 54, "#ffffff", "left", 700);
  text(ctx, (next ?? last).name, 296, 212, 30, "#b9d4e4");
  text(ctx, "着", w - 208, 160, 24, "#7fb2d1");
  text(ctx, next ? clockText(sim.dueAt) : "--:--:--", w - 30, 162, 32, "#7be3a4", "right", 700);
  text(ctx, next ? `${Math.max(Math.round(sim.distanceToStop), 0)} m` : "0 m", w - 30, 216, 36, "#ffb545", "right", 700);

  // One box for each car, with its doors
  const cars = Math.round(sim.train.length / 20);
  const width = (w - 60) / cars;
  for (let i = 0; i < cars; i++) {
    const x = 30 + i * width;
    ctx.fillStyle = "#1c4a68";
    ctx.beginPath();
    ctx.roundRect(x, 262, width - 10, 72, [i ? 6 : 26, i === cars - 1 ? 26 : 6, 4, 4]);
    ctx.fill();
    text(ctx, `${i + 1}`, x + (width - 10) / 2, 292, 24, "#cfe4f0", "center", 700);
    for (let d = 0; d < 4; d++) {
      ctx.fillStyle = sim.doorsOpen ? "#ff5a47" : "#2fbf78";
      ctx.fillRect(x + 22 + (d * (width - 60)) / 3.2, 304, 22, 22);
    }
  }
  text(ctx, sim.doorsOpen ? "ドア 開" : "ドア 全閉", 30, 372, 26, sim.doorsOpen ? "#ff8a7a" : "#7be3a4", "left", 700);
  const { volts, amps } = readings(sim);
  text(ctx, "架線電圧", 220, 372, 24, "#7fb2d1");
  text(ctx, `${Math.round(volts)} V`, 446, 373, 28, "#ffffff", "right", 700);
  text(ctx, "電流", 496, 372, 24, "#7fb2d1");
  text(ctx, `${Math.round(amps)} A`, w - 30, 373, 28, amps < 0 ? "#7be3a4" : "#ffffff", "right", 700);

  const keys = ["運転", "車両", "空調", "放送", "故障", "設定"];
  keys.forEach((key, i) => {
    const x = 14 + i * ((w - 28) / keys.length);
    ctx.fillStyle = i ? "#17374d" : "#2f7fae";
    ctx.fillRect(x, 408, (w - 28) / keys.length - 8, 82);
    text(ctx, key, x + (w - 28) / keys.length / 2 - 4, 460, 30, "#ffffff", "center");
  });
}

/** Paper timetable in a lit holder. */
function drawTimetable(ctx: Ctx, w: number, h: number, sim: Sim, night: number) {
  const { stations, kanji } = sim.route.data;
  ctx.fillStyle = "#2a2f33";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = night > 0.5 ? "#c9b98a" : "#efe8d2";
  ctx.fillRect(22, 18, w - 44, h - 36);
  text(ctx, `${kanji}　${sim.train.kanji}`, 44, 62, 34, "#1c1f22", "left", 700);
  text(ctx, "運転時刻表", w - 44, 60, 28, "#5a5347", "right");
  ctx.fillStyle = "#1c1f22";
  ctx.fillRect(40, 78, w - 80, 3);
  const row = Math.min(400 / sim.stops.length, 62);
  sim.stops.forEach((stop, i) => {
    const y = 118 + i * row;
    const next = stop === sim.target;
    if (next) {
      ctx.fillStyle = "rgba(190,40,28,0.16)";
      ctx.fillRect(40, y - row * 0.68, w - 80, row * 0.96);
    }
    const done = !next && stop <= sim.current;
    const color = done ? "#9a917c" : "#1c1f22";
    const size = Math.min(row * 0.68, 36);
    text(ctx, next ? "▶" : done ? "✓" : "", 48, y, size * 0.8, "#b3261a");
    text(ctx, stations[stop].kanji, 100, y, size, color, "left", 700);
    text(ctx, stations[stop].name, 330, y, size * 0.78, color);
    if (next) text(ctx, clockText(sim.dueAt), w - 48, y, size, "#b3261a", "right", 700);
  });
}
