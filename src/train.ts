import * as THREE from "three";
import type { Route } from "./track.ts";
import { carFront, carSide, canvasTexture } from "./textures.ts";
import { block, cityMaterial, merge, paint } from "./models.ts";

const CAR_LENGTH = 20;
const CARS = 3;
const HALF = 9.75;

/** Cross-section of the car body: straight sides with a curved roof. */
const outline: [number, number][] = [[1.4, 1], [1.4, 3.2]];
for (let i = 1; i < 10; i++) {
  const angle = (Math.PI * i) / 10;
  outline.push([Math.sign(Math.cos(angle)) * 1.4 * Math.abs(Math.cos(angle)) ** 0.55, 3.2 + 0.55 * Math.sin(angle) ** 0.8]);
}
outline.push([-1.4, 3.2], [-1.4, 1]);

function roofGeometry() {
  const positions: number[] = [];
  const indices: number[] = [];
  outline.slice(1, -1).forEach(([x, y], i, all) => {
    positions.push(x, y, -HALF, x, y, HALF);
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

let shared: ReturnType<typeof createParts> | undefined;

function createParts() {
  const side = (open: boolean) => ({ map: carSide(open), emissiveMap: carSide(open, true) });
  const wheels = [-7.55, -5.45, 5.45, 7.55].flatMap((z) => [-0.55, 0.55].map((x) =>
    paint(new THREE.CylinderGeometry(0.43, 0.43, 0.13, 20).rotateZ(Math.PI / 2).translate(x, 0.43, z), 0x5a5654)));
  const underframe = [
    ...wheels,
    ...[-6.5, 6.5].flatMap((z) => [
      ...[-0.92, 0.92].map((x) => block(0.16, 0.36, 2.9, x, 0.52, z, 0x33363b)),
      block(1.9, 0.3, 0.6, 0, 0.6, z, 0x2a2d31),
    ]),
    block(2.3, 0.62, 2.2, 0, 0.68, -2.6, 0x3b3f44),
    block(2.3, 0.52, 1.7, 0, 0.72, 0.4, 0x4a4e53),
    block(2.3, 0.6, 1.5, 0, 0.68, 2.9, 0x33363b),
    block(2.7, 0.12, 19.4, 0, 1, 0, 0x4b5055),
    block(1.9, 0.36, 3.4, 0, 3.88, 3.6, 0xb7bcc0),
    block(1.9, 0.36, 3.4, 0, 3.88, -4.4, 0xb7bcc0),
    ...Array.from({ length: 6 }, (_, i) => block(1.5, 0.02, 0.18, 0, 4.07, 2.4 + i * 0.45, 0x6b7074)),
  ];
  const arm = (z: number, tilt: number) => paint(new THREE.BoxGeometry(0.07, 0.07, 1.25).rotateX(tilt).translate(0, 4.5, z), 0x7d8286);
  const pantograph = [
    block(1.2, 0.12, 1.5, 0, 4, -8, 0x55595d), arm(-7.7, 0.75), arm(-7.75, -0.75),
    block(1.7, 0.05, 0.09, 0, 5.12, -8, 0x3a3d40), block(1.7, 0.05, 0.09, 0, 5.12, -7.7, 0x3a3d40),
  ];
  return {
    closed: side(false), open: side(true),
    front: { map: carFront(), emissiveMap: carFront(true) },
    under: merge(underframe), underPowered: merge([...underframe, ...pantograph]),
    roof: roofGeometry(), end: endGeometry(), panel: new THREE.PlaneGeometry(HALF * 2, 2.2),
    lamp: new THREE.BoxGeometry(0.42, 0.17, 0.05),
  };
}

const steel = (options: THREE.MeshStandardMaterialParameters) =>
  cityMaterial({ metalness: 0.55, roughness: 0.34, emissive: 0xffffff, emissiveIntensity: 0.9, ...options }, 0.6);

export class Train {
  root = new THREE.Group();
  private cars: THREE.Group[] = [];
  private doorSide: THREE.MeshStandardMaterial;
  private parts = (shared ??= createParts());

  constructor() {
    const { parts } = this;
    this.doorSide = steel(parts.closed);
    const plainSide = steel(parts.closed);
    const front = steel(parts.front);
    const dark = cityMaterial({ color: 0x34383d }, 0.5);
    const roof = cityMaterial({ color: 0x9da2a6, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }, 0.3);
    const equipment = cityMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.3 }, 0.5);
    const headlamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.6, 3.8) });
    const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.2, 0.1) });

    for (let i = 0; i < CARS; i++) {
      const car = new THREE.Group();
      const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0, turn = 0) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.rotation.y = turn;
        mesh.castShadow = mesh.receiveShadow = material instanceof THREE.MeshStandardMaterial;
        car.add(mesh);
      };
      add(parts.panel, this.doorSide, -1.4, 2.1, 0, -Math.PI / 2);
      add(parts.panel, plainSide, 1.4, 2.1, 0, Math.PI / 2);
      add(parts.roof, roof);
      add(i === 1 ? parts.underPowered : parts.under, equipment);
      add(parts.end, i === 0 ? front : dark, 0, 0, -HALF, Math.PI);
      add(parts.end, i === CARS - 1 ? front : dark, 0, 0, HALF);
      for (const x of [-0.93, 0.93]) {
        if (i === 0) add(parts.lamp, headlamp, x, 1.52, -HALF - 0.02);
        if (i === CARS - 1) add(parts.lamp, tail, x, 1.52, HALF + 0.02);
      }
      this.cars.push(car);
      this.root.add(car);
    }
  }

  /** `front` is the leading end's distance along the track; direction is 1 or -1. */
  update(route: Route, front: number, lateral = 0, direction = 1) {
    this.cars.forEach((car, i) => {
      const centre = front - direction * (CAR_LENGTH * (i + 0.5));
      const a = route.offsetAt(centre + direction * 6.5, lateral);
      const b = route.offsetAt(centre - direction * 6.5, lateral);
      car.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
      car.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    });
  }

  setDoors(open: boolean) {
    const { map, emissiveMap } = open ? this.parts.open : this.parts.closed;
    this.doorSide.map = map;
    this.doorSide.emissiveMap = emissiveMap;
  }

  setLeadingCarVisible(visible: boolean) {
    this.cars[0].visible = visible;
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
  private angle = -1.25;

  constructor() {
    const inside = (options: THREE.MeshStandardMaterialParameters) => cityMaterial(options, 0, 0);
    const shell = inside({ color: 0x59636b, roughness: 0.6, emissive: 0x11161c });
    const desk = inside({ color: 0x2b3036, roughness: 0.62, emissive: 0x0b0e12 });
    const metal = inside({ color: 0xc8cdd2, roughness: 0.25, metalness: 0.9 });
    const grip = inside({ color: 0xc8412a, roughness: 0.45, emissive: 0x2a0c07 });
    const rubber = inside({ color: 0x0c0d0f, roughness: 0.7 });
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

    const screen = canvasTexture(256, 96, (ctx) => {
      ctx.fillStyle = "#07131a";
      ctx.fillRect(0, 0, 256, 96);
      ctx.fillStyle = "#56d7c4";
      ctx.font = "bold 24px sans-serif";
      ctx.fillText("各駅停車", 14, 36);
      ctx.fillStyle = "#ffb545";
      ctx.fillText("ATS 正常", 14, 74);
      ctx.fillStyle = "#2f7f95";
      for (let i = 0; i < 6; i++) ctx.fillRect(150 + i * 16, 80 - i * 10, 10, 10 + i * 10);
    });
    const display = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.112), new THREE.MeshBasicMaterial({ map: screen, color: 0x9a9a9a }));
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
