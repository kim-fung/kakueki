import * as THREE from "three";
import { seeded } from "./service.ts";

export const JP_FONT = '"Yu Gothic", "Hiragino Sans", "Noto Sans JP", sans-serif';
type Ctx = CanvasRenderingContext2D;

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext("2d")! };
}

function toTexture(canvas: HTMLCanvasElement, color = true) {
  const texture = new THREE.CanvasTexture(canvas);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function canvasTexture(width: number, height: number, draw: (ctx: Ctx) => void) {
  const { canvas, ctx } = createCanvas(width, height);
  draw(ctx);
  return toTexture(canvas);
}

/** Puts several pictures of the same size next to each other in one, so that things showing different ones can be drawn together. */
export function sideBySide(maps: THREE.CanvasTexture[]) {
  const { width, height } = maps[0].image as HTMLCanvasElement;
  return canvasTexture(width * maps.length, height, (ctx) => maps.forEach((map, i) => ctx.drawImage(map.image as HTMLCanvasElement, i * width, 0)));
}

/** Copies of a shape, each showing one of the pictures that are side by side. */
export const showing = (geometry: THREE.BufferGeometry, count: number) => Array.from({ length: count }, (_, picture) => {
  const copy = geometry.clone();
  const { uv } = copy.attributes;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (picture + uv.getX(i)) / count);
  return copy;
});

/** Speckled surface such as asphalt, ballast or concrete. */
export function grainTexture(base: string, specks: string[], count: number, size: number, extra?: (ctx: Ctx) => void) {
  const random = seeded(count);
  return canvasTexture(512, 512, (ctx) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = specks[Math.floor(random() * specks.length)];
      const r = size * (0.5 + random());
      ctx.beginPath();
      ctx.ellipse(random() * 512, random() * 512, r, r * (0.6 + random() * 0.4), random() * 3, 0, 7);
      ctx.fill();
    }
    extra?.(ctx);
  });
}

export type FacadeStyle = "apartment" | "office" | "glass" | "tile" | "old";
const CELL = 128;

/**
 * Eight bays by eight floors of building front. The bottom-left corner stays
 * plain so solid parts such as balconies can share the material.
 */
export function facadeTextures(style: FacadeStyle, seed: number) {
  const random = seeded(seed);
  const wall = createCanvas(1024, 1024);
  const glow = createCanvas(1024, 1024);
  const rough = createCanvas(1024, 1024);
  const map = wall.ctx;
  map.fillStyle = "#ececec";
  map.fillRect(0, 0, 1024, 1024);
  glow.ctx.fillStyle = "#000";
  glow.ctx.fillRect(0, 0, 1024, 1024);
  rough.ctx.fillStyle = "rgb(0,215,0)";
  rough.ctx.fillRect(0, 0, 1024, 1024);

  for (let i = 0; i < 5000; i++) {
    map.fillStyle = random() < 0.5 ? "rgba(0,0,0,0.035)" : "rgba(255,255,255,0.05)";
    map.fillRect(random() * 1024, random() * 1024, 2 + random() * 5, 2 + random() * 3);
  }
  if (style === "tile" || style === "apartment") {
    map.fillStyle = "rgba(60,50,45,0.1)";
    for (let y = 0; y < 1024; y += 4) map.fillRect(0, y, 1024, 1);
    for (let x = 0; x < 1024; x += 10) map.fillRect(x, 0, 1, 1024);
  }

  const home = ["#ffcf8a", "#ffdca8", "#fff0d4", "#f9c27a", "#dbe6ff"];
  const work = ["#eaf1ff", "#fff7e4", "#f4f6ff"];

  const pane = (x: number, y: number, w: number, h: number, lit: boolean, colors: string[]) => {
    const g = map.createLinearGradient(x, y, x + w * 0.4, y + h);
    g.addColorStop(0, "#66788a");
    g.addColorStop(0.45, "#33404d");
    g.addColorStop(1, "#1d262f");
    map.fillStyle = g;
    map.fillRect(x, y, w, h);
    rough.ctx.fillStyle = "rgb(0,22,60)";
    rough.ctx.fillRect(x, y, w, h);
    const curtain = colors === home ? random() : 1;
    if (curtain < 0.45) {
      const cw = w * (0.18 + random() * 0.25);
      map.fillStyle = "rgba(226,218,202,0.5)";
      map.fillRect(x, y, cw, h);
      map.fillRect(x + w - cw * 0.8, y, cw * 0.8, h);
    }
    if (!lit) return;
    const color = colors[Math.floor(random() * colors.length)];
    const light = glow.ctx.createLinearGradient(0, y, 0, y + h);
    light.addColorStop(0, color);
    light.addColorStop(1, "#6b4a2c");
    glow.ctx.globalAlpha = 0.55 + random() * 0.45;
    glow.ctx.fillStyle = light;
    glow.ctx.fillRect(x, y, w, h);
    glow.ctx.globalAlpha = 1;
    // Furniture and curtains give lit rooms some depth
    glow.ctx.fillStyle = "rgba(40,24,12,0.55)";
    glow.ctx.fillRect(x + random() * w * 0.6, y + h * (0.55 + random() * 0.2), w * 0.3, h * 0.45);
    if (curtain < 0.45) {
      glow.ctx.fillStyle = "rgba(150,90,45,0.45)";
      glow.ctx.fillRect(x, y, w * 0.26, h);
      glow.ctx.fillRect(x + w * 0.78, y, w * 0.22, h);
    }
  };
  const frame = (x: number, y: number, w: number, h: number, color = "#8b9096", width = 3) => {
    map.strokeStyle = color;
    map.lineWidth = width;
    map.strokeRect(x, y, w, h);
    // Shade under the lintel makes the window look recessed
    map.fillStyle = "rgba(0,0,0,0.38)";
    map.fillRect(x, y, w, 7);
    map.fillRect(x, y, 4, h);
  };
  const airCon = (x: number, y: number) => {
    map.fillStyle = "#d8d8d2";
    map.fillRect(x, y, 30, 22);
    map.strokeStyle = "#8d8f8e";
    map.lineWidth = 2;
    map.beginPath();
    map.arc(x + 12, y + 11, 8, 0, 7);
    map.stroke();
    map.fillStyle = "rgba(0,0,0,0.25)";
    map.fillRect(x, y + 22, 30, 4);
  };

  for (let row = 0; row < 8; row++) {
    const y = row * CELL;
    const floorLit = random() < 0.55;
    for (let col = 0; col < 8; col++) {
      const x = col * CELL;
      if (style === "apartment") {
        map.fillStyle = "rgba(0,0,0,0.2)";
        map.fillRect(x, y, CELL, 20);
        const lit = random() < 0.42;
        pane(x + 18, y + 24, 44, 88, lit, home);
        pane(x + 62, y + 24, 44, 88, lit, home);
        frame(x + 18, y + 24, 88, 88);
        map.fillRect(x + 60, y + 24, 3, 88);
        map.fillStyle = "#b9b6b0";
        map.fillRect(x, y + 12, 5, 116);
        if (random() < 0.7) airCon(x + 90, y + 98);
      } else if (style === "office") {
        map.fillStyle = "rgba(0,0,0,0.16)";
        map.fillRect(x, y + 98, CELL, 3);
        for (let i = 0; i < 2; i++) {
          const lit = floorLit ? random() < 0.85 : random() < 0.1;
          pane(x + i * 64 + 2, y + 32, 60, 62, lit, work);
          if (random() < 0.5) {
            map.fillStyle = "rgba(215,218,216,0.55)";
            map.fillRect(x + i * 64 + 2, y + 32, 60, 12 + random() * 30);
          }
          frame(x + i * 64 + 2, y + 32, 60, 62, "#6f757b");
        }
      } else if (style === "glass") {
        for (let i = 0; i < 2; i++) {
          pane(x + i * 64 + 1, y + 1, 62, 98, floorLit ? random() < 0.8 : random() < 0.08, work);
          const spandrel = map.createLinearGradient(0, y + 99, 0, y + 128);
          spandrel.addColorStop(0, "#3d4b58");
          spandrel.addColorStop(1, "#53636f");
          map.fillStyle = spandrel;
          map.fillRect(x + i * 64 + 1, y + 99, 62, 28);
          rough.ctx.fillStyle = "rgb(0,45,60)";
          rough.ctx.fillRect(x + i * 64 + 1, y + 99, 62, 28);
        }
        map.fillStyle = "#a9b0b5";
        map.fillRect(x, y, 3, CELL);
        map.fillRect(x, y + 98, CELL, 2);
      } else if (style === "tile") {
        pane(x + 32, y + 32, 64, 62, random() < 0.4, home);
        frame(x + 32, y + 32, 64, 62, "#d5d2cb", 4);
        map.fillStyle = "#7c8085";
        map.fillRect(x + 63, y + 32, 3, 62);
        map.fillStyle = "#c9c5bd";
        map.fillRect(x + 27, y + 95, 74, 6);
        map.fillStyle = "rgba(0,0,0,0.22)";
        map.fillRect(x + 27, y + 101, 74, 4);
        map.fillStyle = "rgba(40,30,25,0.08)";
        map.fillRect(x + 32, y + 105, 6 + random() * 30, 23);
      } else {
        const wide = random() < 0.5;
        const w = wide ? 78 : 46;
        pane(x + 22, y + 36, w, 58, random() < 0.45, home);
        frame(x + 22, y + 36, w, 58, "#8a8378", 4);
        if (random() < 0.5) {
          map.strokeStyle = "rgba(190,190,185,0.8)";
          map.lineWidth = 2;
          for (let i = 6; i < w; i += 9) {
            map.beginPath();
            map.moveTo(x + 22 + i, y + 60);
            map.lineTo(x + 22 + i, y + 96);
            map.stroke();
          }
        }
        if (random() < 0.6) airCon(x + 84, y + 100);
      }
    }
  }
  if (style === "old") {
    for (let i = 0; i < 70; i++) {
      const x = random() * 1024;
      const y = random() * 1024;
      const h = 40 + random() * 160;
      const stain = map.createLinearGradient(0, y, 0, y + h);
      stain.addColorStop(0, "rgba(50,45,38,0.2)");
      stain.addColorStop(1, "rgba(50,45,38,0)");
      map.fillStyle = stain;
      map.fillRect(x, y, 4 + random() * 14, h);
    }
    map.fillStyle = "#9b978e";
    for (let i = 0; i < 4; i++) map.fillRect(i * 256 + 8, 0, 7, 1024);
  }
  map.fillStyle = "#fff";
  map.fillRect(0, 1012, 12, 12);
  glow.ctx.fillStyle = "#000";
  glow.ctx.fillRect(0, 1012, 12, 12);
  rough.ctx.fillStyle = "rgb(0,210,0)";
  rough.ctx.fillRect(0, 1012, 12, 12);
  return { map: toTexture(wall.canvas), glow: toTexture(glow.canvas), rough: toTexture(rough.canvas, false) };
}

export const SHOP_ROWS = 4;

/** Four shopfronts stacked in one texture, with a matching glow layer. */
export function shopTextures() {
  const draw = (lit: boolean) => canvasTexture(1024, 1024, (ctx) => {
    const random = seeded(31);
    const structure = (color: string) => (lit ? "#000" : color);
    ctx.fillStyle = structure("#77736c");
    ctx.fillRect(0, 0, 1024, 1024);
    const label = (text: string, x: number, y: number, size: number, color: string) => {
      ctx.fillStyle = color;
      ctx.font = `bold ${size}px ${JP_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y);
    };
    const interior = (x: number, y: number, w: number, h: number, top: string, bottom: string) => {
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, top);
      g.addColorStop(1, bottom);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
    };
    const mullions = (x: number, y: number, w: number, h: number, step: number) => {
      ctx.fillStyle = structure("#50555b");
      for (let i = x; i <= x + w; i += step) ctx.fillRect(i - 3, y, 6, h);
      ctx.fillRect(x, y + h - 6, w, 6);
    };

    // Convenience store
    ctx.fillStyle = "#f2f5f2";
    ctx.fillRect(0, 6, 1024, 58);
    ctx.fillStyle = "#1c8a78";
    ctx.fillRect(0, 12, 1024, 12);
    ctx.fillStyle = "#f0a02c";
    ctx.fillRect(0, 50, 1024, 9);
    label("ほしみマート", 512, 37, 32, "#176b5e");
    interior(24, 70, 976, 180, "#fbfdff", "#b9c0bd");
    for (let shelf = 0; shelf < 3; shelf++) {
      for (let x = 40; x < 980; x += 13) {
        if (x > 430 && x < 600) continue;
        ctx.fillStyle = `hsl(${Math.floor(random() * 360)} 55% ${35 + random() * 30}%)`;
        ctx.fillRect(x, 128 + shelf * 36, 10, 24);
      }
    }
    mullions(24, 70, 976, 182, 122);

    // Ramen counter with fabric curtains
    ctx.fillStyle = structure("#3b2a20");
    ctx.fillRect(0, 256, 1024, 256);
    ctx.fillStyle = "#b22a1d";
    ctx.fillRect(60, 268, 904, 60);
    label("らーめん 星見軒", 512, 300, 44, "#fff1cf");
    interior(90, 340, 560, 166, "#ffd493", "#70401d");
    interior(700, 366, 230, 90, "#ffcf8c", "#8a5428");
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = lit ? "#6d1c10" : "#a5281a";
      ctx.fillRect(100 + i * 90, 340, 82, 56);
    }
    mullions(90, 340, 560, 168, 140);
    for (const x of [40, 676, 975]) {
      ctx.fillStyle = "#e8442a";
      ctx.beginPath();
      ctx.ellipse(x, 392, 20, 30, 0, 0, 7);
      ctx.fill();
    }

    // Pharmacy
    ctx.fillStyle = "#f7f7f2";
    ctx.fillRect(0, 518, 1024, 62);
    label("くすり つきみ薬局", 480, 550, 40, "#1d8a4c");
    ctx.fillStyle = "#1d8a4c";
    ctx.fillRect(850, 540, 44, 16);
    ctx.fillRect(864, 526, 16, 44);
    interior(20, 588, 984, 174, "#f8fbff", "#a9b3b8");
    for (let shelf = 0; shelf < 3; shelf++) {
      for (let x = 34; x < 990; x += 16) {
        if (x > 520 && x < 670) continue;
        ctx.fillStyle = `hsl(${Math.floor(random() * 360)} 45% ${45 + random() * 25}%)`;
        ctx.fillRect(x, 646 + shelf * 36, 13, 22);
      }
    }
    mullions(20, 588, 984, 176, 164);

    // Closed shutters and a stairwell
    ctx.fillStyle = structure("#8d8a83");
    ctx.fillRect(0, 768, 1024, 256);
    for (const x of [40, 380]) {
      ctx.fillStyle = structure("#a3a7a8");
      ctx.fillRect(x, 812, 310, 208);
      ctx.fillStyle = structure("#7d8284");
      for (let y = 812; y < 1020; y += 10) ctx.fillRect(x, y, 310, 2);
    }
    interior(740, 820, 110, 200, "#ffe1ae", "#7d5a37");
    ctx.fillStyle = structure("#5e6a72");
    ctx.fillRect(880, 826, 120, 194);
    ctx.fillStyle = structure("#e6e2d6");
    ctx.fillRect(40, 776, 650, 30);
    label("中村クリーニング", 365, 792, 24, structure("#3b5b86"));
  });
  return { map: draw(false), glow: draw(true) };
}

export function verticalSign(text: string, background: string, color: string) {
  return canvasTexture(128, 512, (ctx) => {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 128, 512);
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.strokeRect(8, 8, 112, 496);
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const chars = [...text];
    const gap = 470 / chars.length;
    ctx.font = `bold ${Math.min(92, gap * 0.9)}px ${JP_FONT}`;
    chars.forEach((c, i) => {
      // The long-vowel mark is drawn upright in vertical Japanese text.
      ctx.save();
      ctx.translate(64, 21 + gap * (i + 0.5));
      if (c === "ー") ctx.rotate(Math.PI / 2);
      ctx.fillText(c, 0, 0);
      ctx.restore();
    });
  });
}

export function billboard(text: string, sub: string, from: string, to: string) {
  return canvasTexture(512, 256, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 512, 256);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.font = `bold 84px ${JP_FONT}`;
    ctx.fillText(text, 256, 130);
    ctx.font = `600 34px ${JP_FONT}`;
    ctx.fillText(sub, 256, 196);
  });
}

export function stationSign(kanji: string, name: string) {
  return canvasTexture(512, 192, (ctx) => {
    ctx.fillStyle = "#f7f5ee";
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = "#e4573d";
    ctx.fillRect(0, 142, 512, 22);
    ctx.fillStyle = "#23262d";
    ctx.textAlign = "center";
    ctx.font = `bold 72px ${JP_FONT}`;
    ctx.fillText(kanji, 256, 82);
    ctx.font = `600 34px ${JP_FONT}`;
    ctx.fillText(name, 256, 126);
  });
}

/** Hanging sign that points to another line. */
export function transferSign(kanji: string, name: string, code: string, color: string) {
  return canvasTexture(512, 128, (ctx) => {
    ctx.fillStyle = "#1d2430";
    ctx.fillRect(0, 0, 512, 128);
    lineBadge(ctx, 18, 20, 88, code, color);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.font = `bold 50px ${JP_FONT}`;
    ctx.fillText(`${kanji} のりかえ`, 128, 66, 370);
    ctx.font = `600 28px ${JP_FONT}`;
    ctx.fillText(`Change for the ${name}`, 128, 106, 370);
  });
}

function lineBadge(ctx: Ctx, x: number, y: number, side: number, code: string, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, side, side);
  ctx.fillStyle = "#141a27";
  ctx.textAlign = "center";
  ctx.font = `800 ${side * 0.72}px ${JP_FONT}`;
  ctx.fillText(code, x + side / 2, y + side * 0.76);
}

/** Windows of a station hall above the tracks, with the station's name across the middle. */
export function concourseFront(kanji: string, name: string, lines: { kanji: string; code: string; color: string }[]) {
  return canvasTexture(1536, 160, (ctx) => {
    ctx.fillStyle = "#3b444c";
    ctx.fillRect(0, 0, 1536, 160);
    for (let x = 10; x < 1526; x += 50) {
      const g = ctx.createLinearGradient(0, 14, 0, 146);
      g.addColorStop(0, "#fff3d6");
      g.addColorStop(1, "#d8b98a");
      ctx.fillStyle = g;
      ctx.fillRect(x, 14, 44, 132);
      ctx.fillStyle = "rgba(40,48,58,0.35)";
      ctx.fillRect(x, 92, 44, 4);
    }
    ctx.fillStyle = "#17305c";
    ctx.fillRect(428, 0, 680, 160);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.font = `bold 78px ${JP_FONT}`;
    ctx.fillText(`${kanji}駅`, 690, 88);
    ctx.font = `600 34px ${JP_FONT}`;
    ctx.fillText(`${name} Station`, 690, 136);
    lines.forEach((line, i) => {
      lineBadge(ctx, 916, 16 + i * 68, 58, line.code, line.color);
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "left";
      ctx.font = `bold 34px ${JP_FONT}`;
      ctx.fillText(line.kanji, 988, 57 + i * 68);
    });
  });
}

export function departureBoard(destination: string) {
  return canvasTexture(512, 160, (ctx) => {
    ctx.fillStyle = "#0b0d10";
    ctx.fillRect(0, 0, 512, 160);
    ctx.font = `bold 44px ${JP_FONT}`;
    ctx.fillStyle = "#ffa62b";
    ctx.fillText("各駅停車", 24, 62);
    ctx.fillText("まもなく", 24, 128);
    ctx.fillStyle = "#79f08a";
    ctx.fillText(destination, 260, 62);
    ctx.fillStyle = "#ff6a4d";
    ctx.fillText("電車がきます", 220, 128);
  });
}

export function vendingMachine() {
  return canvasTexture(128, 224, (ctx) => {
    ctx.fillStyle = "#e9ecee";
    ctx.fillRect(0, 0, 128, 224);
    ctx.fillStyle = "#f9fdff";
    ctx.fillRect(10, 12, 108, 118);
    const random = seeded(4);
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = `hsl(${Math.floor(random() * 360)} 70% 45%)`;
        ctx.fillRect(15 + i * 12.5, 18 + row * 38, 9, 26);
      }
    }
    ctx.fillStyle = "#2f363d";
    ctx.fillRect(16, 178, 96, 28);
    ctx.fillStyle = "#c9372c";
    ctx.fillRect(10, 138, 108, 26);
  });
}

function plate(text: string, background: string, color: string, size: number) {
  return canvasTexture(128, 128, (ctx) => {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold ${size}px sans-serif`;
    ctx.fillText(text, 64, 70);
  });
}

/** Yellow and black board for track work. */
export function warningSign(top: string, bottom: string) {
  return canvasTexture(128, 128, (ctx) => {
    ctx.fillStyle = "#ffcf1f";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#17181b";
    for (let x = -20; x < 140; x += 26) {
      for (const y of [0, 112]) {
        ctx.beginPath();
        ctx.moveTo(x, y + 16);
        ctx.lineTo(x + 13, y + 16);
        ctx.lineTo(x + 26, y);
        ctx.lineTo(x + 13, y);
        ctx.fill();
      }
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold 46px ${JP_FONT}`;
    ctx.fillText(top, 64, 46);
    ctx.font = `bold 28px ${JP_FONT}`;
    ctx.fillText(bottom, 64, 88);
  });
}

/** Where the front of a train stops. The number is how many cars it has. */
export const stopMarker = (cars: number) => canvasTexture(128, 128, (ctx) => {
  ctx.fillStyle = "#ffd23e";
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = ctx.fillStyle = "#20232a";
  ctx.lineWidth = 5;
  ctx.strokeRect(5, 5, 118, 118);
  ctx.textAlign = "center";
  ctx.font = "bold 84px sans-serif";
  ctx.fillText(String(cars), 64, 80);
  ctx.font = `bold 26px ${JP_FONT}`;
  ctx.fillText(cars === 1 ? "両 CAR" : "両 CARS", 64, 112);
});
export const speedSign = (kmh: number) => plate(String(kmh), "#fafafa", "#16181d", 82);

/** Arm of a gradient post. Level track is marked L. */
export const gradeSign = (permille: number) => canvasTexture(192, 64, (ctx) => {
  ctx.fillStyle = "#f7f5ee";
  ctx.fillRect(0, 0, 192, 64);
  ctx.fillStyle = "#16181d";
  ctx.font = `bold 50px ${JP_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(permille ? String(Math.abs(permille)) : "L", 96, 35);
});

/** How a train is painted. Heights are in texture pixels from the roof down, out of 256. */
export interface Livery {
  body: string;
  stripes: [y: number, height: number, color: string][];
  /** Door centres in metres from the front of a 20 m car. */
  doors: number[];
  windows: "wide" | "band" | "small" | "ports" | "berths" | "lounge" | "round";
  label: string;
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

/** Dots in rows that grow until they join up at the bottom. */
function halftone(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, width: number, height: number, step: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.fillStyle = color;
  const rows = Math.ceil(height / step);
  for (let row = 0; row <= rows; row++) {
    for (let dx = (row % 2) * step * 0.5; dx < width + step; dx += step) {
      ctx.beginPath();
      ctx.arc(x + dx, y + row * step, step * (0.1 + 0.68 * (row / rows)), 0, 7);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function carSide(livery: Livery, doorsOpen: boolean, glow = false) {
  return canvasTexture(2048, 256, (ctx) => {
    const random = seeded(12);
    const metre = 102.4;
    ctx.fillStyle = glow ? "#000" : livery.body;
    ctx.fillRect(0, 0, 2048, 256);
    if (!glow) {
      if (livery.ribs) {
        ctx.fillStyle = "rgba(70,80,90,0.22)";
        for (let y = 168; y < 250; y += 9) ctx.fillRect(0, y, 2048, 2);
      }
      for (const [y, height, color] of livery.stripes) {
        ctx.fillStyle = color;
        ctx.fillRect(0, y, 2048, height);
      }
      if (livery.wave) {
        const [y, height] = livery.stripes[livery.stripes.length - 1];
        ctx.strokeStyle = livery.wave;
        ctx.lineWidth = 5;
        ctx.beginPath();
        // A whole number of waves, so they carry on along the next car
        for (let x = 0; x <= 2048; x += 8) ctx.lineTo(x, y + height / 2 + Math.sin((x / 2048) * Math.PI * 2 * 14) * height * 0.32);
        ctx.stroke();
      }
      if (livery.flecks) {
        const scatter = seeded(31);
        ctx.fillStyle = livery.flecks;
        for (let i = 0; i < 420; i++) {
          ctx.globalAlpha = 0.35 + scatter() * 0.65;
          ctx.beginPath();
          ctx.arc(scatter() * 2048, 34 + scatter() ** 0.6 * 214, 0.9 + scatter() ** 4 * 4, 0, 7);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      if (livery.rivets) {
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        for (const y of [20, 130, 246]) for (let x = 6; x < 2048; x += 14) ctx.fillRect(x, y, 3, 3);
        for (let x = 60; x < 2048; x += 250) for (let y = 26; y < 246; y += 12) ctx.fillRect(x, y, 3, 3);
      }
    }
    const pane = (x: number, w: number, y = 46, h = 88, warm = true) => {
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      if (glow) {
        g.addColorStop(0, warm ? "#fff3d6" : "#5a4630");
        g.addColorStop(1, warm ? "#a88d66" : "#2c2118");
      } else {
        g.addColorStop(0, "#5d6a74");
        g.addColorStop(1, "#252d34");
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, livery.windows === "round" ? Math.min(w, h) * 0.42 : 0);
      ctx.fill();
      // Passengers seen through the glass
      for (let i = 0; i < w / 46; i++) {
        if (random() < 0.45 || w < 60) continue;
        const px = x + 20 + random() * (w - 40);
        ctx.fillStyle = glow ? "#3a2f26" : "#1b2026";
        ctx.beginPath();
        ctx.arc(px, y + 42, 11, 0, 7);
        ctx.fill();
        ctx.fillRect(px - 17, y + 52, 34, h - 52);
      }
      if (glow) return;
      ctx.strokeStyle = livery.vintage ? "#6d4a2c" : "#70787f";
      ctx.lineWidth = livery.vintage ? 6 : 4;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, livery.windows === "round" ? Math.min(w, h) * 0.42 : 0);
      ctx.stroke();
    };
    /** Fills the wall between two doors with windows in the style of the train. */
    const windows = (from: number, to: number) => {
      const width = to - from;
      if (width < 60) return;
      if (livery.windows === "wide" || livery.windows === "band") {
        const [y, h] = livery.windows === "band" ? [52, 78] : [46, 88];
        const pieces = Math.max(1, Math.round(width / (livery.windows === "band" ? 190 : 340)));
        const gap = livery.windows === "band" ? 8 : 22;
        const w = (width - 40 - gap * (pieces - 1)) / pieces;
        for (let i = 0; i < pieces; i++) pane(from + 20 + i * (w + gap), w, y, h);
        return;
      }
      if (livery.windows === "round") {
        const pieces = Math.max(1, Math.round(width / 150));
        const w = (width - 28) / pieces - 14;
        for (let i = 0; i < pieces; i++) pane(from + 21 + i * (w + 14), w, 42, 94);
        return;
      }
      const pitch = { small: 96, ports: 104, berths: 128 }[livery.windows as "small" | "ports" | "berths"];
      const pieces = Math.floor((width - 16) / pitch);
      const start = from + (width - pieces * pitch) / 2;
      for (let i = 0; i < pieces; i++) {
        const w = pitch === 128 ? 84 : pitch - 34 + (livery.windows === "small" ? 8 : 0);
        const x = start + i * pitch + (pitch - w) / 2;
        // Some sleeping berths already have their curtains drawn
        const awake = livery.windows !== "berths" || random() < 0.5;
        pane(x, w, 48, livery.windows === "small" ? 78 : 62, awake);
        if (livery.windows === "small" && !glow) {
          ctx.fillStyle = "#6d4a2c";
          ctx.fillRect(x, 84, w, 5);
        }
      }
    };

    if (livery.windows === "lounge") {
      if (!livery.doors.length) for (const x of [56, 1888]) pane(x, 104, 40, 84, false);
      const [count, width, gap] = [5, 306, 14];
      for (let i = 0; i < count; i++) {
        const x = 1024 - (count * (width + gap) - gap) / 2 + i * (width + gap);
        pane(x, width, 30, 142);
        // Sofas along the bottom of the glass, with a lamp on every other table
        ctx.fillStyle = glow ? "#5a2a1c" : "#4d2a26";
        ctx.beginPath();
        ctx.roundRect(x + 16, 134, width - 32, 38, 12);
        ctx.fill();
        const lamp = x + width / 2;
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
          ctx.quadraticCurveTo(edge - side * 40, 70, edge - side * 12, 128);
          ctx.lineTo(edge, 168);
          ctx.fill();
        }
      }
      if (!glow) {
        ctx.fillStyle = "#e0b659";
        ctx.fillRect(0, 184, 2048, 5);
        ctx.font = `bold 34px ${JP_FONT}`;
        ctx.textAlign = "center";
        ctx.fillText("★ すばる 展望ラウンジ ★", 1024, 224);
      }
    }

    const half = livery.doors.length > 3 ? 68 : 56;
    const centres = livery.doors.map((d) => d * metre);
    let cursor = 0;
    for (const x of livery.windows === "lounge" ? [] : [...centres, 2048 + half]) {
      windows(cursor, x - half);
      cursor = x + half;
    }
    for (const x of centres) {
      if (doorsOpen) {
        ctx.fillStyle = glow ? "#ffedc6" : "#d9cfb8";
        ctx.fillRect(x - half, 34, half * 2, 218);
        continue;
      }
      if (!glow) {
        ctx.fillStyle = livery.ribs ? "#b3b9be" : "rgba(0,0,0,0.12)";
        ctx.fillRect(x - half, 34, half * 2, 218);
        if (livery.dots) halftone(ctx, livery.dots, x - half, 34, half * 2, 218, 17);
      }
      if (half > 60) {
        pane(x - 56, 46);
        pane(x + 10, 46);
      } else pane(x - 30, 60);
      if (!glow) {
        ctx.fillStyle = "#4b5259";
        if (half > 60) ctx.fillRect(x - 2, 34, 4, 218);
        ctx.fillRect(x - half - 2, 34, 3, 218);
        ctx.fillRect(x + half - 1, 34, 3, 218);
      }
    }
  });
}

export function carFront(livery: Livery, glow = false) {
  return canvasTexture(512, 512, (ctx) => {
    ctx.fillStyle = glow ? "#000" : livery.front ?? livery.body;
    ctx.fillRect(0, 0, 512, 512);
    const windscreen = (x: number, y: number, w: number, h: number) => {
      const g = ctx.createLinearGradient(0, y, 200, y + h);
      g.addColorStop(0, "#53606c");
      g.addColorStop(0.5, "#161c23");
      g.addColorStop(1, livery.mask);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
    };
    const lounge = livery.windows === "lounge";
    if (!glow) {
      if (livery.vintage || lounge) {
        ctx.fillStyle = livery.vintage ? livery.stripes[1][2] : livery.body;
        if (livery.vintage) ctx.fillRect(0, 300, 512, 212);
        else {
          ctx.fillRect(0, 0, 512, 250);
          ctx.fillRect(0, 430, 512, 82);
        }
        ctx.fillStyle = "#d8b257";
        ctx.fillRect(0, livery.vintage ? 292 : 250, 512, 8);
        for (const x of livery.vintage ? [42, 196, 350] : [48, 272]) windscreen(x, 128, livery.vintage ? 120 : 192, 124);
        ctx.strokeStyle = livery.vintage ? "#6d4a2c" : "#c9ccc8";
        ctx.lineWidth = 7;
        for (const x of livery.vintage ? [42, 196, 350] : [48, 272]) ctx.strokeRect(x, 128, livery.vintage ? 120 : 192, 124);
        if (livery.vintage) {
          ctx.fillStyle = "rgba(0,0,0,0.3)";
          for (let x = 10; x < 512; x += 16) for (const y of [310, 498]) ctx.fillRect(x, y, 4, 4);
          ctx.strokeStyle = "rgba(0,0,0,0.35)";
          ctx.lineWidth = 4;
          ctx.strokeRect(188, 116, 136, 390);
        }
      } else if (livery.dots) {
        // One dark sheet of glass from edge to edge, with the dots rising up it
        ctx.fillStyle = livery.mask;
        ctx.beginPath();
        ctx.roundRect(14, 34, 484, 400, 44);
        ctx.fill();
        windscreen(46, 132, 420, 164);
        halftone(ctx, livery.dots, 0, 300, 512, 212, 21);
      } else if (livery.wave) {
        // The band round the sides meets under a windscreen with rounded corners
        ctx.fillStyle = livery.stripes[1][2];
        ctx.fillRect(0, 336, 512, 58);
        ctx.strokeStyle = livery.wave;
        ctx.lineWidth = 8;
        ctx.beginPath();
        for (let x = 0; x <= 512; x += 4) ctx.lineTo(x, 365 + Math.sin((x / 512) * Math.PI * 4) * 17);
        ctx.stroke();
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(56, 62, 400, 244, 104);
        ctx.clip();
        windscreen(56, 62, 400, 244);
        ctx.restore();
      } else {
        for (const [y, height, color] of livery.stripes) {
          ctx.fillStyle = color;
          ctx.fillRect(0, (y / 256) * 440 + 70, 512, height * 2.4);
        }
        windscreen(28, 60, 456, 238);
        ctx.fillStyle = "#3a4148";
        ctx.fillRect(330, 60, 8, 238);
        ctx.fillStyle = "#3c4349";
        ctx.fillRect(40, 392, 96, 50);
        ctx.fillRect(376, 392, 96, 50);
      }
      ctx.strokeStyle = "#0d1013";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(180, livery.vintage || lounge ? 250 : 296);
      ctx.lineTo(90, 170);
      ctx.stroke();
    }
    ctx.textAlign = "center";
    if (lounge) {
      // Round headboard carried on named night trains
      ctx.fillStyle = glow ? "#4a4433" : "#1c2f66";
      ctx.beginPath();
      ctx.arc(256, 356, 78, 0, 7);
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = glow ? "#6a5a30" : "#e7c25a";
      ctx.stroke();
      ctx.fillStyle = "#fff3cf";
      ctx.font = `bold 44px ${JP_FONT}`;
      ctx.fillText(livery.label, 256, 384);
      for (const [x, y, r] of [[222, 318, 6], [256, 306, 8], [288, 322, 5], [240, 334, 4], [276, 336, 4]]) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 7);
        ctx.fill();
      }
      return;
    }
    if (livery.vintage && !glow) {
      ctx.fillStyle = "#fbf7ea";
      ctx.fillRect(200, 72, 112, 44);
    }
    ctx.fillStyle = livery.vintage ? (glow ? "#6a5a40" : "#22252a") : "#ffa62b";
    ctx.font = `bold 40px ${JP_FONT}`;
    ctx.fillText(livery.label, livery.vintage || livery.dots ? 256 : 180, livery.dots ? 112 : 108);
  });
}

/** Ripples as a normal map that repeats without a visible seam. */
export function rippleTexture() {
  const size = 256;
  const random = seeded(77);
  const waves = Array.from({ length: 34 }, () => {
    const scale = 1 + Math.floor(random() * 5) ** 2;
    const angle = random() * Math.PI * 2;
    return { x: Math.round(Math.cos(angle) * scale), y: Math.round(Math.sin(angle) * scale), phase: random() * 7, height: 1 / (1 + scale) ** 0.75 };
  });
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0;
      let dy = 0;
      for (const w of waves) {
        const slope = Math.cos(((x * w.x + y * w.y) / size) * Math.PI * 2 + w.phase) * w.height;
        dx += slope * w.x;
        dy += slope * w.y;
      }
      const length = Math.hypot(dx * 0.05, dy * 0.05, 1);
      const n = (y * size + x) * 4;
      data[n] = 128 + (dx * 0.05 / length) * 127;
      data[n + 1] = 128 + (dy * 0.05 / length) * 127;
      data[n + 2] = 128 + 127 / length;
      data[n + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export function tunnelSign(text: string) {
  return canvasTexture(512, 128, (ctx) => {
    ctx.fillStyle = "#6d665c";
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = "#3f3a33";
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 116);
    ctx.fillStyle = "#e9e2d2";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold 72px "Yu Mincho", "Hiragino Mincho ProN", serif`;
    ctx.fillText(text, 256, 68);
  });
}

/** A spray of leaves on fine twigs, with those underneath in shade. Narrow leaves hang down like bamboo, and blossom has five petals. */
export function leafTexture(colors: string[], { narrow = false, blossom = false, twig = "#4a3a2c" } = {}) {
  const random = seeded(colors.length * 7 + (narrow ? 1 : 0));
  return canvasTexture(512, 512, (ctx) => {
    const count = narrow ? 420 : 620;
    ctx.lineCap = "round";
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2 + random() * 0.4;
      const reach = 130 + random() * 80;
      ctx.strokeStyle = twig;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(256, 256);
      ctx.quadraticCurveTo(256 + Math.cos(angle + 0.3) * reach * 0.6, 256 + Math.sin(angle + 0.3) * reach * 0.6, 256 + Math.cos(angle) * reach, 256 + Math.sin(angle) * reach);
      ctx.stroke();
    }
    for (let i = 0; i < count; i++) {
      const around = random() * Math.PI * 2;
      // Uneven edges, so that a treetop doesn't look like it is made of circles
      const away = Math.sqrt(random()) * (196 + 34 * Math.sin(around * 5) + 14 * Math.sin(around * 11));
      const length = (narrow ? 30 : 17) * (0.75 + random() * 0.5);
      const width = narrow ? 4.2 : length * 0.42;
      const shade = blossom ? 0.78 + 0.26 * (i / count) : 0.55 + 0.5 * (i / count);
      const color = colors[Math.floor(random() * colors.length)];
      const [r, g, b] = [1, 3, 5].map((k) => Math.min(parseInt(color.slice(k, k + 2), 16) * shade, 255));
      ctx.save();
      ctx.translate(256 + Math.cos(around) * away, 256 + Math.sin(around) * away);
      ctx.rotate(narrow ? Math.PI / 2 + (random() - 0.5) * 1.5 : around + (random() - 0.5) * 2.4);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      if (blossom) {
        for (let petal = 0; petal < 5; petal++) {
          ctx.rotate((Math.PI * 2) / 5);
          ctx.beginPath();
          ctx.ellipse(length * 0.5, 0, length * 0.48, length * 0.33, 0, 0, 7);
          ctx.fill();
        }
        ctx.fillStyle = "#c9657f";
        ctx.beginPath();
        ctx.arc(0, 0, length * 0.15, 0, 7);
        ctx.fill();
        ctx.restore();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(-length, 0);
      ctx.quadraticCurveTo(-length * 0.1, -width * 1.6, length, 0);
      ctx.quadraticCurveTo(-length * 0.1, width * 1.6, -length, 0);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 230, 0.16)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-length * 0.8, 0);
      ctx.lineTo(length * 0.8, 0);
      ctx.stroke();
      ctx.restore();
    }
  });
}

export function glowTexture() {
  return canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.18, "rgba(255,255,255,0.45)");
    g.addColorStop(0.5, "rgba(255,255,255,0.1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

/** Broken-up streak used for light reflecting off a wet road. */
export function streakTexture() {
  const random = seeded(9);
  return canvasTexture(64, 512, (ctx) => {
    for (let y = 0; y < 512; y += 3) {
      const fade = Math.sin((Math.PI * y) / 512) ** 1.4 * (0.35 + random() * 0.65);
      const g = ctx.createLinearGradient(0, 0, 64, 0);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.5, `rgba(255,255,255,${fade})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect((random() - 0.5) * 10, y, 64, 3);
    }
  });
}
