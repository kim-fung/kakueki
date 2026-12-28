import * as THREE from "three";
import type { TrainId } from "./fleet.ts";
import type { Route } from "./track.ts";
import { carFront, carSide, canvasTexture, type Livery } from "./textures.ts";
import { block, cityMaterial, merge, paint, tube } from "./models.ts";

interface CarPlan {
  length: number;
  /** Which side texture to use, or the plain body colour. */
  side: "coach" | "engine";
  pantographs?: number[];
}

interface Look {
  livery: Livery;
  engine?: Livery;
  cars: CarPlan[];
  /** Body colour used for noses, roofs and other shaped parts. */
  roof: number;
  metal: number;
  /** Length of a streamlined nose at each end of the train. */
  nose?: number;
  headlamps: [x: number, y: number, r: number][];
  cab: { shell: number; desk: number; grip: number };
}

const LOOKS: Record<TrainId, Look> = {
  local: {
    livery: { body: "#c4c9cd", stripes: [[8, 20, "#e4573d"], [146, 16, "#e4573d"]], ribs: true, doors: [2.5, 7.5, 12.5, 17.5], windows: "wide", label: "各駅停車", mask: "#0f1318" },
    cars: [{ length: 20, side: "coach" }, { length: 20, side: "coach", pantographs: [-8] }, { length: 20, side: "coach" }],
    roof: 0x9da2a6, metal: 0.55, headlamps: [[-0.93, 1.52, 0], [0.93, 1.52, 0]],
    cab: { shell: 0x59636b, desk: 0x2b3036, grip: 0xc8412a },
  },
  express: {
    livery: { body: "#f1f0ea", stripes: [[0, 26, "#1d3f7a"], [152, 40, "#1d3f7a"], [196, 7, "#e0a33a"]], doors: [4, 16], windows: "band", label: "急行", mask: "#10161e" },
    cars: [{ length: 20, side: "coach" }, { length: 20, side: "coach", pantographs: [-8, 8] }, { length: 20, side: "coach" }],
    roof: 0x7e8790, metal: 0.2, nose: 2.7, headlamps: [[-0.72, 1.62, 0], [0.72, 1.62, 0]],
    cab: { shell: 0x3f4a5c, desk: 0x1e2530, grip: 0xe0a33a },
  },
  vintage: {
    livery: { body: "#efe0b8", stripes: [[0, 14, "#5d2a22"], [140, 116, "#5d2a22"], [134, 6, "#d8b257"]], rivets: true, doors: [3, 10, 17], windows: "small", label: "普通", mask: "#1c2126", vintage: true },
    cars: [{ length: 20, side: "coach", pantographs: [-6] }, { length: 20, side: "coach" }],
    roof: 0x4e5455, metal: 0.05, headlamps: [[0, 3.55, 0.17]],
    cab: { shell: 0x7f9a80, desk: 0x5a3a24, grip: 0xc99a3c },
  },
  sleeper: {
    livery: { body: "#1f3b70", stripes: [[20, 6, "#e9e4d2"], [150, 6, "#e9e4d2"], [236, 6, "#e9e4d2"]], doors: [2, 18], windows: "berths", label: "寝台特急", mask: "#141a22" },
    engine: { body: "#23477f", stripes: [[196, 34, "#e9dfc0"]], doors: [], windows: "engine", label: "すばる", mask: "#141a22", front: "#e9dfc0" },
    cars: [{ length: 17, side: "engine", pantographs: [-5.6, 5.6] }, { length: 20, side: "coach" }, { length: 20, side: "coach" }, { length: 20, side: "coach" }],
    roof: 0x5c656d, metal: 0.12, headlamps: [[-0.42, 3.42, 0.14], [0.42, 3.42, 0.14]],
    cab: { shell: 0x6f8794, desk: 0x2c3a44, grip: 0x1b1d20 },
  },
};

/** Cross-section of the car body: straight sides with a curved roof. */
const outline: [number, number][] = [[1.4, 1], [1.4, 3.2]];
for (let i = 1; i < 10; i++) {
  const angle = (Math.PI * i) / 10;
  outline.push([Math.sign(Math.cos(angle)) * 1.4 * Math.abs(Math.cos(angle)) ** 0.55, 3.2 + 0.55 * Math.sin(angle) ** 0.8]);
}
outline.push([-1.4, 3.2], [-1.4, 1]);

function roofGeometry(half: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  outline.slice(1, -1).forEach(([x, y], i, all) => {
    positions.push(x, y, -half, x, y, half);
    if (i < all.length - 1) {
      const n = i * 2;
      indices.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function endGeometry() {
  const g = new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))));
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, (position.getX(i) + 1.4) / 2.8, (position.getY(i) - 1) / 2.75);
  return g;
}

/** Streamlined nose that narrows and drops towards -z, with a wraparound windscreen. */
function noseGeometry(length: number) {
  const positions: number[] = [];
  const colors: number[] = [];
  const steps = 9;
  const point = ([x, y]: [number, number], t: number) => {
    const lower = 1 - 0.56 * t ** 1.7;
    const narrow = 1 - 0.24 * t ** 2.2;
    return [x * narrow, 1 + (y - 1) * lower - 0.12 * t * t, -length * Math.sin((t * Math.PI) / 2) ** 0.9];
  };
  const push = (color: THREE.Color, ...points: number[][]) => {
    for (const p of points) {
      positions.push(...p);
      colors.push(color.r, color.g, color.b);
    }
  };
  const [white, navy, glass, gold] = [0xf1f0ea, 0x1d3f7a, 0x0e141b, 0xe0a33a].map((c) => new THREE.Color(c));
  for (let k = 0; k < steps; k++) {
    const [t0, t1] = [k / steps, (k + 1) / steps];
    for (let i = 0; i < outline.length - 1; i++) {
      const [a, b] = [outline[i], outline[i + 1]];
      const height = (a[1] + b[1]) / 2;
      if (height < 2.2) {
        // Carry the painted bands of the side round the front
        const levels: [number, THREE.Color][] = [[1, navy], [1.52, gold], [1.6, navy], [1.95, white], [3.2, white]];
        const flip = a[1] > b[1];
        for (let n = 0; n < levels.length - 1; n++) {
          const [low, high] = [levels[n][0], levels[n + 1][0]];
          const [p, q] = flip ? [[a[0], high], [a[0], low]] : [[a[0], low], [a[0], high]];
          const quad = [point(p as [number, number], t0), point(q as [number, number], t0), point(p as [number, number], t1), point(q as [number, number], t1)];
          push(levels[n][1], quad[0], quad[1], quad[2], quad[1], quad[3], quad[2]);
        }
        continue;
      }
      const color = k >= 2 && k <= 6 ? glass : white;
      const quad = [point(a, t0), point(b, t0), point(a, t1), point(b, t1)];
      push(color, quad[0], quad[1], quad[2], quad[1], quad[3], quad[2]);
    }
  }
  const tip = outline.map((p) => point(p, 1));
  const middle = [0, 1.5, tip[0][2]];
  for (let i = 0; i < tip.length - 1; i++) push(navy, middle, tip[i], tip[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

function underframe(length: number, pantographs: number[], vintage: boolean) {
  const bogie = length / 2 - 3.5;
  const wheels = [-1, 1].flatMap((end) => [-1.05, 1.05].flatMap((d) => [-0.55, 0.55].map((x) =>
    paint(new THREE.CylinderGeometry(0.43, 0.43, 0.13, 20).rotateZ(Math.PI / 2).translate(x, 0.43, end * bogie + d), 0x5a5654))));
  const arm = (z: number, tilt: number) => paint(new THREE.BoxGeometry(0.07, 0.07, 1.25).rotateX(tilt).translate(0, 4.5, z), 0x7d8286);
  return merge([
    ...wheels,
    ...[-bogie, bogie].flatMap((z) => [
      ...[-0.92, 0.92].map((x) => block(0.16, 0.36, 2.9, x, 0.52, z, 0x33363b)),
      block(1.9, 0.3, 0.6, 0, 0.6, z, 0x2a2d31),
    ]),
    block(2.3, 0.62, 2.2, 0, 0.68, -2.6, 0x3b3f44), block(2.3, 0.52, 1.7, 0, 0.72, 0.4, 0x4a4e53), block(2.3, 0.6, 1.5, 0, 0.68, 2.9, 0x33363b),
    block(2.7, 0.12, length - 0.6, 0, 1, 0, 0x4b5055),
    ...(vintage
      // Rows of round ventilators instead of air conditioning
      ? Array.from({ length: 6 }, (_, i) => [-0.45, 0.45].map((x) => tube(0.17, 0.22, x, 3.82, -length / 2 + 3 + i * 2.8, 0x6b7173, 10))).flat()
      : [block(1.9, 0.36, 3.4, 0, 3.88, 3.4, 0xb7bcc0), block(1.9, 0.36, 3.4, 0, 3.88, -2.6, 0xb7bcc0),
        ...Array.from({ length: 6 }, (_, i) => block(1.5, 0.02, 0.18, 0, 4.07, 2.2 + i * 0.45, 0x6b7074))]),
    ...pantographs.flatMap((z) => [
      block(1.2, 0.12, 1.5, 0, 4, z, 0x55595d), arm(z + 0.3, 0.75), arm(z + 0.25, -0.75),
      block(1.7, 0.05, 0.09, 0, 5.12, z, 0x3a3d40), block(1.7, 0.05, 0.09, 0, 5.12, z + 0.3, 0x3a3d40),
    ]),
  ]);
}

function createParts(id: TrainId) {
  const look = LOOKS[id];
  const side = (livery: Livery, open: boolean) => ({ map: carSide(livery, open), emissiveMap: carSide(livery, open, true) });
  const front = look.engine ?? look.livery;
  const nose = look.nose ?? 0;
  const lamps = look.headlamps.map(([x, y, r]) => (r
    ? new THREE.CylinderGeometry(r, r, 0.12, 16).rotateX(Math.PI / 2).translate(x, y, 0)
    : new THREE.BoxGeometry(0.42, 0.17, 0.05).translate(x, y, 0)));
  return {
    look, nose,
    closed: side(look.livery, false), open: side(look.livery, true),
    engine: look.engine && side(look.engine, false),
    front: { map: carFront(front), emissiveMap: carFront(front, true) },
    /** The other end of an engine-hauled train is a plain coach end. */
    back: look.engine && { map: carFront(look.livery), emissiveMap: carFront(look.livery, true) },
    end: endGeometry(),
    noseShape: nose ? noseGeometry(nose) : undefined,
    lamps: merge(lamps.map((g) => paint(g, 0xffffff))),
    tails: merge([-0.93, 0.93].map((x) => paint(new THREE.BoxGeometry(0.34, 0.16, 0.05).translate(x, 1.5, 0), 0xffffff))),
  };
}

const partsById = new Map<TrainId, ReturnType<typeof createParts>>();
const getParts = (id: TrainId) => {
  if (!partsById.has(id)) partsById.set(id, createParts(id));
  return partsById.get(id)!;
};

export class Train {
  root = new THREE.Group();
  private cars: { group: THREE.Group; length: number; offset: number }[] = [];
  private doorSide: THREE.MeshStandardMaterial;
  private parts: ReturnType<typeof createParts>;

  constructor(id: TrainId) {
    this.parts = getParts(id);
    const { parts } = this;
    const { look, nose } = parts;
    const shiny = (options: THREE.MeshStandardMaterialParameters) =>
      cityMaterial({ metalness: look.metal, roughness: 0.36, emissive: 0xffffff, emissiveIntensity: 0.9, ...options }, 0.6);
    this.doorSide = shiny(parts.closed);
    const plainSide = shiny(parts.closed);
    const engineSide = parts.engine && shiny(parts.engine);
    const front = shiny(parts.front);
    const back = parts.back ? shiny(parts.back) : front;
    const dark = cityMaterial({ color: 0x34383d }, 0.5);
    const roof = cityMaterial({ color: look.roof, roughness: 0.5, metalness: look.metal * 0.7, side: THREE.DoubleSide }, 0.3);
    const painted = cityMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.1, side: THREE.DoubleSide }, 0.6);
    const equipment = cityMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.3 }, 0.5);
    const headlamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.6, 3.8) });
    const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.2, 0.1) });

    let offset = 0;
    look.cars.forEach((plan, i) => {
      const group = new THREE.Group();
      const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0, turn = 0) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.rotation.y = turn;
        mesh.castShadow = mesh.receiveShadow = material instanceof THREE.MeshStandardMaterial;
        group.add(mesh);
      };
      const first = i === 0;
      const last = i === look.cars.length - 1;
      const half = plan.length / 2 - 0.25;
      // The body stops short of the end of the car where there is a nose
      const [ahead, behind] = [first ? half - nose : half, last ? half - nose : half];
      const middle = (behind - ahead) / 2;
      const panel = new THREE.PlaneGeometry(ahead + behind, 2.2);
      const engine = plan.side === "engine" && engineSide;
      add(panel, engine || this.doorSide, -1.4, 2.1, middle, -Math.PI / 2);
      add(panel, engine || plainSide, 1.4, 2.1, middle, Math.PI / 2);
      add(roofGeometry((ahead + behind) / 2), roof, 0, 0, middle);
      add(underframe(plan.length, plan.pantographs ?? [], look.livery.vintage === true), equipment);
      if (first && parts.noseShape) add(parts.noseShape, painted, 0, 0, -ahead);
      else add(parts.end, first ? front : engine ? front : dark, 0, 0, -ahead, Math.PI);
      if (last && parts.noseShape) add(parts.noseShape, painted, 0, 0, behind, Math.PI);
      else add(parts.end, last ? back : engine ? front : dark, 0, 0, behind);
      if (first) add(parts.lamps, headlamp, 0, 0, -half - 0.02);
      if (last) add(parts.tails, tail, 0, 0, half + 0.02);
      this.cars.push({ group, length: plan.length, offset: offset + plan.length / 2 });
      offset += plan.length;
      this.root.add(group);
    });
  }

  /** `front` is the leading end's distance along the track; direction is 1 or -1. */
  update(route: Route, front: number, lateral: number | ((s: number) => number) = 0, direction = 1) {
    const at = (s: number) => route.offsetAt(s, typeof lateral === "number" ? lateral : lateral(s));
    for (const { group, length, offset } of this.cars) {
      const centre = front - direction * offset;
      const bogie = length / 2 - 3.5;
      const a = at(centre + direction * bogie);
      const b = at(centre - direction * bogie);
      group.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
      group.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    }
  }

  setDoors(open: boolean) {
    const { map, emissiveMap } = open ? this.parts.open : this.parts.closed;
    this.doorSide.map = map;
    this.doorSide.emissiveMap = emissiveMap;
  }

  setLeadingCarVisible(visible: boolean) {
    this.cars[0].group.visible = visible;
  }
}

const GLASS_WIDTH = 640;
const GLASS_HEIGHT = 300;
const PIVOT = { x: 235, y: 292 };
const WIPER_REACH = 215;

export class Cab {
  root = new THREE.Group();
  private handle = new THREE.Group();
  private wiper = new THREE.Group();
  private glass: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private rain: CanvasRenderingContext2D;
  private phase = 0;
  private colors: Record<keyof Look["cab"], THREE.MeshStandardMaterial>;
  private screen: THREE.MeshBasicMaterial;
  private angle = -1.25;

  constructor() {
    const inside = (options: THREE.MeshStandardMaterialParameters) => cityMaterial(options, 0, 0);
    const shell = inside({ color: 0x59636b, roughness: 0.6, emissive: 0x11161c });
    const desk = inside({ color: 0x2b3036, roughness: 0.62, emissive: 0x0b0e12 });
    const metal = inside({ color: 0xc8cdd2, roughness: 0.25, metalness: 0.9 });
    const grip = inside({ color: 0xc8412a, roughness: 0.45, emissive: 0x2a0c07 });
    const rubber = inside({ color: 0x0c0d0f, roughness: 0.7 });
    this.colors = { shell, desk, grip };
    const part = (parent: THREE.Object3D, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    part(this.root, desk, 0, 1.82, -1.2, 2.8, 0.5, 0.7);
    part(this.root, shell, 0, 2.08, -1.52, 2.8, 0.1, 0.12);
    part(this.root, rubber, 0, 2.14, -1.49, 2.66, 0.025, 0.03);
    for (const [x, w] of [[-1.36, 0.1], [1.36, 0.1], [0.66, 0.06]]) {
      part(this.root, shell, x, 2.6, -1.5, w, 1.3, 0.1);
      part(this.root, rubber, x + w / 2, 2.6, -1.47, 0.02, 1.1, 0.03);
      part(this.root, rubber, x - w / 2, 2.6, -1.47, 0.02, 1.1, 0.03);
    }
    part(this.root, shell, 0, 3.32, -1.5, 2.8, 0.22, 0.14);

    this.screen = new THREE.MeshBasicMaterial({ color: 0x9a9a9a });
    const display = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.112), this.screen);
    display.position.set(0.24, 2.14, -1.32);
    display.rotation.x = -0.35;
    this.root.add(display);

    this.handle.position.set(-0.35, 2.05, -1.12);
    part(this.handle, metal, 0, 0.07, 0, 0.03, 0.14, 0.03);
    const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.2, 4, 12).rotateZ(Math.PI / 2), grip);
    bar.position.y = 0.15;
    this.handle.add(bar);
    this.root.add(this.handle);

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
    this.root.add(this.glass);

    this.wiper.position.set((PIVOT.x / GLASS_WIDTH - 0.5) * 2.64, 2.67 + (0.5 - PIVOT.y / GLASS_HEIGHT) * 1.1, -1.56);
    part(this.wiper, rubber, 0, 0.4, 0, 0.018, 0.84, 0.018);
    this.wiper.rotation.z = -this.angle;
    this.root.add(this.wiper);
  }

  /** Repaints the cab to match the train. */
  setTrain(id: TrainId, label: string) {
    const { cab } = LOOKS[id];
    for (const key of ["shell", "desk", "grip"] as const) this.colors[key].color.setHex(cab[key]);
    this.screen.map?.dispose();
    this.screen.map = canvasTexture(256, 96, (ctx) => {
      ctx.fillStyle = "#07131a";
      ctx.fillRect(0, 0, 256, 96);
      ctx.fillStyle = "#56d7c4";
      ctx.font = "bold 24px sans-serif";
      ctx.fillText(label, 14, 36);
      ctx.fillStyle = "#ffb545";
      ctx.fillText("ATS 正常", 14, 74);
      ctx.fillStyle = "#2f7f95";
      for (let i = 0; i < 6; i++) ctx.fillRect(150 + i * 16, 80 - i * 10, 10, 10 + i * 10);
    });
    this.screen.needsUpdate = true;
  }

  setNotch(notch: number, dt: number) {
    const target = notch * 0.11;
    this.handle.rotation.x += (target - this.handle.rotation.x) * Math.min(1, dt * 14);
  }

  clearGlass() {
    this.rain.clearRect(0, 0, GLASS_WIDTH, GLASS_HEIGHT);
    this.glass.material.map!.needsUpdate = true;
    this.phase = 0;
    this.angle = -1.25;
    this.wiper.rotation.z = -this.angle;
  }

  /** Adds drops or melting snowflakes to the windscreen and sweeps them away with the wiper. */
  updateGlass(dt: number, speed: number, snow = false, outside = true) {
    const ctx = this.rain;
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = `rgba(0,0,0,${Math.min(dt * 0.22, 0.05)})`;
    ctx.fillRect(0, 0, GLASS_WIDTH, GLASS_HEIGHT);
    ctx.globalCompositeOperation = "source-over";
    const drops = outside ? Math.floor(dt * (120 + speed * 14) * (snow ? 0.45 : 1) + Math.random()) : 0;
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
    this.glass.material.map!.needsUpdate = true;
  }
}
