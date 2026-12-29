import * as THREE from "three";
import { SIDE, type Livery } from "./carside.ts";
import { seeded } from "./service.ts";
import { canvasTexture } from "./textures.ts";

/** Something that changes along the nose, as values at shares of its length. */
type Curve = [share: number, value: number][];

/** A patch of the nose: metres along it, then metres up from the bottom of the car's side. */
interface Patch {
  along: [from: number, to: number];
  up: [low: number, high: number];
  /** How far its top edge leans back. */
  slant: number;
}

export interface Nose {
  length: number;
  /** Height of the centre line, and of the bottom edge. The bottom of the body beside it is at the first height. */
  crown: Curve;
  chin: Curve;
  /** Share of the body's full width, and how far the sides lean in towards the top. */
  width: Curve;
  lean: Curve;
  /** The higher this is, the blunter the tip, which closes at the given height. */
  blunt: number;
  tip: number;
  lamp: Patch;
  /** Outline of half the windscreen: metres along the nose, then metres out from the centre line. */
  screen: [along: number, out: number][];
  /** A side window for the driver. */
  window?: Patch;
  /** Length over which the lowest stripe grows to cover the front. */
  apron?: number;
}

/** Metres above the rails where the sides of a car begin and end, and the height of its roof. */
const [LOW, HIGH, CROWN] = [1, 3.2, 3.75];
const STEPS = 34;
const GRAPHITE = "#14181d";

/** A smooth curve through the given points that never overshoots them. */
function follow(points: Curve) {
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangents = points.map((_, i) => {
    if (!i) return 0;
    if (i === points.length - 1) return slopes[i - 1];
    const [a, b] = [slopes[i - 1], slopes[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (x: number) => {
    const i = Math.max(1, points.findIndex((p) => p[0] >= x));
    const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
    const [h, t] = [x1 - x0, (x - x0) / (x1 - x0)];
    return y0 * (1 + 2 * t) * (1 - t) ** 2 + h * tangents[i - 1] * t * (1 - t) ** 2 + y1 * t * t * (3 - 2 * t) + h * tangents[i] * t * t * (t - 1);
  };
}

/** Works out the shape of a nose, from the cross-section of the body it grows out of. */
function shapeOf(nose: Nose, outline: [number, number][]) {
  const [crown, chin, width, lean] = [nose.crown, nose.chin, nose.width, nose.lean].map(follow);
  const base = nose.chin[0][1];
  const roof = outline.filter(([, y]) => y >= HIGH);
  // From the bottom of the right side to the middle of the roof, with how far up the paint each point is
  const section: { x: number; y: number; up: number }[] = [];
  for (let i = 0; i < 12; i++) {
    const y = base + ((HIGH - base) * i) / 12;
    section.push({ x: roof[0][0], y, up: y - LOW });
  }
  let up = HIGH - LOW;
  for (const [i, [x, y]] of roof.slice(0, (roof.length + 1) / 2).entries()) {
    if (i) up += Math.hypot(x - roof[i - 1][0], y - roof[i - 1][1]);
    section.push({ x, y, up });
  }
  const place = (share: number, x: number, y: number) => {
    const [top, bottom] = [crown(share), chin(share)];
    const h = Math.min((y - base) / (HIGH - base), 1);
    const close = Math.sqrt(Math.max(1 - share ** nose.blunt, 0));
    const level = bottom + ((y - base) / (CROWN - base)) * (top - bottom);
    return new THREE.Vector3(x * width(share) * (1 - lean(share) * h * h) * close, nose.tip + (level - nose.tip) * close, -nose.length * share);
  };
  const shares = Array.from({ length: STEPS + 1 }, (_, k) => Math.sin(((k / STEPS) * Math.PI) / 2));
  // Paint is measured along the surface of the nose, so it doesn't stretch over the steep front
  const lengths = [0];
  for (let k = 1; k <= STEPS; k++) lengths.push(lengths[k - 1] + place(shares[k], 0, CROWN).distanceTo(place(shares[k - 1], 0, CROWN)));
  return { section, place, shares, lengths, long: lengths[STEPS], low: base - LOW, high: up };
}

type Shape = ReturnType<typeof shapeOf>;
/** Room at the bottom of the picture for the dark underside. */
const UNDER = 0.12;
const paintHeight = ({ low, high }: Shape, up: number) => (up - low + UNDER) / (high - low + UNDER);

function surface(shape: Shape) {
  const { section, place, shares, lengths, long } = shape;
  const ring = [...section, ...section.slice(0, -1).reverse().map((p) => ({ ...p, x: -p.x }))];
  const n = ring.length;
  const [positions, uvs, indices]: number[][] = [[], [], []];
  shares.forEach((share, k) => ring.forEach(({ x, y, up }) => {
    positions.push(...place(share, x, y).toArray());
    uvs.push(lengths[k] / long, paintHeight(shape, up));
  }));
  for (let k = 0; k < STEPS; k++) for (let i = 0; i < n - 1; i++) {
    const [a, b] = [k * n + i, (k + 1) * n + i];
    indices.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  // Leaves the body in the same direction, so light runs over the joint without a break
  const { normal } = g.attributes;
  ring.forEach(({ x, y }, i) => {
    const [before, after] = [ring[Math.max(i - 1, 0)], ring[Math.min(i + 1, n - 1)]];
    const out = y <= HIGH ? new THREE.Vector3(Math.sign(x), 0, 0) : new THREE.Vector3(after.y - before.y, before.x - after.x, 0).normalize();
    normal.setXYZ(i, out.x, out.y, out.z);
    normal.setXYZ(STEPS * n + i, 0, 0, -1);
  });
  return { g, ring };
}

/** The shell of a nose that points to -z, starting where the body ends. */
export function noseGeometry(nose: Nose, outline: [number, number][]) {
  const shape = shapeOf(nose, outline);
  const { g, ring } = surface(shape);
  const { position, uv, normal } = g.attributes;
  const [n, count] = [ring.length, position.count];
  // Closed off underneath
  const [positions, uvs, normals] = [[...position.array], [...uv.array], [...normal.array]];
  const indices = [...g.index!.array];
  shape.shares.forEach((_, k) => {
    for (const i of [k * n, k * n + n - 1]) {
      positions.push(position.getX(i), position.getY(i), position.getZ(i));
      uvs.push(uv.getX(i), 0.004);
      normals.push(0, -1, 0);
    }
    if (k < STEPS) {
      const a = count + k * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  const closed = new THREE.BufferGeometry();
  closed.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  closed.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  closed.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  closed.setIndex(indices);
  return closed;
}

/** Both lamps, laid just over the surface of the nose. */
export function lampGeometry(nose: Nose, outline: [number, number][]) {
  const shape = shapeOf(nose, outline);
  const { section, place, shares, lengths } = shape;
  const { along: [from, to], up: [low, high], slant } = nose.lamp;
  const at = (s: number, up: number) => {
    const k = Math.max(1, lengths.findIndex((l) => l >= s));
    const share = THREE.MathUtils.mapLinear(s, lengths[k - 1], lengths[k], shares[k - 1], shares[k]);
    const i = Math.max(1, section.findIndex((p) => p.up >= up));
    const [a, b] = [section[i - 1], section[i]];
    const t = (up - a.up) / (b.up - a.up);
    return place(share, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  };
  const [columns, rows] = [8, 3];
  const [positions, indices]: number[][] = [[], []];
  for (const side of [1, -1]) {
    const start = positions.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
      const [s, up] = [from + ((to - from) * i) / columns - (slant * j) / rows, low + ((high - low) * j) / rows];
      const [p, q, r] = [at(s, up), at(s + 0.02, up), at(s, up + 0.02)];
      const out = q.sub(p).cross(r.sub(p)).normalize();
      p.addScaledVector(out, out.x < 0 ? -0.012 : 0.012);
      positions.push(p.x * side, p.y, p.z);
      if (i === columns || j === rows) continue;
      const a = start + j * (columns + 1) + i;
      const [b, c] = [a + 1, a + columns + 1];
      indices.push(...(side > 0 ? [a, b, c, b, c + 1, c] : [a, c, b, b, c, c + 1]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Paints one side of the nose, which the other mirrors. Its stripes carry on from those along the body. */
export function noseSkin(nose: Nose, livery: Livery, roof: number, outline: [number, number][]) {
  const shape = shapeOf(nose, outline);
  const { long, low, high } = shape;
  const [width, height] = [1024, 512];
  const roofColor = `#${roof.toString(16).padStart(6, "0")}`;
  const texture = canvasTexture(width, height, (ctx) => {
    // From here on, everything is in metres along the nose and up its side
    const tall = high - low + UNDER;
    ctx.setTransform(width / long, 0, 0, -height / tall, 0, (height * high) / tall);
    const level = (py: number) => (HIGH - LOW) * (1 - py / SIDE.height);
    ctx.fillStyle = livery.body;
    ctx.fillRect(0, low - UNDER, long, tall);

    for (const [y, h, color] of livery.stripes) {
      ctx.fillStyle = color;
      ctx.fillRect(0, level(y + h), long, level(y) - level(y + h));
    }
    if (nose.apron) {
      // The waist stripe widens until it covers the front below the lamps
      const [y, h, color] = livery.stripes[1];
      const start = long - nose.apron;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(start, level(y + h) + 0.01);
      ctx.bezierCurveTo(start + nose.apron * 0.3, level(y + h), start + nose.apron * 0.35, low, start + nose.apron * 0.62, low);
      ctx.lineTo(long, low);
      ctx.lineTo(long, level(y));
      ctx.lineTo(start, level(y));
      ctx.fill();
      const line = livery.stripes[2];
      ctx.strokeStyle = line[2];
      ctx.lineWidth = (line[1] / SIDE.height) * (HIGH - LOW);
      const middle = level(line[0] + line[1] / 2);
      ctx.beginPath();
      ctx.moveTo(0, middle);
      ctx.lineTo(start - 0.1, middle);
      ctx.bezierCurveTo(start + nose.apron * 0.25, middle, start + nose.apron * 0.3, low - 0.05, start + nose.apron * 0.56, low - 0.05);
      ctx.stroke();
      // The roof runs forward and narrows behind the windscreen
      ctx.fillStyle = roofColor;
      ctx.beginPath();
      ctx.moveTo(0, HIGH - LOW);
      ctx.bezierCurveTo(0.35, HIGH - LOW, 0.5, high - 1, nose.screen[0][0] + 0.2, high - nose.screen[1][1]);
      ctx.lineTo(nose.screen[0][0] + 0.2, high);
      ctx.lineTo(0, high);
      ctx.fill();
    } else {
      ctx.fillStyle = roofColor;
      ctx.fillRect(0, HIGH - LOW - 0.001, long, high);
    }

    // The shadow under the edge of the body's roof fades out as the two become one
    for (let i = 0; i < 16; i++) {
      const shade = ctx.createLinearGradient(0, level(0), 0, level(16));
      shade.addColorStop(0, `rgba(10,14,20,${0.42 * (1 - (i + 0.5) / 16)})`);
      shade.addColorStop(1, "rgba(10,14,20,0)");
      ctx.fillStyle = shade;
      ctx.fillRect(i * 0.06, level(16), 0.06, level(0) - level(16));
    }

    const seam = (draw: () => void) => {
      for (const [color, w] of [["rgba(255,255,255,0.2)", 0.03], ["rgba(16,20,28,0.45)", 0.014]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        ctx.beginPath();
        draw();
        ctx.stroke();
      }
    };
    // A cover over the coupler at the tip, and the edge of the last panel of the body
    const cover = long * (nose.apron ? 0.93 : 0.87);
    seam(() => { ctx.moveTo(cover, low); ctx.quadraticCurveTo(cover + 0.12, (low + high) / 2, cover, high); });
    if (livery.flecks) {
      const scatter = seeded(31);
      ctx.fillStyle = livery.flecks;
      for (let i = 0; i < 120; i++) {
        ctx.beginPath();
        ctx.arc(scatter() * long, scatter() * (HIGH - LOW), 0.01 + scatter() ** 4 * 0.04, 0, 7);
        ctx.fill();
      }
    }

    /** Dark glass in a rubber seal, with the sky shining in its upper part. */
    const glass = (draw: () => void, from: [number, number], to: [number, number]) => {
      ctx.lineJoin = "round";
      ctx.beginPath();
      draw();
      ctx.closePath();
      ctx.strokeStyle = "rgba(214,220,226,0.75)";
      ctx.lineWidth = 0.12;
      ctx.stroke();
      ctx.strokeStyle = GRAPHITE;
      ctx.lineWidth = 0.085;
      ctx.stroke();
      const g = ctx.createLinearGradient(...from, ...to);
      g.addColorStop(0, "#33465a");
      g.addColorStop(0.45, "#16202b");
      g.addColorStop(1, "#0a0f15");
      ctx.fillStyle = g;
      ctx.fill();
    };
    const screen = nose.screen.map(([s, out]) => [s, high - out] as const);
    const [first, last] = [screen[0], screen[screen.length - 1]];
    glass(() => {
      // Runs past the centre line, where the other half meets it
      ctx.moveTo(first[0], high + 0.3);
      ctx.lineTo(...first);
      for (let i = 1; i < screen.length - 1; i++) {
        const [a, b] = [screen[i], screen[i + 1]];
        if (i === screen.length - 2) ctx.quadraticCurveTo(a[0], a[1], b[0], b[1]);
        else ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      }
      ctx.lineTo(last[0], high + 0.3);
    }, [first[0], high], [last[0], high]);
    ctx.fillStyle = "#05080b";
    ctx.fillRect(first[0], high - 0.022, last[0] - first[0], 0.1);
    // A wiper resting along the bottom of the glass
    ctx.strokeStyle = "#05070a";
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.moveTo(last[0] - 0.02, high - 0.24);
    ctx.lineTo(last[0] - 0.3, high - 0.86);
    ctx.stroke();

    const slanted = ({ along: [from, to], up: [bottom, top], slant }: Patch, grow: number, radius: number) => {
      const corners = [[from - grow, bottom - grow], [to + grow, bottom - grow], [to + grow - slant, top + grow], [from - grow - slant, top + grow]];
      ctx.moveTo((corners[0][0] + corners[1][0]) / 2, corners[0][1]);
      for (let i = 1; i <= 4; i++) ctx.arcTo(...(corners[i % 4] as [number, number]), ...(corners[(i + 1) % 4] as [number, number]), radius);
      ctx.closePath();
    };
    if (nose.window) {
      const { along: [from], up: [bottom, top] } = nose.window;
      glass(() => slanted(nose.window!, 0, 0.16), [from, top], [from, bottom]);
    }
    // Lamps sit behind a dark cover
    ctx.fillStyle = "#1a1f26";
    ctx.beginPath();
    slanted(nose.lamp, 0.055, 0.07);
    ctx.fill();

    // Dust thrown up from the track, as along the body, washed away towards the tip
    const dirt = ctx.createLinearGradient(0, level(190), 0, 0);
    dirt.addColorStop(0, "rgba(60,48,36,0)");
    dirt.addColorStop(1, "rgba(60,48,36,0.3)");
    ctx.fillStyle = dirt;
    ctx.fillRect(0, 0, long, level(190));
    ctx.fillStyle = "rgba(60,48,36,0.3)";
    ctx.fillRect(0, low, long, -low);
    ctx.fillStyle = "#2a2e33";
    ctx.fillRect(0, low - UNDER, long, UNDER * 0.6);
  });
  return texture;
}
