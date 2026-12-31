import { FLEET } from "./fleet.ts";
import type { Service } from "./service.ts";
import type { Sim } from "./sim.ts";
import { ROUTES, otherEnd, type RouteId } from "./track.ts";

export const LINE_COLORS: Record<RouteId, string> = { hoshimi: "#ff7a5c", shiokaze: "#3fc1d1", yukimi: "#b9a5ff", tenku: "#7fd68a" };
export const LINE_CODES: Record<RouteId, string> = { hoshimi: "H", shiokaze: "S", yukimi: "Y", tenku: "T" };

/** The map's drawing area. */
export const MAP = { top: -96, width: 1070, height: 616 };

/** Corners of each line on the map, with stations spaced evenly along it. A third number marks a station. */
const PATHS: Record<RouteId, [x: number, y: number, station?: number][]> = {
  // West to east through the city
  hoshimi: [
    [176, 100, 0], [296, 100, 1], [315, 100], [395, 180, 2], [510, 180, 3], [625, 180, 4], [763, 180, 5], [793, 180], [843, 230], [874, 230, 6], [992, 230, 7],
  ],
  // Down from the hills, across the Hoshimi Line and along the sea
  shiokaze: [
    [829, 64, 0], [763, 130], [763, 180, 1], [763, 306], [740, 329, 2], [639, 430], [621, 430, 3], [481, 430, 4], [340, 430, 5],
  ],
  // From the last stop on the coast, the long way round through the mountains to Tsukimidai, then north into the hills
  yukimi: [
    [340, 430, 0], [222, 430, 1], [190, 430], [145, 385], [145, 357, 2], [145, 285], [174, 256, 3], [205, 225], [285, 225, 4], [350, 225], [395, 180, 5], [455, 120], [455, 66, 6],
  ],
  // South to north through the centre, then east over the hills
  tenku: [
    [580, 285, 0], [625, 240], [625, 180, 1], [625, 62, 2], [625, 20], [665, -20], [710, -20, 3], [745, -20], [829, 64, 4], [859, 94], [947, 94, 5],
  ],
};

/** Where each line's name goes, and which side of the dots its station names are on. */
const LEGENDS: Record<RouteId, [x: number, y: number]> = { hoshimi: [62, -76], shiokaze: [62, -46], yukimi: [62, -16], tenku: [62, 14] };
type Side = "above" | "below" | "left" | "right";
const SIDES: Record<RouteId, Partial<Record<number, Side>>> = {
  hoshimi: { 5: "right" }, shiokaze: { 0: "right", 2: "left", 3: "below" }, yukimi: { 2: "left", 3: "left", 6: "left" }, tenku: { 0: "left", 2: "left", 5: "below" },
};

/** Where a train at a distance along the line sits on the map. */
export function mapPoint(route: RouteId, s: number): [number, number] {
  const { stations } = ROUTES[route].data;
  const path = PATHS[route];
  const at = Math.min(Math.max(s, stations[0].stop), stations[stations.length - 1].stop);
  const leg = Math.max(stations.findIndex((station) => station.stop >= at), 1);
  const [from, to] = [leg - 1, leg].map((station) => path.findIndex((p) => p[2] === station));
  const points = path.slice(from, to + 1);
  const lengths = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
  const [a, b] = [stations[leg - 1].stop, stations[leg].stop];
  let left = ((at - a) / (b - a)) * lengths.reduce((sum, l) => sum + l, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (left > lengths[i] && i < lengths.length - 1) {
      left -= lengths[i];
      continue;
    }
    const t = left / lengths[i];
    return [points[i][0] + (points[i + 1][0] - points[i][0]) * t, points[i][1] + (points[i + 1][1] - points[i][1]) * t];
  }
  return [points[0][0], points[0][1]];
}

/** City blocks behind the lines, kept off the mountains and the sea. */
const STREETS = [
  ...[-40, 40, 130, 230].map((y) => `M430 ${y} H1060`), "M430 300 H790 M430 370 H700", ...[450, 560, 690].map((x) => `M${x} -84 V${x > 640 ? 370 : 410}`),
  ...[790, 890, 990].map((x) => `M${x} -84 V${290 - (x - 790) / 8}`), "M100 60 H330 M100 140 H330 M150 40 V160 M236 40 V160",
].join(" ");

export const stationCode = (id: RouteId, station: number) => `${LINE_CODES[id]}${String(station + 1).padStart(2, "0")}`;

/** A line on the map, with its corners rounded off. */
function trace(path: [x: number, y: number, station?: number][]) {
  return path.map(([x, y], i) => {
    if (!i) return `M${x} ${y}`;
    if (i === path.length - 1) return `L${x} ${y}`;
    const [a, b] = [path[i - 1], path[i + 1]].map(([px, py]) => {
      const length = Math.hypot(px - x, py - y);
      const reach = Math.min(16, length / 2) / length;
      return `${+(x + (px - x) * reach).toFixed(1)} ${+(y + (py - y) * reach).toFixed(1)}`;
    });
    return `L${a} Q${x} ${y} ${b}`;
  }).join(" ");
}

const FONT = `font-family="system-ui, 'Yu Gothic UI', 'Hiragino Sans', sans-serif"`;

/** Every line as a metro map. Give it a journey to mark the stops and the trains. */
export function metroMap(journey?: { service: Pick<Service, "route" | "train">; sim?: Sim }) {
  const line = (id: RouteId) => {
    const { data } = ROUTES[id];
    const path = PATHS[id];
    const color = LINE_COLORS[id];
    const served = journey?.service.route === id ? FLEET[journey.service.train].stops[id] : undefined;
    const faded = journey && !served;
    const stations = path.filter((p) => p[2] !== undefined).map(([x, y, index]) => {
      if (data.transfers.some((t) => t.station === index)) return "";
      const { name, kanji } = data.stations[index!];
      const skipped = served && !served.includes(index!);
      const places: Record<Side, [number, number, string]> = {
        above: [x, y - 36, "middle"], below: [x, y + 28, "middle"], left: [x - 20, y - 2, "end"], right: [x + 20, y - 2, "start"],
      };
      const [tx, ty, anchor] = places[SIDES[id][index!] ?? "above"];
      return `<circle cx="${x}" cy="${y}" r="${skipped ? 5 : 9}" fill="${skipped ? color : "#fff"}" stroke="${skipped ? "#141a27" : color}" stroke-width="${skipped ? 2 : 5}"/>
        <text x="${tx}" y="${ty}" text-anchor="${anchor}" font-size="14" font-weight="700" fill="#f8f4ec"${skipped ? ' opacity="0.6"' : ""}>${name}</text>
        <text x="${tx}" y="${ty + 16}" text-anchor="${anchor}" font-size="13" fill="#c3c8d2"${skipped ? ' opacity="0.6"' : ""}>${kanji} ${stationCode(id, index!)}</text>`;
    }).join("");
    const [bx, by] = LEGENDS[id];
    return `<g${faded ? ' opacity="0.45"' : ""}>
      <path d="${trace(path)}" fill="none" stroke="#141a27" stroke-width="15" stroke-linecap="round"/>
      <path d="${trace(path)}" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round"/>
      ${stations}
      <rect x="${bx - 40}" y="${by - 4}" width="26" height="26" rx="6" fill="${color}"/>
      <text x="${bx - 27}" y="${by + 15}" text-anchor="middle" font-size="16" font-weight="800" fill="#141a27">${LINE_CODES[id]}</text>
      <text x="${bx - 6}" y="${by + 15}" font-size="15" font-weight="700" fill="${color}">${data.name}</text>
      <text x="${bx + 104}" y="${by + 15}" font-size="13" fill="#c3c8d2">${data.kanji}</text></g>`;
  };
  /** One wide ring for a station that two lines share, listed once from whichever line comes first. */
  const ids = Object.keys(ROUTES) as RouteId[];
  const interchanges = ids.flatMap((id) => PATHS[id].flatMap(([x, y, index]) => {
    const { stations, transfers } = ROUTES[id].data;
    const met = transfers.filter((t) => t.station === index && ids.indexOf(t.line) > ids.indexOf(id));
    if (!met.length) return [];
    const codes = [stationCode(id, index!), ...met.map((t) => stationCode(t.line, otherEnd(id, t).station))];
    const side = SIDES[id][index!];
    const [tx, ty, anchor] = side === "above" ? [x, y - 60, "middle"] : side === "below" ? [x, y + 34, "middle"] : side === "right" ? [x + 26, y - 50, "start"] : [x + 18, y + 27, "start"];
    return [`<circle cx="${x}" cy="${y}" r="15" fill="#141a27"/><circle cx="${x}" cy="${y}" r="11" fill="#fff" stroke="#f8f4ec" stroke-width="5"/><circle cx="${x}" cy="${y}" r="6" fill="#141a27"/>
      <text x="${tx}" y="${ty}" text-anchor="${anchor}" font-size="14" font-weight="700" fill="#f8f4ec">${stations[index!].name}</text>
      <text x="${tx}" y="${ty + 16}" text-anchor="${anchor}" font-size="13" fill="#c3c8d2">${stations[index!].kanji} ${codes.join(" ")}</text>
      <text x="${tx}" y="${ty + 32}" text-anchor="${anchor}" font-size="12" fill="#c3c8d2">Change here のりかえ</text>`];
  })).join("");
  const sim = journey?.sim;
  const train = (s: number, own: boolean) => {
    const [x, y] = mapPoint(sim!.service.route, s);
    // Beside the train where the line climbs the map, and below it elsewhere
    const [[ax, ay], [bx, by]] = [s - 15, s + 15].map((at) => mapPoint(sim!.service.route, at));
    const place = Math.abs(by - ay) > Math.abs(bx - ax) / 2 ? 'x="22" y="5"' : 'y="38" text-anchor="middle"';
    return own
      ? `<g transform="translate(${x} ${y})"><circle r="17" fill="#ffd23e" opacity="0.35"/><circle r="10" fill="#ffd23e" stroke="#141a27" stroke-width="3"/>
        <text ${place} font-size="14" font-weight="700" fill="#ffd23e" stroke="#141a27" stroke-width="4" paint-order="stroke">You are here</text></g>`
      : `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" rx="3" fill="#cfd6e2" stroke="#141a27" stroke-width="2"/>`;
  };
  const others = sim ? [sim.leader, sim.opposing].flatMap((t) => (t && !t.gone ? [train(sim.route.along(t.position), false)] : [])).join("") : "";
  const label = sim ? "Map of every line showing where your train is" : "Map of the Hoshimi, Shiokaze, Yukimi and Tenku lines, which meet at Tsukimidai, Subarudai, Mikazukibashi, Kazamizaka and Todaimae";
  const { top, width, height } = MAP;
  // The rivers pass under the lines where the bridges are
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${top} ${width} ${height}" role="img" aria-label="${label}" ${FONT}>
    <rect y="${top}" width="${width}" height="${height}" rx="12" fill="#141a27"/>
    <path d="M0 486 Q70 472 150 480 T330 478 T500 474 C620 474 660 456 710 410 S800 336 890 316 S1000 294 1070 292 V508 Q1070 520 1058 520 H12 Q0 520 0 508Z" fill="#1d4a66"/>
    <path d="${STREETS}" fill="none" stroke="#1d2536" stroke-width="3"/>
    <path d="M22 408 L52 356 L78 392 L118 262 L146 318 L186 190 L222 262 L246 226 L290 330 L312 306 L352 408Z" fill="#222c46"/>
    <path d="M186 190 L171 238 L182 231 L190 243 L206 230Z M118 262 L106 301 L116 294 L128 282Z M52 356 L40 382 L50 378 L62 370Z" fill="#46527a"/>
    <path d="M212 196 Q262 150 318 152 T348 60 T352 ${top}" fill="none" stroke="#1d4a66" stroke-width="11" stroke-linecap="round"/>
    <path d="M60 330 Q100 306 146 318 T260 338 T436 376" fill="none" stroke="#1d4a66" stroke-width="11" stroke-linecap="round"/>
    <path d="M664 ${top} Q640 -40 668 10 T692 180 Q690 300 560 336 T408 430 V480" fill="none" stroke="#1d4a66" stroke-width="20"/>
    <text x="800" y="452" text-anchor="middle" font-size="14" fill="#9cc6da" letter-spacing="3">Shiokaze Bay 潮風湾</text>
    <path d="M290 480 l4 -26 h8 l4 26z M292 452 h12 v-7 h-12z" fill="#f8f4ec"/>
    ${ids.map(line).join("")}${interchanges}${others}${sim ? train(sim.route.along(sim.position), true) : ""}</svg>`;
}

/** The strip along the top of the display, like the one above the doors of a real train. */
export class LineStrip {
  private root: HTMLElement;
  private own!: HTMLElement;
  private other!: HTMLElement;
  private done!: HTMLElement;
  private marks: [index: number, element: HTMLElement][] = [];
  private state = "";

  constructor(root: HTMLElement) {
    this.root = root;
  }

  private share({ route, stops }: Sim, s: number) {
    const { stations } = route.data;
    const [from, to] = [stations[stops[0]].stop, stations[stops[stops.length - 1]].stop];
    return (s - from) / (to - from);
  }

  build(sim: Sim) {
    const { data } = sim.route;
    const [start, end] = [sim.stops[0], sim.stops[sim.stops.length - 1]];
    this.root.style.setProperty("--route", LINE_COLORS[data.id]);
    this.root.innerHTML = `<div class="rail"><i class="done"></i><i class="other"></i>${data.stations.slice(start, end + 1).map((station, i) =>
      `<span class="stop${sim.stops.includes(start + i) ? "" : " skipped"}" style="left:${this.share(sim, station.stop) * 100}%"><b>${station.name}</b></span>`).join("")}<i class="own"></i></div>`;
    const find = (name: string) => this.root.querySelector<HTMLElement>(name)!;
    [this.own, this.other, this.done] = [find(".own"), find(".other"), find(".done")];
    this.marks = [...this.root.querySelectorAll<HTMLElement>(".stop")].map((element, i) => [start + i, element]);
    this.state = "";
    this.update(sim);
  }

  update(sim: Sim) {
    const own = Math.min(Math.max(this.share(sim, sim.position), 0), 1);
    const percent = `${(own * 100).toFixed(2)}%`;
    if (this.own.style.left !== percent) this.own.style.left = this.done.style.width = percent;
    const train = sim.leader ?? sim.opposing;
    const other = train && !train.gone ? this.share(sim, train.position) : -1;
    this.other.hidden = other < 0 || other > 1;
    this.other.style.left = `${(other * 100).toFixed(2)}%`;
    const state = `${sim.current}-${sim.target}`;
    if (state === this.state) return;
    this.state = state;
    for (const [i, element] of this.marks) {
      element.classList.toggle("upcoming", i === sim.target);
      element.classList.toggle("passed", i <= sim.current);
    }
  }
}
