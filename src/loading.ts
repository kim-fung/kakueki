import { FLEET } from "./fleet.ts";
import { LINE_COLORS, stationCode } from "./map.ts";
import { servedStations, type Service } from "./service.ts";
import { routeOf } from "./track.ts";

/** What the station sign on the loading screen says. */
export interface Sign {
  code: string;
  color: string;
  kanji: string;
  name: string;
  next: { kanji: string; name: string };
  train: string;
}

/** The sign at the station where a journey begins. */
export function signFor(service: Service): Sign {
  const route = routeOf(service);
  const { stations, name: line } = route.data;
  const [first, second] = servedStations(service);
  const { kanji, name } = stations[first];
  return {
    code: stationCode(service.route, route.numberOf(first)), color: LINE_COLORS[service.route], kanji, name,
    next: { kanji: stations[second].kanji, name: stations[second].name },
    train: `${line}, ${FLEET[service.train].name.toLowerCase()}`,
  };
}

const screen = () => document.getElementById("loading")!;
const set = (part: string, text: string) => { screen().querySelector(`.${part}`)!.textContent = text; };

/** Resolves once the page has had a chance to show its latest changes. */
export const shown = () => new Promise<void>((resolve) => {
  // Pages in the background aren't drawn, so don't wait for them forever
  const giveUp = setTimeout(resolve, 200);
  requestAnimationFrame(() => setTimeout(() => {
    clearTimeout(giveUp);
    resolve();
  }));
});

export const isLoading = () => !screen().classList.contains("gone");

/** Covers the game with the sign of the station a journey starts from. */
export function showLoading({ code, color, kanji, name, next, train }: Sign) {
  screen().style.setProperty("--strip", color);
  set("code", code);
  set("kanji", kanji);
  set("name", name);
  set("next-ja", next.kanji);
  set("next-name", next.name);
  set("text", `${train}. Getting ready to leave…`);
  set("text-ja", "発車の準備をしています");
  screen().classList.remove("gone");
  return shown();
}

let hidden = 0;

export function hideLoading() {
  hidden = performance.now();
  screen().classList.add("gone");
}

/** Whether a key press or tap was made while loading. A busy page only hears of these once it's done. */
export const isEarly = (event: Event) => (isLoading() || event.timeStamp < hidden) && !screen().contains(event.target as Node);
