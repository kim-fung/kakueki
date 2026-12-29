import { FLEET } from "./fleet.ts";
import type { Service } from "./service.ts";
import type { Sim } from "./sim.ts";
import { ROUTES, otherEnd, type RouteId } from "./track.ts";

export const LINE_COLORS: Record<RouteId, string> = { hoshimi: "#ff7a5c", shiokaze: "#3fc1d1", yukimi: "#b9a5ff", tenku: "#7fd68a" };
export const LINE_CODES: Record<RouteId, string> = { hoshimi: "H", shiokaze: "S", yukimi: "Y", tenku: "T" };

/** Corners of each line on the map. A third number marks a station. */
const PATHS: Record<RouteId, [x: number, y: number, station?: number][]> = {
  hoshimi: [
    [80, 110, 0], [185, 110, 1], [295, 110, 2], [312, 110], [382, 180], [405, 180, 3], [505, 180, 4], [605, 180, 5], [705, 180, 6], [720, 180], [770, 230, 7],
  ],
  // Crosses the Hoshimi Line at Mikazukibashi and ends beside the sea
  shiokaze: [
    [716, 66, 0], [676, 66], [605, 137], [605, 180, 1], [605, 312], [565, 352], [540, 352, 2], [430, 352, 3], [318, 352, 4], [150, 352, 5],
  ],
  // Closes the triangle, from the last stop on the coast over the mountains to Tsukimidai
  yukimi: [
    [150, 352, 0], [150, 306, 1], [150, 260, 2], [150, 214, 3], [150, 178], [184, 144], [218, 144, 4], [261, 144], [295, 110, 5],
  ],
  // Back over the city, from one end of the Hoshimi Line to the other
  tenku: [
    [770, 230, 0], [770, 130, 1], [770, 40], [720, -10], [600, -10, 2], [440, -10, 3], [280, -10, 4], [130, -10], [80, 40], [80, 110, 5],
  ],
};

/** Where each line's name goes, and which side of the dots its station names are on. */
const LEGENDS: Record<RouteId, [x: number, y: number]> = { hoshimi: [700, 314], shiokaze: [700, 344], yukimi: [700, 374], tenku: [700, 404] };
type Side = "above" | "below" | "left" | "right";
const SIDES: Record<RouteId, Partial<Record<number, Side>>> = {
  hoshimi: { 0: "below", 2: "above", 7: "below" }, shiokaze: { 0: "below" }, yukimi: { 1: "left", 2: "left", 3: "left", 4: "below" }, tenku: { 1: "right" },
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

const code = (id: RouteId, station: number) => `${LINE_CODES[id]}${String(station + 1).padStart(2, "0")}`;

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
        <text x="${tx}" y="${ty + 16}" text-anchor="${anchor}" font-size="13" fill="#c3c8d2"${skipped ? ' opacity="0.6"' : ""}>${kanji} ${code(id, index!)}</text>`;
    }).join("");
    const [bx, by] = LEGENDS[id];
    return `<g${faded ? ' opacity="0.45"' : ""}>
      <polyline points="${path.map(([x, y]) => `${x},${y}`).join(" ")}" fill="none" stroke="${color}" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"/>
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
    const codes = [code(id, index!), ...met.map((t) => code(t.line, otherEnd(id, t).station))];
    const side = SIDES[id][index!];
    const [tx, ty, anchor] = side === "above" ? [x, y - 60, "middle"] : side === "below" ? [x, y + 34, "middle"] : [x + 20, y + 27, "start"];
    return [`<circle cx="${x}" cy="${y}" r="15" fill="#141a27"/><circle cx="${x}" cy="${y}" r="11" fill="#fff" stroke="#f8f4ec" stroke-width="5"/><circle cx="${x}" cy="${y}" r="6" fill="#141a27"/>
      <text x="${tx}" y="${ty}" text-anchor="${anchor}" font-size="14" font-weight="700" fill="#f8f4ec">${stations[index!].name}</text>
      <text x="${tx}" y="${ty + 16}" text-anchor="${anchor}" font-size="13" fill="#c3c8d2">${stations[index!].kanji} ${codes.join(" ")}</text>
      <text x="${tx}" y="${ty + 32}" text-anchor="${anchor}" font-size="12" fill="#c3c8d2">Change here のりかえ</text>`];
  })).join("");
  const sim = journey?.sim;
  const train = (s: number, own: boolean) => {
    const [x, y] = mapPoint(sim!.service.route, s);
    return own
      ? `<g transform="translate(${x} ${y})"><circle r="17" fill="#ffd23e" opacity="0.35"/><circle r="10" fill="#ffd23e" stroke="#141a27" stroke-width="3"/>
        <text y="38" text-anchor="middle" font-size="14" font-weight="700" fill="#ffd23e">You are here</text></g>`
      : `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" rx="3" fill="#cfd6e2" stroke="#141a27" stroke-width="2"/>`;
  };
  const others = sim ? [sim.leader, sim.opposing].flatMap((t) => (t && !t.gone ? [train(t.position, false)] : [])).join("") : "";
  const label = sim ? "Map of every line showing where your train is" : "Map of the Hoshimi, Shiokaze, Yukimi and Tenku lines, which meet at Hoshimachi, Tsukimidai, Mikazukibashi, Shin-Hoshimi and Todaimae";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -76 900 516" role="img" aria-label="${label}" ${FONT}>
    <rect y="-76" width="900" height="516" rx="12" fill="#141a27"/>
    <path d="M0 402 Q60 388 130 398 T300 396 T480 398 T660 396 T800 380 T900 350 V428 Q900 440 888 440 H12 Q0 440 0 428Z" fill="#1d4a66"/>
    <path d="M555 26 H284 Q240 26 240 70 V230 Q240 262 252 290 T268 400" fill="none" stroke="#1d4a66" stroke-width="20"/>
    <path d="M555 -76 V214 Q555 252 516 258 L300 284 Q272 288 262 304" fill="none" stroke="#1d4a66" stroke-width="13"/>
    <path d="M0 330 L34 262 L58 296 L96 196 L128 250 L150 214 L186 282 L206 256 L232 330Z" fill="#222c46"/>
    <path d="M96 196 L82 233 L92 228 L99 238 L108 217Z M34 262 L24 282 L33 279 L42 273Z" fill="#46527a"/>
    <text x="450" y="424" text-anchor="middle" font-size="13" fill="#9cc6da" letter-spacing="3">Shiokaze Bay 潮風湾</text>
    <path d="M94 392 l4 -26 h8 l4 26z M96 364 h12 v-7 h-12z" fill="#f8f4ec"/>
    ${ids.map(line).join("")}${interchanges}${others}${sim ? train(sim.position, true) : ""}</svg>`;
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
