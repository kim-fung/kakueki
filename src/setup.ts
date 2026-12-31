import { EVENTS, dateText, type SeasonalEvent } from "./events.ts";
import { FLEET, type TrainId } from "./fleet.ts";
import { MISSIONS, type Mission } from "./missions.ts";
import { SEASONS, TIMES, skiesIn, type Season, type Sky, type Time } from "./service.ts";
import { ROUTES } from "./track.ts";

/** Ways to use the game, chosen on the first page. */
export type Way = "drive" | "auto" | "relax";
/** Pages of the start screen after the first. Relax mode has nothing left to ask on the last one. */
export type Step = "line" | "train" | "sky" | "ready";
export const STEPS: Record<Way, Step[]> = {
  drive: ["line", "train", "sky", "ready"],
  auto: ["line", "train", "sky", "ready"],
  relax: ["line", "train", "sky"],
};

export const STEP_NAMES: Record<Step, [name: string, japanese: string, title: string]> = {
  line: ["Line", "路線", "Pick a line"],
  train: ["Train", "車両", "Pick a train"],
  sky: ["Season and weather", "季節と天気", "Pick the season, time and weather"],
  ready: ["Journey", "出発準備", "Ready to go"],
};

export const SEASON_NAMES: Record<Season, [name: string, japanese: string]> = {
  mixed: ["Mixed", "四季折々"], spring: ["Spring", "春"], summer: ["Summer", "夏"], autumn: ["Autumn", "秋"], winter: ["Winter", "冬"],
};
export const TIME_NAMES: Record<Time, [name: string, japanese: string]> = {
  sunrise: ["Sunrise", "朝焼け"], day: ["Day", "昼"], sunset: ["Sunset", "夕暮れ"], night: ["Night", "夜"],
};
export const WEATHER_NAMES: Record<Sky, [name: string, japanese: string]> = {
  auto: ["Automatic", "おまかせ"], clear: ["Clear", "晴れ"], rain: ["Rain", "雨"], snow: ["Snow", "雪"], fog: ["Fog", "霧"],
};

export const ja = (text: string) => `<span class="ja" lang="ja">${text}</span>`;

/** Address of one of the preview pictures, which are all taken from the game. */
export const preview = (name: string) => `${import.meta.env.BASE_URL}preview/${name}.webp`;

interface Card {
  value: string;
  name: string;
  japanese: string;
  detail?: string;
  picture?: string;
  /** Marked with a tick, for something already completed. */
  done?: boolean;
}

const face = ({ name, japanese, detail, picture }: Card) =>
  `${picture ? `<img src="${preview(picture)}" width="576" height="324" alt="" decoding="async" />` : ""}
    <span class="text"><b>${name} ${ja(japanese)}</b>${detail ? `<small>${detail}</small>` : ""}</span>`;

/** A group of choices where one is always selected. */
export function picks(name: string, legend: string, cards: Card[], selected: string, columns = cards.length) {
  return `<fieldset class="picks" style="--columns:${columns}"><legend>${legend}</legend>${cards.map((card) =>
    `<label><input type="radio" name="${name}" value="${card.value}"${card.value === selected ? " checked" : ""} />
      <span class="face">${face(card)}</span></label>`).join("")}</fieldset>`;
}

/** Picture buttons that act straight away. */
export function pictureButtons(cards: Card[], kind: string) {
  return `<div class="picks ${kind}">${cards.map((card) =>
    `<button class="face${card.done ? " done" : ""}" id="${card.value}" type="button">${face(card)}${card.done ? '<span class="hidden">, complete</span>' : ""}</button>`).join("")}</div>`;
}

/** Links to every step, showing which one this is. */
export function progress(way: Way, step: Step) {
  const steps = STEPS[way];
  const now = steps.indexOf(step);
  return `<nav class="steps" aria-label="Setup steps"><ol>${steps.map((id, i) =>
    `<li><button type="button" data-step="${id}"${i === now ? ' aria-current="step"' : ""}${i < now ? ' class="done"' : ""}><i>${i + 1}</i>${STEP_NAMES[id][0]}</button></li>`).join("")}</ol></nav>`;
}

export const lineCards = (): Card[] => Object.values(ROUTES).map(({ data }) => ({
  value: data.id, name: data.name, japanese: data.kanji, detail: `${data.detail}. ${data.stations.length} stations.`, picture: `line-${data.id}`,
}));

/** `painted` gives the earned livery a train wears, if any. */
export const trainCards = (painted: (train: TrainId) => string | undefined): Card[] => Object.values(FLEET).map((train) => ({
  value: train.id, name: train.name, japanese: train.kanji, detail: train.detail, picture: trainPicture(train.id, painted(train.id)),
}));
export const trainPicture = (train: TrainId, paint?: string) => `train-${train}${paint ? `-${paint}` : ""}`;

/** A line at some time of day or in some weather, as it looks in a season. */
export const skyPicture = (route: string, season: Season, sky: Time | Sky) => `${route}${season === "mixed" ? "" : `-${season}`}-${sky === "clear" ? "day" : sky}`;
const card = (value: string, [name, japanese]: [string, string], picture: string): Card => ({ value, name, japanese, picture });
export const seasonCards = (route: string) => SEASONS.map((season) => card(season, SEASON_NAMES[season], `${route}-${season}`));
export const timeCards = (route: string, season: Season) => TIMES.map((time) => card(time, TIME_NAMES[time], skyPicture(route, season, time)));
export const weatherCards = (route: string, season: Season) => skiesIn(season).map((sky) => card(sky, WEATHER_NAMES[sky], skyPicture(route, season, sky)));

/** When an event is on, such as "26 December to 7 January". */
export const eventDates = ({ from, to }: SeasonalEvent) => `${dateText(from)} to ${dateText(to)}`;

/** Missions for events say when that is, as they can be driven all year. */
export const missionCards = (done: (id: string) => boolean, missions: Mission[] = MISSIONS): Card[] => missions.map((mission) => {
  const { id, name, japanese, service, event } = mission;
  const occasion = EVENTS.find((e) => e.id === event);
  return {
    value: `mission-${id}`, name: occasion ? name : `${MISSIONS.indexOf(mission) + 1}. ${name}`, japanese, done: done(id), picture: `mission-${id}`,
    detail: occasion ? `${occasion.name}, ${eventDates(occasion)}` : `${FLEET[service.train].name}, ${ROUTES[service.route].data.name}`,
  };
});

/** Fetches a page's pictures early, so they are there when the page opens. */
export function preload(step: Step | undefined, route: string, season: Season, painted: (train: TrainId) => string | undefined) {
  const cards = step === "line" ? lineCards() : step === "train" ? trainCards(painted) : step === "sky" ? [...seasonCards(route), ...timeCards(route, season), ...weatherCards(route, season)] : [];
  for (const { picture } of cards) new Image().src = preview(picture!);
}
