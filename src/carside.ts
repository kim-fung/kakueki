import { seeded } from "./service.ts";
import { JP_FONT, canvasTexture, halftone } from "./textures.ts";

/** How a train is painted. Heights are in texture pixels from the roof down, out of 256. */
export interface Livery {
  body: string;
  stripes: [y: number, height: number, color: string][];
  /** Door centres in metres from the front of a 20 m car. */
  doors: number[];
  windows: "wide" | "band" | "small" | "ports" | "berths" | "lounge" | "round";
  label: string;
  /** Number painted near each end of the car. */
  code?: string;
  mask: string;
  front?: string;
  /** Colour of the dots that thicken towards the bottom of the doors and front. */
  dots?: string;
  /** Colour of the wave that runs along the last stripe. */
  wave?: string;
  ribs?: boolean;
  rivets?: boolean;
  vintage?: boolean;
  /** Colour of the stars or snowflakes scattered over the paint. */
  flecks?: string;
}

/** A pane of glass, in texture pixels. */
export interface Pane {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Radius of its corners. */
  r: number;
  /** Curtains are drawn behind it. */
  curtain?: boolean;
}

/** A door seen from outside. Its leaves slide into the wall on either side, or a single one towards the end of the car. */
export interface Door {
  x: number;
  half: number;
  leaves: { from: number; to: number; slide: number }[];
  panes: Pane[];
}

/** Size of the picture of one side, and where its doors begin and end from the top. */
export const SIDE = { width: 2048, height: 256, doorTop: 34, doorBottom: 252 };
const METRE = SIDE.width / 20;

/** Where the doors and windows are, for painting the side of a car and for cutting holes in it. */
export function sideOpenings({ doors: centres, windows: style }: Livery): { windows: Pane[]; doors: Door[] } {
  const windows: Pane[] = [];
  if (style === "lounge") return { windows, doors: [] };
  const double = centres.length > 2;
  const half = double ? 67 : 54;
  const doors = centres.map((d): Door => {
    const x = d * METRE;
    const [y, h, r] = style === "round" ? [46, 92, 20] : [48, style === "small" ? 74 : 92, 9];
    if (double) {
      return {
        x, half, leaves: [{ from: x - half, to: x, slide: -half }, { from: x, to: x + half, slide: half }],
        panes: [-1, 1].map((side) => ({ x: x + side * (half / 2) - 22, y, w: 44, h, r })),
      };
    }
    return { x, half, leaves: [{ from: x - half, to: x + half, slide: (x < SIDE.width / 2 ? -2 : 2) * half }], panes: [{ x: x - 30, y, w: 60, h, r }] };
  });
  /** Wall that an open door slides behind, which has no room for a window. */
  const pocket = (door: Door, side: number) => Math.max(20, ...door.leaves.map((l) => (Math.sign(l.slide) === side ? Math.abs(l.slide) + 12 : 0)));
  const random = seeded(12);
  // Keeps clear of a rounded front
  const end = style === "round" ? 120 : 26;
  [...doors, undefined].forEach((door, i) => {
    const before = doors[i - 1];
    const from = before ? before.x + half + pocket(before, 1) : end;
    const to = door ? door.x - half - pocket(door, -1) : SIDE.width - end;
    const width = to - from;
    const [pitch, gap, y, h, r] = {
      wide: [250, 14, 46, 88, 9], band: [172, 8, 52, 78, 7], round: [126, 14, 42, 94, 36], small: [96, 26, 48, 78, 3], ports: [104, 34, 48, 62, 20], berths: [128, 44, 48, 62, 9],
    }[style];
    if (width < 52) return;
    const count = Math.max(1, Math[style === "wide" || style === "band" || style === "round" ? "round" : "floor"](width / pitch));
    // Small windows keep their size, and the others fill the wall
    const fixed = style === "small" || style === "ports" || style === "berths";
    const w = fixed ? Math.min(pitch - gap, width) : (width - gap * (count - 1)) / count;
    const start = from + (width - count * w - (count - 1) * gap) / 2;
    for (let k = 0; k < count; k++) windows.push({ x: start + k * (w + gap), y, w, h, r, curtain: style === "berths" && random() < 0.45 });
  });
  return { windows, doors };
}

/** Paints the side of a car, or only what shines at night. */
export function carSide(livery: Livery, glow = false) {
  const { width, height, doorTop, doorBottom } = SIDE;
  const sharp = glow ? 1 : 2;
  const { windows, doors } = sideOpenings(livery);
  const steel = livery.ribs || livery.dots !== undefined;
  return canvasTexture(width * sharp, height * sharp, (ctx) => {
    ctx.scale(sharp, sharp);
    const random = seeded(12);
    ctx.fillStyle = glow ? "#000" : livery.body;
    ctx.fillRect(0, 0, width, height);
    if (!glow) paintBody(ctx, livery, steel);

    const outline = ({ x, y, w, h, r }: Pane, grow = 0) => {
      ctx.beginPath();
      ctx.roundRect(x - grow, y - grow, w + grow * 2, h + grow * 2, r + grow);
    };
    const pane = (p: Pane) => {
      const { x, y, w, h } = p;
      if (!glow) {
        // Rubber seal inside a bright frame
        ctx.fillStyle = livery.vintage ? "#6d4a2c" : steel ? "#9aa1a6" : "rgba(20,24,30,0.28)";
        outline(p, 5);
        ctx.fill();
        ctx.fillStyle = "#14181c";
        outline(p, 2.5);
        ctx.fill();
      }
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      const [top, bottom] = p.curtain ? (glow ? ["#5a4630", "#2c2118"] : ["#b98f5c", "#8a6238"]) : glow ? ["#fff3d6", "#a88d66"] : ["#75848f", "#1e262d"];
      g.addColorStop(0, top);
      g.addColorStop(1, bottom);
      ctx.fillStyle = g;
      outline(p);
      ctx.fill();
      if (p.curtain) {
        ctx.fillStyle = "rgba(40,20,5,0.3)";
        for (let dx = 6; dx < w - 3; dx += 9) ctx.fillRect(x + dx, y + 2, 2.5, h - 4);
        return;
      }
      ctx.save();
      ctx.clip();
      // Passengers behind the glass
      ctx.fillStyle = glow ? "#4a3b2e" : "#12171b";
      for (let px = x + 24; px < x + w - 20; px += 44) {
        if (random() < 0.5) continue;
        const [at, top] = [px + random() * 10, y + 34 + random() * 14];
        ctx.beginPath();
        ctx.ellipse(at, top, 8, 10, 0, 0, 7);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(at - 16, top + 12, 32, 90, 12);
        ctx.fill();
      }
      ctx.restore();
    };

    if (!glow) {
      // Shadow under the gutter, and marks where rain runs off the windows
      const shade = ctx.createLinearGradient(0, 0, 0, 16);
      shade.addColorStop(0, "rgba(10,14,20,0.42)");
      shade.addColorStop(1, "rgba(10,14,20,0)");
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, width, 16);
      for (const { x, y, w, h } of windows) for (const at of [x + 3, x + w - 5]) {
        const run = ctx.createLinearGradient(0, y + h + 5, 0, y + h + 46);
        run.addColorStop(0, "rgba(50,46,40,0.2)");
        run.addColorStop(1, "rgba(50,46,40,0)");
        ctx.fillStyle = run;
        ctx.fillRect(at, y + h + 5, 2.4, 41);
      }
    }
    windows.forEach(pane);
    if (livery.windows === "lounge") paintLounge(ctx, livery, glow);
    for (const { x, half, leaves, panes } of doors) {
      if (!glow) {
        ctx.fillStyle = livery.ribs ? "#b9bfc3" : "rgba(0,0,0,0.07)";
        ctx.fillRect(x - half, doorTop, half * 2, doorBottom - doorTop);
        if (livery.dots) halftone(ctx, livery.dots, x - half, doorTop, half * 2, doorBottom - doorTop, 17);
      }
      panes.forEach(pane);
      if (glow) continue;
      ctx.strokeStyle = "rgba(18,22,27,0.8)";
      ctx.lineWidth = 2;
      for (const leaf of leaves) ctx.strokeRect(leaf.from, doorTop, leaf.to - leaf.from, doorBottom - doorTop);
      // Rubber edges where the leaves meet, a finger grip, and the rail and step
      ctx.fillStyle = "#22272c";
      if (leaves.length > 1) ctx.fillRect(x - 2.5, doorTop, 5, doorBottom - doorTop);
      ctx.fillStyle = "rgba(20,24,28,0.45)";
      for (const leaf of leaves) ctx.fillRect(leaf.slide < 0 ? leaf.to - 13 : leaf.from + 8, 158, 5, 20);
      ctx.fillStyle = "#4c5359";
      ctx.fillRect(x - half - 3, doorTop - 4, half * 2 + 6, 4);
      ctx.fillStyle = "#c9b23e";
      ctx.fillRect(x - half, doorBottom - 3, half * 2, 3);
      // Lamp that lights while the doors are open, and stickers beside them
      ctx.fillStyle = "#7d2a1c";
      ctx.fillRect(x + half + 7, doorTop + 2, 5, 9);
      if (livery.vintage) continue;
      const first = x === doors[0].x;
      ctx.fillStyle = first ? "#2f6fb4" : "#e9edf0";
      ctx.fillRect(x + half + 5, 140, 10, 10);
      ctx.fillStyle = first ? "#fff" : "#39424b";
      ctx.fillRect(x + half + 8.5, 142.5, 3, 5);
    }
    if (livery.label && doors.length) paintDisplay(ctx, livery, windows, glow);
  });
}

function paintBody(ctx: CanvasRenderingContext2D, livery: Livery, steel: boolean) {
  const { width, height } = SIDE;
  if (steel) {
    // Fine lines left by brushing the steel
    const grain = seeded(77);
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = grain() < 0.5 ? "rgba(255,255,255,0.09)" : "rgba(50,60,70,0.07)";
      ctx.fillRect(grain() * width, grain() * height, 60 + grain() * 320, 0.7);
    }
  }
  if (livery.ribs) {
    for (let y = 168; y < 250; y += 9) {
      ctx.fillStyle = "rgba(60,70,80,0.3)";
      ctx.fillRect(0, y, width, 2);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(0, y + 2, width, 1.2);
    }
  }
  for (const [y, h, color] of livery.stripes) {
    ctx.fillStyle = color;
    ctx.fillRect(0, y, width, h);
  }
  if (livery.wave) {
    const [y, h] = livery.stripes[livery.stripes.length - 1];
    ctx.strokeStyle = livery.wave;
    ctx.lineWidth = 5;
    ctx.beginPath();
    // A whole number of waves, so they carry on along the next car
    for (let x = 0; x <= width; x += 8) ctx.lineTo(x, y + h / 2 + Math.sin((x / width) * Math.PI * 2 * 14) * h * 0.32);
    ctx.stroke();
  }
  if (livery.flecks) {
    const scatter = seeded(31);
    ctx.fillStyle = livery.flecks;
    for (let i = 0; i < 420; i++) {
      ctx.globalAlpha = 0.35 + scatter() * 0.65;
      ctx.beginPath();
      ctx.arc(scatter() * width, 34 + scatter() ** 0.6 * 214, 0.9 + scatter() ** 4 * 4, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (livery.rivets) {
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    for (const y of [20, 130, 246]) for (let x = 6; x < width; x += 14) ctx.fillRect(x, y, 3, 3);
    for (let x = 60; x < width; x += 250) for (let y = 26; y < 246; y += 12) ctx.fillRect(x, y, 3, 3);
  } else {
    // Seams between the panels
    for (let x = 128; x < width; x += 256) {
      ctx.fillStyle = "rgba(20,26,32,0.22)";
      ctx.fillRect(x, 0, 1.2, height);
      ctx.fillStyle = "rgba(255,255,255,0.25)";
      ctx.fillRect(x + 1.2, 0, 1, height);
    }
  }
  // Dust thrown up from the track
  const dirt = ctx.createLinearGradient(0, 190, 0, height);
  dirt.addColorStop(0, "rgba(60,48,36,0)");
  dirt.addColorStop(1, "rgba(60,48,36,0.3)");
  ctx.fillStyle = dirt;
  ctx.fillRect(0, 190, width, height - 190);
}

/** The lit destination display, and small print near each end of the car. */
function paintDisplay(ctx: CanvasRenderingContext2D, livery: Livery, windows: Pane[], glow: boolean) {
  const middle = windows.reduce((best, p) => (Math.abs(p.x + p.w / 2 - 1024) < Math.abs(best.x + best.w / 2 - 1024) ? p : best));
  const [x, w] = [middle.x + middle.w / 2, 112];
  ctx.fillStyle = glow ? "#000" : "#0b0d0f";
  ctx.beginPath();
  ctx.roundRect(x - w / 2, 21, w, 21, 3);
  ctx.fill();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold 16px ${JP_FONT}`;
  ctx.fillStyle = "#ffab33";
  ctx.fillText(livery.label, x, 32.5, w - 10);
  if (glow) return;
  const light = parseInt(livery.body.slice(1, 3), 16) > 128;
  ctx.fillStyle = light ? "rgba(30,36,44,0.75)" : "rgba(240,240,235,0.8)";
  ctx.font = "bold 12px sans-serif";
  for (const at of [70, 1978]) ctx.fillText(livery.code ?? "", at, 222);
}

/** Tall windows onto sofas and lamps, along the lounge of the night train. */
function paintLounge(ctx: CanvasRenderingContext2D, livery: Livery, glow: boolean) {
  const glass = (x: number, w: number, y: number, h: number, warm: boolean) => {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    const [top, bottom] = glow ? (warm ? ["#b89f78", "#6b5238"] : ["#5a4630", "#2c2118"]) : ["#75848f", "#1e262d"];
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    if (glow) return;
    ctx.strokeStyle = "#70787f";
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y, w, h);
  };
  for (const x of [56, 1888]) glass(x, 104, 40, 84, false);
  const [count, width, gap] = [5, 306, 14];
  const random = seeded(8);
  for (let i = 0; i < count; i++) {
    const x = 1024 - (count * (width + gap) - gap) / 2 + i * (width + gap);
    glass(x, width, 30, 142, true);
    if (!glow) {
      // The sky, reflected in the top of the glass
      const sky = ctx.createLinearGradient(x, 30, x + width * 0.7, 120);
      sky.addColorStop(0, "rgba(196,216,232,0.5)");
      sky.addColorStop(0.55, "rgba(150,176,200,0.12)");
      sky.addColorStop(1, "rgba(150,176,200,0)");
      ctx.fillStyle = sky;
      ctx.fillRect(x + 2, 32, width - 4, 138);
    }
    // Sofas along the bottom of the glass, with a lamp on every other table
    ctx.fillStyle = glow ? "#5a2a1c" : "#4d2a26";
    ctx.beginPath();
    ctx.roundRect(x + 16, 134, width - 32, 38, 12);
    ctx.fill();
    const lamp = x + width * [0.5, 0.32, 0.66, 0.42, 0.58][i];
    const drawn = 14 + random() * 20;
    const g = ctx.createRadialGradient(lamp, 106, 2, lamp, 106, 60);
    g.addColorStop(0, glow ? "rgba(255,226,160,1)" : "rgba(255,214,140,0.75)");
    g.addColorStop(1, "rgba(255,200,120,0)");
    ctx.fillStyle = g;
    ctx.fillRect(lamp - 60, 46, 120, 120);
    ctx.fillStyle = glow ? "#fff2cc" : "#f6dfa8";
    ctx.beginPath();
    ctx.moveTo(lamp - 9, 96);
    ctx.lineTo(lamp + 9, 96);
    ctx.lineTo(lamp + 17, 118);
    ctx.lineTo(lamp - 17, 118);
    ctx.fill();
    ctx.fillRect(lamp - 2, 118, 4, 18);
    // Curtains tied back at each side
    ctx.fillStyle = glow ? "#8a5a20" : "#b98a3c";
    for (const side of [-1, 1]) {
      const edge = side < 0 ? x + 4 : x + width - 4;
      ctx.beginPath();
      ctx.moveTo(edge, 34);
      ctx.quadraticCurveTo(edge - side * drawn, 70, edge - side * 12, 128);
      ctx.lineTo(edge, 168);
      ctx.fill();
    }
  }
  if (glow) return;
  ctx.fillStyle = "#e0b659";
  ctx.fillRect(0, 184, 2048, 5);
  ctx.font = `bold 34px ${JP_FONT}`;
  ctx.textAlign = "center";
  ctx.fillText(`★ ${livery.label} 展望ラウンジ ★`, 1024, 224);
}
