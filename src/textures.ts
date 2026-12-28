import * as THREE from "three";
import { seeded } from "./service.ts";

const JP_FONT = '"Yu Gothic", "Hiragino Sans", "Noto Sans JP", sans-serif';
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

export const stopMarker = () => plate("3", "#ffd23e", "#20232a", 100);
export const speedSign = (kmh: number) => plate(String(kmh), "#fafafa", "#16181d", 82);

export function carSide(doorsOpen: boolean, glow = false) {
  return canvasTexture(2048, 256, (ctx) => {
    const random = seeded(12);
    ctx.fillStyle = glow ? "#000" : "#c4c9cd";
    ctx.fillRect(0, 0, 2048, 256);
    if (!glow) {
      ctx.fillStyle = "rgba(70,80,90,0.22)";
      for (let y = 168; y < 250; y += 9) ctx.fillRect(0, y, 2048, 2);
      ctx.fillStyle = "#e4573d";
      ctx.fillRect(0, 8, 2048, 20);
      ctx.fillRect(0, 146, 2048, 16);
    }
    const pane = (x: number, w: number) => {
      const g = ctx.createLinearGradient(0, 46, 0, 134);
      if (glow) {
        g.addColorStop(0, "#fff3d6");
        g.addColorStop(1, "#a88d66");
      } else {
        g.addColorStop(0, "#5d6a74");
        g.addColorStop(1, "#252d34");
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, 46, w, 88);
      // Passengers, straps and rails seen through the glass
      for (let i = 0; i < w / 46; i++) {
        if (random() < 0.45) continue;
        const px = x + 20 + random() * (w - 40);
        ctx.fillStyle = glow ? "#3a2f26" : "#1b2026";
        ctx.beginPath();
        ctx.arc(px, 88, 11, 0, 7);
        ctx.fill();
        ctx.fillRect(px - 17, 98, 34, 36);
      }
      if (glow) return;
      ctx.strokeStyle = "#70787f";
      ctx.lineWidth = 4;
      ctx.strokeRect(x, 46, w, 88);
    };
    for (let i = 0; i < 4; i++) {
      const x = 256 + i * 512;
      if (doorsOpen) {
        ctx.fillStyle = glow ? "#ffedc6" : "#d9cfb8";
        ctx.fillRect(x - 68, 34, 136, 218);
        continue;
      }
      if (!glow) {
        ctx.fillStyle = "#b3b9be";
        ctx.fillRect(x - 68, 34, 136, 218);
      }
      pane(x - 56, 46);
      pane(x + 10, 46);
      if (!glow) {
        ctx.fillStyle = "#4b5259";
        ctx.fillRect(x - 2, 34, 4, 218);
        ctx.fillRect(x - 70, 34, 3, 218);
        ctx.fillRect(x + 67, 34, 3, 218);
      }
    }
    for (let i = 0; i < 3; i++) pane(350 + i * 512, 324);
    pane(34, 130);
    pane(1884, 130);
  });
}

export function carFront(glow = false) {
  return canvasTexture(512, 512, (ctx) => {
    ctx.fillStyle = glow ? "#000" : "#ccd1d5";
    ctx.fillRect(0, 0, 512, 512);
    if (!glow) {
      ctx.fillStyle = "#e4573d";
      ctx.fillRect(0, 316, 512, 44);
      const g = ctx.createLinearGradient(0, 90, 200, 300);
      g.addColorStop(0, "#53606c");
      g.addColorStop(0.5, "#161c23");
      g.addColorStop(1, "#0f1318");
      ctx.fillStyle = g;
      ctx.fillRect(28, 60, 456, 238);
      ctx.fillStyle = "#3a4148";
      ctx.fillRect(330, 60, 8, 238);
      ctx.strokeStyle = "#0d1013";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(180, 296);
      ctx.lineTo(90, 170);
      ctx.stroke();
      ctx.fillStyle = "#3c4349";
      ctx.fillRect(40, 392, 96, 50);
      ctx.fillRect(376, 392, 96, 50);
    }
    ctx.fillStyle = "#ffa62b";
    ctx.font = `bold 40px ${JP_FONT}`;
    ctx.textAlign = "center";
    ctx.fillText("各駅停車", 180, 108);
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

export function leafTexture(colors: string[]) {
  const random = seeded(colors.length * 7);
  return canvasTexture(256, 256, (ctx) => {
    for (let i = 0; i < 230; i++) {
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(random()) * 108;
      ctx.fillStyle = colors[Math.floor(random() * colors.length)];
      ctx.beginPath();
      ctx.ellipse(128 + Math.cos(angle) * radius, 128 + Math.sin(angle) * radius, 12, 6, random() * 3, 0, 7);
      ctx.fill();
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
