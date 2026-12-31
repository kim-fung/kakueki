import { STAMP_STATIONS, type Stamp } from "./collection.ts";
import type { EventId } from "./events.ts";
import { LINE_COLORS } from "./map.ts";

/** Points of a star, for a polygon. */
const star = (x: number, y: number, r: number, points = 5, inner = 0.42) =>
  `<polygon fill="currentColor" stroke="none" points="${Array.from({ length: points * 2 }, (_, i) => {
    const [angle, reach] = [(i * Math.PI) / points - Math.PI / 2, i % 2 ? r * inner : r];
    return `${(x + Math.cos(angle) * reach).toFixed(1)},${(y + Math.sin(angle) * reach).toFixed(1)}`;
  }).join(" ")}"/>`;
const dot = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
const solid = (d: string) => `<path d="${d}" fill="currentColor" stroke="none"/>`;
const line = (d: string, width = 2.6) => `<path d="${d}" stroke-width="${width}"/>`;
const waves = (y: number, from = 26, count = 4) => line(`M${from} ${y}${"q4.2 -5 8.5 0t8.5 0".repeat(count)}`, 2.2);

/** What each station's stamp shows, drawn between 24 and 78 down a 120-wide square. */
const SCENES: Record<string, string> = {
  Hoshimachi: `${star(60, 46, 17)}${star(34, 38, 6)}${star(87, 36, 7)}${line("M28 76V64h9v-8h10v20M73 76V60h9v7h10v9M24 76h72")}`,
  Kawabata: `${line("M24 52h72M30 52l11-17h38l11 17M41 35l10 17 9-17 9 17 10-17M38 52v13M82 52v13")}${waves(68)}${waves(76)}`,
  Tsukimidai: `${dot(66, 43, 16)}${line("M24 78q36-18 72 0M34 74q-1-22 7-34M39 75q2-18 12-26M30 74q-4-12-3-22")}${solid("M41 40q5 2 3 12q-6-3-3-12zM51 49q5 3 1 11q-5-4-1-11zM27 52q4 3 1 10q-5-4-1-10z")}`,
  Hotarugaoka: `${line("M22 78q38-24 76 0M36 72l-4-15M42 69l1-17M82 71l5-15M76 68l-2-14")}${[[34, 38], [57, 48], [72, 32], [88, 46], [50, 28]].map(([x, y], i) => dot(x, y, 3.4) + (i % 2 ? "" : `<circle cx="${x}" cy="${y}" r="7.5" stroke-width="1.4" stroke-dasharray="2 3"/>`)).join("")}`,
  Subarudai: `${line("M34 62L48 46L62 52L70 36L88 42M62 52L74 66", 1.4)}${star(34, 62, 7, 4, 0.36)}${star(48, 46, 8, 4, 0.36)}${star(62, 52, 11, 4, 0.36)}${star(70, 36, 8, 4, 0.36)}${star(88, 42, 7, 4, 0.36)}${star(74, 66, 8, 4, 0.36)}`,
  Mikazukibashi: `${solid("M68 24a16 16 0 1 0 10 25a13.5 13.5 0 0 1-10-25z")}${line("M22 72q38-26 76 0M22 64q38-26 76 0M34 66v-7M47 61v-8M60 59v-8M73 61v-8M86 66v-7")}${waves(80, 35, 3)}`,
  Gingakoen: `${line("M60 50q5-6 11-1q5 7-4 13q-14 6-23-4q-7-14 9-23q21-7 34 8q7 14-4 25M60 50q-5 5-10 1", 3.2)}${dot(60, 50, 4)}${star(33, 34, 5)}${star(91, 68, 5)}${dot(32, 66, 2)}${dot(89, 33, 2)}`,
  "Shin-Hoshimi": `${solid("M36 52l36-20l7 12l-36 20z")}${line("M76 30l7 14M53 58l-9 20M55 58l10 20M54 58v20")}${star(90, 28, 6)}${line("M32 36h.1M44 28h.1M92 58h.1", 4.5)}`,
  Kazamizaka: `${line("M60 80V48M40 56h40M44 52l-6 4l6 4M76 52l6 4l-6 4")}${solid("M46 40q2-10 12-8q3-8 11-8l-1 4l6 1l-5 3q1 14-11 14q-9 0-12-6z")}${line("M22 72h18q6 0 5 5M98 70H80q-6 0-5 5", 2)}`,
  Shiomi: `${solid("M28 58h64l-9 13H38z")}${line("M56 58V28M56 30l22 18H56M70 58v-7h10v7")}${solid("M56 28l-13 5l13 5z")}${waves(78)}`,
  Kamomegaura: `${dot(82, 36, 8)}${line("M28 46q10-10 17 1q8-11 18-1M54 62q8-8 14 1q6-9 15-1M30 32q6-6 10 0q5-6 10 0", 3)}${waves(76)}`,
  Isonoki: `${line("M61 64q-4-14 3-30", 4)}${solid("M42 42q8-12 22-9q14-6 24 6q-8 5-23 3q-14 6-23 0zM36 54q9-8 22-3q3 6-6 7q-11 2-16-4zM66 53q10-6 20 0q-3 7-12 6q-7 0-8-6z")}${solid("M34 74q8-13 26-12q18-2 27 12z")}${waves(80, 26)}`,
  Todaimae: `${solid("M53 74l4-34h9l4 34zM56 37h11v-8H56zM54 28q7-8 15 0z")}${line("M50 33L26 25M50 35L26 43M73 33l22-8M73 35l22 8", 2)}${line("M34 76h52")}${waves(82, 43, 2)}`,
  Kasumidani: `${solid("M26 62L48 30L62 50L73 36L95 62z")}${`<path d="M22 58h30M60 58h34M30 66h52M26 74h24M58 74h36" stroke="#f3ead6" stroke-width="7"/>`}${line("M22 58h30M60 58h34M30 66h52M26 74h24M58 74h36", 2.6)}`,
  Takinoue: `${solid("M24 32h24q-2 18 2 40H26q4-22-2-40zM72 32h24q-6 20-2 40H70q4-22 2-40z")}${line("M53 28v40M60 26v44M67 28v40", 3)}${line("M44 78q4-6 9-1q6-7 13 0q6-6 10 1")}`,
  "Yukimi-Onsen": `${line("M38 60q-10 18 22 18t22-18", 4)}${line("M47 62q-6-8 0-15t0-15M60 66q-6-9 0-17t0-17M73 62q-6-8 0-15t0-15", 3.4)}${[[32, 34], [90, 36], [94, 58], [27, 52]].map(([x, y]) => line(`M${x - 4} ${y}h8M${x - 2} ${y - 3.5}l4 7M${x + 2} ${y - 3.5}l-4 7`, 1.6)).join("")}`,
  Sasamori: `${line("M42 80V26M60 80V24M79 80V28", 4)}${`<path d="M38 44h8M38 62h8M56 38h8M56 57h8M75 46h8M75 64h8" stroke="#f3ead6" stroke-width="2.4"/>`}${solid("M44 38q10-6 15 1q-9 5-15-1zM62 50q8-8 15-3q-6 8-15 3zM40 52q-10-2-14 6q10 2 14-6zM81 40q8-8 16-2q-7 7-16 2zM81 58q9-3 13 4q-9 3-13-4z")}`,
  Kitsunebi: `${solid("M40 28l11 11h18l11-11l3 24q-5 15-23 22q-18-7-23-22z")}${`<path d="M46 50l8 4M74 50l-8 4M57 66l3 3l3-3" stroke="#f3ead6" stroke-width="3"/>`}${solid("M27 66q-8-8 0-19q1 6 4 8q5 7-4 11zM93 66q8-8 0-19q-1 6-4 8q-5 7 4 11z")}${line("M34 80h52", 2.4)}`,
  Akariza: `${line("M24 76h72M30 76V44h16v32M74 76V36h16v40M46 60h28M35 51h6M35 59h6M79 44h6M79 52h6M79 60h6", 2.4)}${solid("M52 58l2-14l-1-7l5 4h6l5-4l-1 7l3 14z")}${dot(60, 30, 3)}${star(38, 34, 5)}`,
  Shiromi: `${solid("M60 24l12 9H48zM42 47q6-3 8-10h20q2 7 8 10zM33 63q7-3 9-11h36q2 8 9 11z")}${line("M51 37h18M46 50h28M41 66v3h38v-3", 2.4)}${solid("M38 66h44l6 12H32z")}${waves(84, 34, 3)}`,
  Teramachi: `${line("M60 20v8M57 24h6", 2.4)}${[[34, 15], [43, 18], [52, 21], [61, 24], [70, 27]].map(([y, w]) => solid(`M${60 - w} ${y}q${w * 0.6}-1 ${w}-6q${w * 0.4} 5 ${w} 6z`) + line(`M${60 - w * 0.5} ${y}v3M${60 + w * 0.5} ${y}v3`, 2.4)).join("")}${line("M40 76h40")}`,
  Karakuricho: `${line("M46 34h28v18H46zM60 34v-7M42 56h36v16H42zM36 58v12M84 58v12M50 72v7M70 72v7", 3)}${dot(60, 25, 3)}${dot(53, 42, 3)}${dot(67, 42, 3)}${line("M54 48h12M50 64h20", 2.4)}${star(32, 34, 5)}${star(90, 38, 4)}`,
};

const FRAMES = [
  (grow: number) => `<circle cx="60" cy="60" r="${56 - grow}"/>`,
  (grow: number) => `<rect x="${6 + grow}" y="${6 + grow}" width="${108 - grow * 2}" height="${108 - grow * 2}" rx="${16 - grow}"/>`,
  (grow: number) => `<polygon points="${Array.from({ length: 8 }, (_, i) => {
    const angle = ((i + 0.5) * Math.PI) / 4;
    return `${(60 + Math.cos(angle) * (60 - grow * 1.1)).toFixed(1)},${(60 + Math.sin(angle) * (60 - grow * 1.1)).toFixed(1)}`;
  }).join(" ")}"/>`,
];

/** Roughens the ink so that a stamp looks pressed on by hand. Goes on the page once. */
export const INK = `<svg width="0" height="0" aria-hidden="true" style="position:absolute"><filter id="ink" x="-5%" y="-5%" width="110%" height="110%">
  <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="grain"/>
  <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -5 3.95" result="holes"/>
  <feComposite in="SourceGraphic" in2="holes" operator="in"/></filter></svg>`;

/** Darker versions of the line colours, which read as ink on paper. */
const INKS: Record<string, string> = { hoshimi: "#c23a22", shiokaze: "#0f6f86", yukimi: "#6146b8", tenku: "#2c7a45" };

export const hasScene = (station: string) => station in SCENES;

/** The stamp for working a whole day, with the sun and the moon over a train. `day` is a date like "2027-01-05". */
export function dayStamp(day: string, star5 = false) {
  const [year, month, date] = day.split("-").map(Number);
  return `<svg viewBox="0 0 120 120" aria-hidden="true"><rect width="120" height="120" rx="6" fill="#f3ead6"/>
    <g filter="url(#ink)" transform="rotate(-5 60 60) translate(60 60) scale(0.93) translate(-60 -60)" color="#1f3f7a" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      <g stroke-width="4">${FRAMES[0](2)}</g><g stroke-width="1.4">${FRAMES[0](7)}</g>
      ${dot(34, 40, 7)}${line(Array.from({ length: 8 }, (_, i) => {
        const [x, y] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)];
        return `M${(34 + x * 10).toFixed(1)} ${(40 + y * 10).toFixed(1)}L${(34 + x * 13.5).toFixed(1)} ${(40 + y * 13.5).toFixed(1)}`;
      }).join(""), 2)}
      ${solid("M88 29a11 11 0 1 0 7 17.500a9.300 9.300 0 0 1-7-17.500z")}${star(60, 24, 4.5)}${star(74, 31, 3)}${star(46, 29, 3)}
      ${line("M22 66q38-30 76 0", 1.4)}
      ${solid("M30 58q0-5 5-5h40q9 0 14 12l1 4q0 3-3 3H33q-3 0-3-3z")}<path d="M36 57h9v6h-9zM49 57h9v6h-9zM62 57h9v6h-9zM76 57q5 1 8 6h-8z" fill="#f3ead6" stroke="none"/>
      ${line("M20 75.500h80", 2)}
      <text x="60" y="91" text-anchor="middle" font-size="14" font-weight="800" fill="currentColor" stroke="none" lang="ja">一日乗務</text>
      <text x="60" y="102" text-anchor="middle" font-size="8.5" font-weight="700" fill="currentColor" stroke="none">${year}.${month}.${date}</text>
    </g>${star5 ? `<g transform="translate(103 17)" color="#c98a12">${star(0, 0, 14)}</g>` : ""}</svg>`;
}

/** What the stamp of each event shows, and its colour. */
const SEASONAL: Record<EventId, [ink: string, scene: string]> = {
  newyear: ["#b3262e", `${line("M42 74V34l9 7v33M56 74V24l9 8v42M70 74V40l8 6v28", 3)}${solid("M34 78q-6-14 3-22q0 8 5 12q-1-12 7-17q-1 12 4 17h14q5-5 4-17q8 5 7 17q5-4 5-12q9 8 3 22z")}${dot(90, 32, 8)}`],
  hanami: ["#c0426b", `${[0, 1, 2, 3, 4].map((i) => `<path transform="rotate(${i * 72} 60 52)" d="M60 50q-11-9-8-21l5 3l3-5l3 5l5-3q3 12-8 21z" fill="currentColor" stroke="none"/>`).join("")}<circle cx="60" cy="52" r="4" fill="#f3ead6" stroke="none"/>${solid("M28 34q7-1 8 7q-8 0-8-7zM86 70q8-1 8 7q-8 1-8-7zM30 70q7 0 6 7q-7-1-6-7z")}`],
  hanabi: ["#1f5fa8", `${Array.from({ length: 12 }, (_, i) => { const [x, y] = [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)]; return line(`M${(60 + x * 9).toFixed(1)} ${(48 + y * 9).toFixed(1)}L${(60 + x * 20).toFixed(1)} ${(48 + y * 20).toFixed(1)}`) + dot(60 + x * 25, 48 + y * 25, 2.2); }).join("")}${dot(60, 48, 3.5)}${star(90, 70, 6)}${star(30, 72, 5)}`],
  tsukimi: ["#8a5a14", `<circle cx="66" cy="44" r="19" fill="currentColor" stroke="none"/><path d="M58 52q-3-7 3-9l-2-9q4 0 4 8l3-8q4 2 0 9q6 3 3 9z" fill="#f3ead6" stroke="none"/>${line("M26 80q3-22 14-38M32 80q2-16 14-26")}${solid("M38 44q8-10 14-8q-3 9-14 8zM45 55q8-8 13-5q-4 8-13 5z")}${dot(84, 76, 4)}${dot(93, 76, 4)}${dot(88.500, 69, 4)}`],
};

/** The stamp for an event, or its outline until its mission is complete. */
export function eventStamp({ id, japanese }: { id: EventId; japanese: string }, stamped: boolean) {
  const [ink, scene] = SEASONAL[id];
  const text = (y: number, fill: string) => `<text x="60" y="${y}" text-anchor="middle" font-size="15" font-weight="800" fill="${fill}" stroke="none" lang="ja">${japanese}</text>`;
  if (!stamped) return `<svg viewBox="0 0 120 120" aria-hidden="true" fill="none"><g stroke="#8b93a6" stroke-width="2.5" stroke-dasharray="6 6" opacity="0.6">${FRAMES[0](4)}</g>${text(66, "#c3c8d2")}</svg>`;
  return `<svg viewBox="0 0 120 120" aria-hidden="true"><rect width="120" height="120" rx="6" fill="#f3ead6"/>
    <g filter="url(#ink)" transform="rotate(4 60 60) translate(60 60) scale(0.93) translate(-60 -60)" color="${ink}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      <g stroke-width="4">${FRAMES[0](2)}</g><g stroke-width="1.4">${FRAMES[0](7)}</g>
      <g transform="translate(60 50) scale(0.92) translate(-60 -52)">${scene}</g>${text(96, "currentColor")}</g></svg>`;
}

/** The rubber stamp of a station, on a scrap of paper. */
export function stampPicture(name: string, stamp?: Stamp) {
  const at = STAMP_STATIONS.findIndex((s) => s.name === name);
  const { kanji, line: id } = STAMP_STATIONS[at];
  const frame = FRAMES[at % FRAMES.length];
  if (!stamp) {
    return `<svg viewBox="0 0 120 120" aria-hidden="true" fill="none"><g stroke="${LINE_COLORS[id]}" stroke-width="2.5" stroke-dasharray="6 6" opacity="0.55">${frame(4)}</g>
      <text x="60" y="${kanji.length > 3 ? 66 : 68}" text-anchor="middle" font-size="${kanji.length > 3 ? 19 : 23}" font-weight="700" fill="#c3c8d2" lang="ja">${kanji}</text></svg>`;
  }
  const [year, month, day] = stamp.day.split("-").map(Number);
  return `<svg viewBox="0 0 120 120" aria-hidden="true"><rect width="120" height="120" rx="6" fill="#f3ead6"/>
    <g filter="url(#ink)" transform="rotate(${((at * 37) % 13) - 6} 60 60) translate(60 60) scale(0.93) translate(-60 -60)" color="${INKS[id]}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      <g stroke-width="4">${frame(2)}</g><g stroke-width="1.4">${frame(7)}</g>
      <g transform="translate(60 50) scale(0.8) translate(-60 -52)">${SCENES[name]}</g>
      <text x="60" y="89" text-anchor="middle" font-size="${kanji.length > 3 ? 15 : 17}" font-weight="800" fill="currentColor" stroke="none" lang="ja">${kanji}</text>
      <text x="60" y="101" text-anchor="middle" font-size="8.5" font-weight="700" fill="currentColor" stroke="none">${year}.${month}.${day}</text>
    </g>${stamp.perfect ? `<g transform="translate(103 17)" color="#c98a12">${star(0, 0, 14)}</g>` : ""}</svg>`;
}
