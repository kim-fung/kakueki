import * as THREE from "three";
import "./style.css";
import { Announcer, createAnnouncements, type Announcement } from "./announcer.ts";
import { Atmosphere, QUALITIES, type Quality } from "./atmosphere.ts";
import { TrainAudio } from "./audio.ts";
import { Collection, MISSION_REWARDS, PERFECT, REWARDS, STAMP_STATIONS, type Reward, type RewardId } from "./collection.ts";
import {
  SEASON_NAMES, STEPS, eventDates, STEP_NAMES, TIME_NAMES, WEATHER_NAMES, ja, lineCards, missionCards, picks, pictureButtons, preload, preview, progress, seasonCards, skyPicture, timeCards, trainCards, trainPicture, weatherCards, type Step, type Way,
} from "./setup.ts";
import { Cab } from "./cab.ts";
import { detail } from "./detail.ts";
import { CameraRig, VIEWS, VIEW_NAMES, type Shot, type View } from "./camera.ts";
import { Autopilot } from "./autopilot.ts";
import { Director } from "./director.ts";
import { SHIFTS, dayTotals, dayWeather, departures, dutyPlan, isOver, readDay, recordDrive, startDay, type Departure } from "./day.ts";
import { EVENTS, dateText, eventOn, suits, type EventId } from "./events.ts";
import { FLEET, type TrainId } from "./fleet.ts";
import { busyAt, isLate } from "./hours.ts";
import { hideLoading, isEarly, isLoading, shown, showLoading, signFor } from "./loading.ts";
import { changesOn, connectionAt, mostPossible, totalScore, type Connection, type Leg } from "./network.ts";
import { MISSIONS, MISSION_GROUPS, missionPlan, missionTrip, tripOf, type Goal, type GoalState, type Mission } from "./missions.ts";
import { LINE_COLORS, LineStrip, MAP, mapPoint, metroMap } from "./map.ts";
import {
  DEFAULT_SERVICE, SEASONS, TIMES, createPlan, dailyChallenge, dayKey, isSlippery, servedStations, skiesIn, type Incident, type Season, type Service, type Sky, type Time, type Weather,
} from "./service.ts";
import { MAX_NOTCH, MIN_NOTCH, Sim, notchLabel, strongestBrake, tripTime, type SimEvent, type StationResult } from "./sim.ts";
import { INK, dayStamp, eventStamp, stampPicture } from "./stamps.ts";
import { FlyingCamera, Ground, LIMITS, clockText, fileName, inSeason, keepNear, missingIn, photoControls, tiltText, zoomText, type Scene } from "./photo.ts";
import { hourDuring } from "./sun.ts";
import { ROUTES, routeOf, type RouteId } from "./track.ts";
import { Train, showNextStop } from "./train.ts";
import { setStopMarkers } from "./stations.ts";
import { Stock } from "./stock.ts";
import { createWorld, setConditions, type World } from "./world.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const STEP = 1 / 60;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function load(key: string): string | null {
  try {
    return localStorage.getItem(`kakueki-${key}`);
  } catch {
    return null;
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(`kakueki-${key}`, value);
  } catch {
    // Storage can be blocked; the game works without it.
  }
}

/** The last service chosen, ignoring anything saved by an older version that no longer exists. */
function loadService(): Service {
  try {
    const saved = JSON.parse(load("service") ?? "{}") as Partial<Service>;
    const service = { ...DEFAULT_SERVICE, ...saved };
    if (SEASONS.includes(service.season) && TIMES.includes(service.time) && skiesIn(service.season).includes(service.weather) && service.route in ROUTES && service.train in FLEET) return service;
  } catch {
    // Fall through to the default
  }
  return { ...DEFAULT_SERVICE };
}

const collection = new Collection(loadCollection(), (data) => save("collection", JSON.stringify(data)));
function loadCollection() {
  try {
    return JSON.parse(load("collection") ?? "{}") ?? {};
  } catch {
    return {};
  }
}

type Mode = "menu" | "loading" | "playing" | "paused" | "photo" | "finished";
let mode: Mode = "menu";
let view: View = "cab";
/** The service set up in the menu. The one being driven is `sim.service`. */
const service = loadService();
/** Date of the daily challenge being driven, if it is one. */
let challenge: string | undefined;
/** The mission being driven, if it is one, and how each of its goals stood a moment ago. */
let mission: Mission | undefined;
let goalStates: GoalState[] = [];
/** The full day being worked, if one has been started, and the journey of it being driven. */
let day = readDay(load("day"));
let duty: Departure | undefined;
/** The hours the sky moves through on a journey that is tied to the clock. */
let hours: [from: number, to: number] | undefined;
/** The journey being watched in relax mode, where the train drives itself. */
let relaxing: Service | undefined;
/** The train changed to partway through a trip, and the lines driven before it. */
let onward: Service | undefined;
let legs: Leg[] = [];
/** A change of trains in progress, while the picture fades. */
let changing: { to: Connection; left: number } | undefined;
/** How far the sky had moved on when this train was joined. */
let skyBefore = 0;
let weatherBefore: Weather | undefined;
/** Seconds the wiper keeps going once nothing is falling. */
let wiping = 0;
/** What this trip has added to the stamp book. */
let collected: { stamps: string[]; rewards: Reward[] } = { stamps: [], rewards: [] };
let pilot = new Autopilot();
const selfDriving = () => relaxing !== undefined || sim.service.auto;
const director = new Director();
let musicOn = load("music") !== "off";
/** Seconds until the next relax journey begins, once the last stop is reached. */
let departing = 0;
/** Seconds since the last touch, click or key press. */
let idle = 0;
let sim = new Sim(onEvent, service);
let announce = createAnnouncements(sim);
let messageUntil = 0;

const savedQuality = QUALITIES.find((q) => q === load("graphics"));
let quality: Quality = savedQuality ?? (detail.phone ? "medium" : "high");
/** Until the player picks a setting, graphics drop by themselves if frames are slow. */
let autoQuality = savedQuality === undefined;

const panel = $("panel");
for (const type of ["keydown", "keyup", "click"]) {
  addEventListener(type, (event) => {
    if (!isEarly(event) || (event instanceof KeyboardEvent && !["Enter", "Space", "NumpadEnter"].includes(event.code))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}
// Everything below keeps the page busy, so let the loading screen appear first
await shown();
let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas: $<HTMLCanvasElement>("view"), antialias: true, powerPreference: "high-performance",
  });
} catch (error) {
  panel.innerHTML = `<section class="card"><h1>3D graphics are unavailable</h1>
    <p>This game needs WebGL. Turn on hardware acceleration in your browser settings, or try another browser.</p></section>`;
  hideLoading();
  throw error;
}

const camera = new THREE.PerspectiveCamera(60, 1, 0.2, 1300);
const atmosphere = new Atmosphere(renderer, camera);
const cab = new Cab();
const rig = new CameraRig(camera);
atmosphere.scene.add(cab.root, rig.frame);
atmosphere.trim = (seen) => world.trim(seen);
const stock = new Stock(renderer);

/** Each line is built the first time it is chosen. */
const worlds = new Map<RouteId, World>();
let world!: World;
let shownNight = NaN;
function showWorld(id: RouteId) {
  if (!worlds.has(id)) worlds.set(id, createWorld(id));
  const next = worlds.get(id)!;
  if (next === world) return;
  if (world) {
    atmosphere.scene.remove(world.root);
    if (detail.phone) world.rest();
  }
  world = next;
  atmosphere.scene.add(world.root);
  world.setSeason(sim.service.season);
  shownNight = NaN;
}
showWorld(service.route);
await shown();

/** Trains are built the first time they are needed, then swapped in and out. */
const depot = new Map<string, Train>();
function swapTrain(role: string, id: TrainId, previous?: Train): Train {
  const paint = role === "player" ? collection.paintFor(id) : undefined;
  const key = `${role}-${paint ?? id}`;
  if (!depot.has(key)) depot.set(key, new Train(id, paint));
  const next = depot.get(key)!;
  if (previous && previous !== next) atmosphere.scene.remove(previous.root);
  atmosphere.scene.add(next.root);
  return next;
}
let train = swapTrain("player", service.train);
let leader = swapTrain("leader", "local");
let oncoming = swapTrain("oncoming", "local");

/** The event that decorates the line. A mission has its own, and other journeys have the one that is on today if it suits their season. */
function occasion(): EventId | undefined {
  if (mission) return mission.event;
  const today = eventOn(new Date());
  return today && suits(today, sim.service.season) ? today.id : undefined;
}

/** Brings out the trains for the service about to run. */
function assignTrains() {
  const { train: id } = sim.service;
  const { seed } = sim.plan;
  showWorld(sim.service.route);
  train = swapTrain("player", id, train);
  const ahead: TrainId[] = id === "local" ? ["local", "commuter", "metro"] : ["express", "bullet"];
  leader = swapTrain("leader", ahead[(seed >>> 3) % ahead.length], leader);
  const passing = Object.keys(FLEET) as TrainId[];
  oncoming = swapTrain("oncoming", passing[seed % passing.length], oncoming);
  setStopMarkers(Math.round(FLEET[id].length / 20));
  world.face(sim.route.way);
  world.setEvent(occasion());
  // New decorations have to be lit like everything around them
  shownNight = NaN;
  world.setBustle(hours && busyAt(hours[0]));
  world.prepare(sim.train.doors, sim.train.length);
  stock.list(world.root);
  cab.setTrain(id);
  audio.setTrain(id);
  audio.setHorn(collection.horn);
}
let oncomingPosition = 900;

const audio = new TrainAudio();
const announcer = new Announcer();
let captionTime = 0;
/** Stations whose next-stop and arrival announcements have already played. */
let nextAnnounced = 0;
let approachAnnounced = 0;

assignTrains();

function resize() {
  camera.aspect = innerWidth / innerHeight;
  rig.fov = camera.fov = innerWidth < innerHeight ? 75 : 60;
  camera.updateProjectionMatrix();
  frameScene();
  atmosphere.resize();
}

/** Where the harvest moon stands ahead of trains going each way, in radians clockwise from north. On the coast it is over the sea. */
const MOONRISE: Record<RouteId, [out: number, back: number]> = { hoshimi: [-0.5, 2.64], shiokaze: [0.7, 2.6], yukimi: [-0.1, 3.04], tenku: [0.35, 3.49] };

function applyConditions() {
  world.setSeason(sim.service.season);
  atmosphere.setHarvestMoon(occasion() === "tsukimi" ? MOONRISE[sim.service.route][sim.route.way > 0 ? 0 : 1] : undefined);
  // The sun sets over the sea on the lines that reach it
  atmosphere.setService(sim.service.time, sim.weather, sim.route.data.coast !== undefined || sim.route.data.inland !== undefined, mission?.sun);
  cab.clearGlass();
  wiping = 0;
}

/** How much of this train's journey is done, from 0 to 1. */
function journeyShare() {
  const { stations } = sim.route.data;
  const [first, last] = [stations[sim.stops[0]].stop, stations[sim.stops[sim.stops.length - 1]].stop];
  return Math.min(Math.max((sim.position - first) / (last - first), 0), 1);
}

const skyShare = () => skyBefore + (1 - skyBefore) * journeyShare();

/** The hour the sky shows, unless it only follows the journey. */
const skyHour = () => photo?.scene.hour ?? (hours && hours[0] + (hours[1] - hours[0]) * (mode === "menu" ? 0 : journeyShare()));

/** Moves the sky along with the journey and lights the city to match. */
function updateConditions(dt: number) {
  const hour = skyHour();
  if (hour === undefined) atmosphere.setProgress(skyShare(), dt);
  else atmosphere.setHour(hour, dt);
  const { conditions } = atmosphere;
  conditions.late = hour !== undefined && isLate(hour) ? 1 : 0;
  const state = conditions.night + conditions.wet * 10 + conditions.snow * 100 + conditions.mirrored * 1000 + conditions.late * 10000;
  if (Math.abs(state - shownNight) < 0.004) return;
  shownNight = state;
  setConditions(world.site, conditions);
}

atmosphere.setQuality(quality);
applyConditions();
addEventListener("resize", resize);
resize();

// HUD
const strip = new LineStrip($("line"));
const ladder = $("ladder");
const rungs = new Map<number, HTMLLIElement>();
for (let n = MIN_NOTCH; n <= MAX_NOTCH; n++) {
  const li = document.createElement("li");
  li.textContent = notchLabel(n);
  ladder.append(li);
  rungs.set(n, li);
}

function setText(id: string, text: string) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

function formatClock(seconds: number) {
  const t = Math.floor(seconds);
  return [t / 3600, (t / 60) % 60, t % 60].map((n) => String(Math.floor(n)).padStart(2, "0")).join(":");
}

function say(text: string, warn = false, seconds = 4) {
  setText("message", text);
  $("message").classList.toggle("warn", warn);
  messageUntil = performance.now() + seconds * 1000;
}

function announceStation(message: Announcement) {
  setText("caption-ja", message.japanese);
  setText("caption-en", message.english);
  $("caption").hidden = false;
  captionTime = 7;
  announcer.speak(message.speech);
}

function updateAnnouncements(dt: number) {
  if (captionTime > 0) {
    captionTime -= dt;
    if (captionTime <= 0) $("caption").hidden = true;
  }
  const { target } = sim;
  if (sim.doorsOpen || target === undefined) return;
  if (nextAnnounced < target && sim.position > sim.route.data.stations[sim.current].stop + 60) {
    nextAnnounced = target;
    announceStation(announce.next(target));
  }
  if (approachAnnounced < target && sim.distanceToStop < 280) {
    approachAnnounced = target;
    announceStation(announce.approaching(target));
  }
}

const aspectNames = { green: "Green", yellow: "Yellow", red: "Red" };

function currentAdvice(hint: number): [text: string, warn: boolean] {
  const signal = sim.nextSignal;
  const redAhead = signal?.aspect === "red" && signal.distance < 220 && signal.distance < sim.distanceToStop;
  if (sim.service.auto) {
    if (sim.doorsOpen) return [sim.target === undefined ? "Last stop." : sim.boarded ? "Closing the doors." : "Passengers boarding…", false];
    return [redAhead && sim.velocity < 6 ? "Waiting for the signal ahead to clear." : "", false];
  }
  if (sim.doorsOpen && sim.target === undefined) return ["Last stop. Well driven.", false];
  if (sim.doorsOpen) return [sim.boarded ? "Everyone is aboard. Close the doors." : "Passengers boarding…", false];
  if (sim.canOpenDoors) return ["Open the doors.", false];
  if (sim.slipping) return [`Wheels slipping. Ease back to ${sim.notch > 0 ? "P3" : `B${sim.strongestBrake}`}.`, true];
  if (sim.kmh > sim.limit + 3) return ["Too fast. Ease off.", true];
  if (sim.velocity === 0 && redAhead && signal.distance < 60) return ["Wait here for the signal to clear.", false];
  if (sim.velocity < 0) return [`Rolling back. Brake to B${Math.max(sim.holdingBrake, 2)}, or add power.`, true];
  if (hint > 0 && hint === sim.holdingBrake && sim.notch > -hint && !redAhead) return [`Downhill. Brake to B${hint} to hold your speed`, false];
  if (hint > 0 && sim.notch > -hint) return [redAhead ? `Red signal. Brake to B${hint}` : `Brake to B${hint}`, true];
  if (redAhead && sim.velocity > 0) return ["Red signal ahead. Be ready to stop.", true];
  if (sim.velocity === 0 && sim.notch <= 0) return ["Add power to set off.", false];
  return ["", false];
}

function updateHud() {
  const { target, limit } = sim;
  const last = target === undefined;
  const station = sim.route.data.stations[target ?? sim.stops[sim.stops.length - 1]];
  setText("next-label", last ? "Terminus" : "Next stop");
  setText("next-name", `${station.name} ${station.kanji}`);
  const d = sim.distanceToStop;
  setText("distance", Math.abs(d) < 50 ? `${d.toFixed(1)} m` : `${Math.round(d)} m`);
  setText("clock", formatClock(sim.clock));
  setText("due", last ? "–" : formatClock(sim.dueAt));
  setText("score", String(totalScore(legs) + sim.score));
  setText("speed", String(Math.round(Math.abs(sim.kmh))));
  const permille = Math.round(sim.route.gradeAt(sim.position) * 1000);
  $("grade").hidden = !sim.route.data.grades;
  setText("grade", permille ? `${permille > 0 ? "Uphill" : "Downhill"} ${Math.abs(permille)}‰` : "Level track");
  $("grade").className = permille > 0 ? "up" : permille < 0 ? "down" : "";

  const signal = sim.nextSignal;
  setText("signal", signal ? `${aspectNames[signal.aspect]}, ${Math.ceil(signal.distance / 10) * 10} m` : "–");
  $("signal-dot").className = signal?.aspect ?? "";

  setText("limit", String(limit));
  const next = sim.nextLimit;
  setText("limit-next", next && next.kmh !== limit && next.distance < 300 ? `, then ${next.kmh} in ${Math.ceil(next.distance / 10) * 10} m` : "");
  document.querySelector(".speed")!.classList.toggle("over", sim.kmh > limit + 3);

  strip.update(sim);
  const hint = sim.expert || sim.service.auto ? 0 : sim.suggestedBrake();
  for (const [n, li] of rungs) {
    li.className = n === sim.notch ? `on ${n > 0 ? "power" : n < 0 ? "braking" : ""}` : "";
    if (hint > 0 && n === -hint) li.classList.add("hint");
  }
  $("doors").classList.toggle("ready", sim.canOpenDoors || (sim.doorsOpen && sim.boarded));
  const change = connectionHere();
  $("change").hidden = !change || changing !== undefined;
  if (change) setText("change-name", `Change to the ${lineText(change)}`);

  if (performance.now() > messageUntil) {
    const [text, warn] = currentAdvice(hint);
    setText("message", text);
    $("message").classList.toggle("warn", warn);
  }
}

/** The line you could change to right now. A challenge, mission or journey of a full day is a set trip, so it only has the change it asks for. */
function connectionHere(): Connection | undefined {
  if (!sim.doorsOpen || challenge || duty || relaxing || !sim.results.length) return undefined;
  const connection = connectionAt(sim.service.route, sim.current, sim.service.back);
  return mission && (legs.length || connection?.route !== mission.change) ? undefined : connection;
}

/** The way back along the same line, once a trip has reached the end of it. */
function returnHere(): Connection | undefined {
  const { route, back = false } = sim.service;
  if (!sim.finished || challenge || duty || relaxing || mission || sim.current !== sim.route.data.stations.length - 1) return undefined;
  return { route, back: !back, from: 0 };
}

/** The last station of a line, the way a train is going. */
const terminusOf = (service: Pick<Service, "route" | "back">) => routeOf(service).data.stations.at(-1)!;
/** A line and where it is heading, such as "Hoshimi Line to Shin-Hoshimi". */
const lineText = (service: Pick<Service, "route" | "back">) => `${ROUTES[service.route].data.name} to ${terminusOf(service).name}`;

const GOAL_WORDS: Record<GoalState, string> = { open: "", done: ", done", failed: ", missed" };
const goalItem = (goal: Goal, state: GoalState, text: string) =>
  `<li class="${state}"><i aria-hidden="true"></i><span>${text}${goal.count && state !== "failed" ? `: ${goal.count(tripOf(sim, legs))}` : ""}</span><span class="hidden">${GOAL_WORDS[state]}</span></li>`;

/** A mission's goals in full. They have no marks until it has been driven. */
const goalList = ({ goals }: Mission, driven = true) => `<ul class="goals">${goals.map((goal) =>
  (driven ? goalItem(goal, goal.judge(tripOf(sim, legs)), goal.text) : `<li class="open"><i aria-hidden="true"></i><span>${goal.text}</span></li>`)).join("")}</ul>`;

/** Keeps the goals beside the controls up to date, and ends the mission early if nothing is left to do. */
function updateGoals() {
  if (!mission) return;
  const trip = tripOf(sim, legs);
  const states = mission.goals.map((goal) => goal.judge(trip));
  const html = mission.goals.map((goal, i) => goalItem(goal, states[i], goal.short)).join("");
  const list = $("goals");
  if (list.dataset.shown !== html) {
    list.dataset.shown = html;
    list.innerHTML = html;
  }
  const missed = states.findIndex((state, i) => state === "failed" && goalStates[i] === "open");
  if (missed >= 0) {
    audio.chime([392, 330]);
    list.children[missed].classList.add("fresh");
  }
  goalStates = states;
  if (sim.finished || !sim.doorsOpen || sim.boardingTime < 5 || states.some((state) => state !== "done")) return;
  mode = "finished";
  audio.suspend();
  showResults();
}

function changeTrains() {
  const to = connectionHere();
  if (!to || changing) return;
  changing = { to, left: 1 };
  say(`Changing to the ${lineText(to)}.`);
  $("fade").classList.add("on");
}

/** Carries the trip on along another line, with the same kind of train. */
function boardConnection(to: Connection) {
  legs.push({ route: sim.service.route, back: sim.service.back, results: sim.results });
  skyBefore += (1 - skyBefore) * journeyShare();
  weatherBefore = sim.weather;
  // A minute and a half to walk across the platform
  const clock = sim.clock + 90;
  onward = { ...sim.service, ...to, short: false };
  setOff(() => {
    resetGame();
    sim.startAt(clock);
  }, worlds.has(to.route));
}

/** Presses the stamp for a station the player drove to, or set off from. */
function collectStamp(station: number, error = Infinity) {
  if (selfDriving()) return "";
  const { name, kanji } = sim.route.data.stations[station];
  const { added, rewards } = collection.visit(name, dayKey(new Date()), Math.abs(error) < PERFECT);
  collected.rewards.push(...rewards);
  if (!added) return "";
  if (added === "stamp") collected.stamps.push(name);
  const stamp = $("stamp");
  stamp.innerHTML = stampPicture(name, collection.stamp(name));
  stamp.classList.remove("pressed");
  // Restarts the animation when stamps come close together
  void stamp.offsetWidth;
  stamp.classList.add("pressed");
  return added === "star" ? " Gold star for your stamp." : ` New stamp: ${name} ${kanji}.`;
}

function onEvent(event: SimEvent) {
  switch (event.type) {
    case "doors-open": {
      const { error, total } = event.result;
      const metres = Math.abs(error).toFixed(1);
      const perfect = Math.abs(error) < PERFECT;
      const stop = perfect ? "Perfect stop!" : `${metres} m ${error > 0 ? "past" : "short of"} the marker.`;
      const stamped = collectStamp(event.station, error);
      say(sim.service.auto ? `Arrived at ${event.result.station}.` : `${stop} ${total} points out of 100.${stamped}`, false, 5);
      audio.chime(perfect ? [784, 988, 1175] : [784, 659]);
      announceStation(announce.arrived(event.station));
      world.alight(event.station, sim.position);
      break;
    }
    case "boarded":
      audio.chime([523, 659, 784, 1047]);
      break;
    case "doors-closed":
      say(sim.service.auto ? "Doors closed." : `Doors closed. Add power to set off.${sim.results.length ? "" : collectStamp(sim.current)}`);
      audio.chime([659, 784]);
      announceStation(announce.doorsClosing(sim.current));
      break;
    case "missed":
      say(`You passed ${sim.route.data.stations[event.station].name}. Carry on to the next stop.`, true, 6);
      break;
    case "refused":
      say(`${event.reason}.`, true, 2.5);
      break;
    case "incident":
      say(incidentText(event.incident), false, 6);
      announceStation(announce.incident(event.incident.kind, sim.current));
      break;
    case "weather":
      atmosphere.changeWeather(event.weather);
      say(`${WEATHER_NEWS[event.weather]}${!selfDriving() && isSlippery(event.weather) ? ` ${gripNote()}` : ""}`, false, 7);
      break;
    case "red-passed":
      say("You passed a red signal. The automatic brake is stopping the train.", true, 6);
      audio.chime([880, 880, 880]);
      break;
    case "rolled-back":
      say("The train was rolling back, so the automatic brake stopped it. Add power as you release the brake.", true, 7);
      audio.chime([880, 880, 880]);
      break;
    case "finished":
      if (relaxing) {
        departing = 7;
        break;
      }
      // The last stop can be where the next line begins
      if (changing) break;
      mode = "finished";
      audio.suspend();
      showResults();
  }
}

const incidentText = (incident: Incident) => ({
  held: sim.opposing ? "The train coming the other way is late, so expect to wait at the loop." : "The train ahead is being held, so expect red signals.",
  slow: "Track work ahead. Slow to 35.",
  crowd: "The platform is busy, so boarding will take longer.",
})[incident.kind];

// Panels
function showPanel(html: string, kind = "") {
  panel.className = kind;
  panel.innerHTML = `<section class="card">${html}</section>`;
  panel.hidden = false;
  $("hud").inert = true;
  panel.scrollTop = 0;
  panel.querySelector<HTMLButtonElement>(".primary")?.focus({ preventScroll: true });
}

function bind(id: string, action: () => void) {
  $(id).addEventListener("click", action);
}

const qualityLabel = () => `Graphics: ${quality[0].toUpperCase()}${quality.slice(1)}`;

function bindQuality() {
  bind("quality", () => {
    quality = QUALITIES[(QUALITIES.indexOf(quality) + 1) % QUALITIES.length];
    autoQuality = false;
    save("graphics", quality);
    atmosphere.setQuality(quality);
    setText("quality", qualityLabel());
  });
}

/** A line's scores start afresh when it gains a station. */
const SCORED: Record<RouteId, string> = { hoshimi: "hoshimi", shiokaze: "shiokaze6", yukimi: "yukimi7", tenku: "tenku2" };
const bestKey = (service: Service, day?: string) => day ? `daily-${day}` : `best-${SCORED[service.route]}-${service.train}-${service.weather}-${service.expert ? "expert" : "relaxed"}-${service.short ? "short" : "full"}${service.back ? "-back" : ""}`;

/** Applies one menu choice to the service being set up. */
function choose(name: string, value: string) {
  if (name === "trip") service.short = value === "short";
  if (name === "route") service.route = value as RouteId;
  if (name === "way") service.back = value === "back";
  if (name === "train") service.train = value as TrainId;
  if (name === "style") service.expert = value === "expert";
  if (name === "season") {
    service.season = value as Season;
    if (!skiesIn(service.season).includes(service.weather)) service.weather = "rain";
  }
  if (name === "time") service.time = value as Time;
  if (name === "weather") service.weather = value as Sky;
  save("service", JSON.stringify(service));
  if (name === "trip" || name === "style") return;
  // Building a line takes a moment, so let the choice show as picked first
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (mode !== "menu") return;
    sim = new Sim(onEvent, service);
    assignTrains();
    applyConditions();
    poseScene();
  }));
}

/** Stands the train somewhere that shows the line off while the start screen is open. */
function poseScene() {
  const { showcase, stations } = sim.route.data;
  sim.current = showcase;
  sim.position = stations[showcase].stop;
}

const weatherNames: Record<Sky, string> = { auto: "changing weather", clear: "clear", rain: "rain", snow: "snow", fog: "fog" };
/** The time of year and day, such as "spring night". A mixed season goes without saying. */
const whenText = ({ season, time }: Pick<Service, "season" | "time">) => (season === "mixed" ? time : `${season} ${time}`);
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const WEATHER_NEWS: Record<Weather, string> = {
  clear: "The sky is clearing.", rain: "It's starting to rain.", snow: "It's starting to snow.", fog: "Fog is rolling in.",
};

/** What to watch out for, which depends on how hard the train can pull and brake. */
function weatherNote({ weather }: Service) {
  if (weather === "auto") return "The weather changes along the way. You'll be told when the rails are about to get slippery.";
  if (weather === "clear") return "Dry rails.";
  if (weather === "fog") return "You won't see far, so trust the signal and distance readings.";
  return `${weather === "snow" ? "A short view. " : ""}${gripNote()}`;
}

/** Which notches slip on wet or snowy rails. */
function gripNote() {
  const slips = [...(sim.train.accel > 0.8 ? ["P4"] : []), ...["B1", "B2", "B3", "B4", "B5"].slice(strongestBrake(sim.train, true))];
  const avoid = slips.length ? `avoid ${slips.join(", ").replace(/, (?=[^,]*$)/, " and ")}` : "this train is gentle enough to use every notch";
  return `Slippery rails: ${avoid}.`;
}

const painted = (id: TrainId) => collection.paintFor(id);

/** How the player wants to travel, remembered for next time. */
let way: Way = load("relax") === "yes" ? "relax" : service.auto ? "auto" : "drive";

function setWay(next: Way) {
  way = next;
  service.auto = way === "auto";
  save("relax", way === "relax" ? "yes" : "no");
}

/** What the scene beside the start screen looks at on each page. */
const MENU_VIEWS: Record<Step | "home", Shot> = { home: "chase", line: "aerial", train: "front", sky: "chase", ready: "cab" };
let menuView: Shot = "chase";

/** Where a journey with the current choices ends, and how long it takes. */
function journey(short: boolean) {
  const { stations } = routeOf(service).data;
  const stops = servedStations({ ...service, short });
  const minutes = Math.round(tripTime({ ...service, short }) / 60);
  const count = stops.length - 1;
  return { count, end: stations[stops[count]].name, minutes, text: `${count} stops to ${stations[stops[count]].name}, ${minutes} min` };
}

function begin() {
  challenge = mission = duty = undefined;
  if (way === "relax") relaxing = { ...service, expert: false, auto: false, short: false };
  save("service", JSON.stringify(service));
  startGame();
}

const summary = () => [
  lineText(service), FLEET[service.train].name, whenText(service), weatherNames[service.weather],
].map((text, i) => (i ? text.toLowerCase() : text)).join(", ");

/** Photo mode takes a mouse, a keyboard and room for the controls. */
const canPhotograph = () => matchMedia("(hover: hover) and (pointer: fine) and (min-width: 900px)").matches;

const howToDrive = `<ol>
  <li>Close the doors with <b>D</b> once everyone is aboard.</li>
  <li>Press <b>↑</b> for power and <b>↓</b> to ease off, then brake.</li>
  <li>Slow to 45 at a yellow signal and stop before a red one.</li>
  <li>Stop just before the yellow marker, with the distance near 0, and open the doors.</li>
  <li>Drag to look around, scroll to lean in, and press <b>C</b> to change the view.</li>
  ${canPhotograph() ? "<li>Press <b>F</b> for photo mode, to stop time and take pictures.</li>" : ""}
</ol>`;

function showHelp() {
  showPanel(`<h1>How to drive ${ja("運転方法")}</h1>
    <p>You drive with one lever. Up gives more power, and down slows the train.
      ${ja("レバーひとつで、出発から停車まで。")}</p>
    ${howToDrive}
    <div class="actions"><button class="primary" id="back" type="button">Back</button></div>`, "setup help");
  bind("back", showMenu);
}

/** The missions to choose from, and what completing more of them brings. */
function showMissions() {
  const done = MISSIONS.filter(({ id }) => collection.completed(id)).length;
  const next = MISSION_REWARDS.find(([, id]) => !collection.has(id));
  const reward = next && REWARDS.find(({ id }) => id === next[1])!;
  const left = next ? next[0] - done : 0;
  showPanel(`<h1>Missions ${ja("任務")}</h1>
    <p>${done ? `You've completed ${done} of ${MISSIONS.length}.` : "Each drive has goals to meet. The first few are the easiest."}${reward ? ` ${left === 1 ? "One more earns" : `${left} ${done ? "more " : ""}missions earn`} the ${reward.name} ${reward.train ? `livery for the ${FLEET[reward.train].name}` : "horn"}.` : " That's every one of them."}
      ${ja("目標をめざして運転しよう。")}</p>
    ${MISSION_GROUPS.map((group) => `<h2>${group.name} ${ja(group.japanese)}</h2>${pictureButtons(missionCards((id) => collection.completed(id), group.missions), "missions")}`).join("")}
    <div class="actions"><button id="back" type="button">Back</button></div>`, "setup");
  for (const each of MISSIONS) bind(`mission-${each.id}`, () => showBriefing(each));
  bind("back", showMenu);
}

/** What a mission asks for, before setting off. */
function showBriefing(chosen: Mission) {
  const { id, name, japanese, story, service: driven } = chosen;
  const { from, to, minutes } = missionTrip(chosen);
  const best = load(`mission-${id}`);
  const event = EVENTS.find((e) => e.id === chosen.event);
  const facts: [string, string][] = [
    ["Train", `${FLEET[driven.train].name}. ${FLEET[driven.train].detail}.`],
    ["Journey", `${from} to ${to} on the ${ROUTES[driven.route].data.name}${chosen.change ? ` and the ${ROUTES[chosen.change].data.name}` : ""}, about ${minutes} minutes`],
    ...(event ? [["Event", `${event.name}. Drive it whenever you like. In ordinary drives, the decorations are out from ${eventDates(event)}.`] as [string, string]] : []),
    ["Conditions", `${capital(whenText(driven))}, ${weatherNames[driven.weather]}. ${weatherNote(driven)}`],
    ["Help", driven.expert ? "None. This one is driven without braking hints." : "Shows when and how hard to brake"],
  ];
  showPanel(`<h1>${name} ${ja(japanese)}</h1>
    <p>${story}</p>
    <img class="scene" src="${preview(`mission-${id}`)}" width="576" height="324" alt="" />
    <h2>Goals ${ja("目標")}</h2>
    ${goalList(chosen, false)}
    <dl>${facts.map(([term, text]) => `<div><dt>${term}</dt><dd>${text}</dd></div>`).join("")}</dl>
    ${collection.completed(id) || best ? `<p>${collection.completed(id) ? "You've completed this mission." : "Not completed yet."}${best ? ` Your best score is ${Number(best)}.` : ""}</p>` : ""}
    <div class="actions"><button id="back" type="button">All missions</button><span></span>
    <button class="primary" id="start" type="button">Start mission ${ja("出発進行")}</button></div>`, "setup briefing");
  bind("back", showMissions);
  bind("start", () => startMission(chosen));
}

function startMission(chosen: Mission) {
  challenge = relaxing = duty = undefined;
  mission = chosen;
  startGame();
}

// A full day
const saveDay = () => save("day", JSON.stringify(day));
const hourText = (seconds: number) => formatClock(seconds % 86400).slice(0, 5);

/** Goes behind the scenes between journeys, with the train standing where it is and the sky at another hour. */
function standBy(sky: [number, number], weather: Weather, time: Time) {
  const { service: { route, back, train: id }, current } = sim;
  duty = undefined;
  newTrip();
  mode = "menu";
  menuView = "chase";
  hours = sky;
  sim = new Sim(onEvent, { route, back, train: id, season: day!.season, time, weather });
  assignTrains();
  applyConditions();
  sim.current = current;
  sim.position = sim.route.data.stations[current].stop;
  frameScene();
  $("hud").hidden = $("caption").hidden = true;
  announcer.stop();
}

/** Asks how to spend a new day. */
function showDayStart() {
  showPanel(`<h1>Full day ${ja("一日乗務")}</h1>
    <p>Work from the first train at ${hourText(SHIFTS[0].at)} to the last one at night. That's ${SHIFTS.length} short journeys, about half an hour of driving. Pick each train from the departure board. Your day is saved after every journey, so you can take a break.
      ${ja("始発から終電まで、六つの短い乗務。")}</p>
    <form>${picks("season", `Season ${ja("季節")}`, seasonCards(service.route), day?.season ?? service.season)}
    ${picks("style", `Driving style ${ja("運転モード")}`, [
      { value: "relaxed", name: "Guided", japanese: "ガイド付き", detail: "Shows when and how hard to brake" },
      { value: "expert", name: "Expert", japanese: "本格", detail: "No hints, and stricter scoring" },
    ], (day?.expert ?? service.expert) ? "expert" : "relaxed")}
    <p>The weather is a surprise.</p>
    <div class="actions"><button id="back" type="button">Back</button><span></span>
    ${day && isOver(day) ? '<button id="previous" type="button">See your last day</button>' : ""}
    <button class="primary" id="start" type="submit">Start the day ${ja("始業")}</button></div></form>`, "setup sky");
  bind("back", leaveGame);
  if (day && isOver(day)) bind("previous", showDayEnd);
  panel.querySelector("form")!.addEventListener("submit", (event) => {
    event.preventDefault();
    const chosen = new FormData(event.target as HTMLFormElement);
    day = startDay(Math.floor(Math.random() * 2 ** 31), dayKey(new Date()), chosen.get("season") as Season, chosen.get("style") === "expert");
    saveDay();
    showBoard();
  });
}

/** The day's journeys in order, with how the finished ones went. */
const timetable = () => `<ol class="shifts" aria-label="Your day">${SHIFTS.map((shift, i) => {
  const drive = day!.done[i];
  const now = i === day!.done.length;
  return `<li${now ? ' aria-current="step"' : drive ? ' class="done"' : ""}><b>${hourText(drive?.leaves ?? shift.at)}</b> ${shift.name}<small>${drive ? `${drive.score}<span class="hidden"> points out of</span><span aria-hidden="true">/</span>${drive.most}` : now ? "Next" : "–"}</small></li>`;
}).join("")}</ol>`;

/** Offers the trains that leave next. */
function showBoard() {
  const { done } = day!;
  const shift = SHIFTS[done.length];
  const weather = dayWeather(day!)[done.length];
  standBy(shift.sky, weather, shift.time);
  const trains = departures(day!);
  const sky = { clear: "Clear skies.", rain: "It's raining, so the rails are slippery.", snow: "It's snowing, so the rails are slippery.", fog: "It's foggy, so you won't see far." }[weather];
  showPanel(`<h1 id="title" tabindex="-1">${shift.name} ${ja(shift.japanese)}</h1>
    <p>${shift.note} ${sky}</p>
    ${timetable()}
    <h2>Pick your train ${ja("発車案内")}</h2>
    <ul class="board">${trains.map(({ service: { route, train: id, from = 0, season }, service: driven, leaves, minutes }, i) => {
      const { stations, name } = routeOf(driven).data;
      const stops = servedStations(driven);
      const [start, end] = [stations[from], stations[stops[stops.length - 1]]];
      return `<li><button id="departure-${i}" type="button" style="--route:${LINE_COLORS[route]}">
        <img src="${preview(skyPicture(route, season, weather === "clear" ? shift.time : weather))}" width="576" height="324" alt="" />
        <span class="led"><b>${hourText(leaves)}</b><b>${end.name} ${ja(end.kanji)}</b></span>
        <span class="about"><b>${FLEET[id].name} ${ja(FLEET[id].kanji)}</b> from ${start.name} on the ${name}<small>${stops.length - 1} stops, ${minutes} minutes</small></span></button></li>`;
    }).join("")}</ul>
    <div class="actions"><button id="menu" type="button">Main menu</button>
    ${done.length ? '<button id="fresh" type="button">Start a new day</button>' : ""}</div>`, "setup");
  trains.forEach((departure, i) => bind(`departure-${i}`, () => {
    challenge = relaxing = mission = undefined;
    duty = departure;
    startGame();
  }));
  bind("menu", leaveGame);
  if (done.length) bind("fresh", confirmNewDay);
  $("title").focus({ preventScroll: true });
}

function confirmNewDay() {
  const { length } = day!.done;
  showPanel(`<h1>Start a new day? ${ja("最初から")}</h1>
    <p>You've driven ${length} of today's ${SHIFTS.length} journeys. A new day starts again from the first train, and this one's score is lost. You keep your stamps.</p>
    <div class="actions"><button class="primary" id="back" type="button">Keep going</button><button id="fresh" type="button">Start a new day</button></div>`, "setup");
  bind("back", showBoard);
  bind("fresh", showDayStart);
}

/** How one journey of the day went. */
function showDutyResults() {
  const { shift, leaves } = duty!;
  const drive = recordDrive(sim, leaves);
  if (sim.finished && !drive.from) collected.rewards.push(...collection.finish(drive.route, drive.score / drive.most, []));
  day!.done.push(drive);
  day!.stamps.push(...collected.stamps);
  saveDay();
  const over = isOver(day!);
  const { score, most } = dayTotals(day!);
  if (over) collection.finishDay(day!.date, score / most);
  const [title, titleJa] = verdict(drive.score / drive.most, sim.results.some((r) => r.passedRed));
  const next = SHIFTS[day!.done.length];
  showPanel(`<h1>${title} ${ja(titleJa)}</h1>
    <p>${shift.name}: you scored ${drive.score} out of ${drive.most}. ${over ? "That was the last journey of the day." : `That's ${day!.done.length} of ${SHIFTS.length} journeys, and your day is saved.`}</p>
    ${haul()}
    ${scoreTable(wholeTrip())}
    ${lostPoints(sim.results)}
    <div class="actions"><button class="primary" id="onward" type="button">${over ? `See your day ${ja("一日のまとめ")}` : `Next: ${next.name.toLowerCase()}, ${hourText(next.at)}`}</button>
    ${over ? "" : '<button id="menu" type="button">Take a break</button>'}</div>`);
  bind("onward", over ? showDayEnd : showBoard);
  if (!over) bind("menu", leaveGame);
}

/** The whole day, once the last train is in. */
function showDayEnd() {
  const { done, date, stamps } = day!;
  const totals = dayTotals(day!);
  const points = totals.score / totals.most;
  standBy([23.9, 24], dayWeather(day!)[SHIFTS.length - 1], "night");
  const [title, titleJa] = points >= 0.9 ? ["A day to remember", "見事な一日"] : points >= 0.7 ? ["A good day's work", "お疲れさまでした"] : ["Home at last", "お疲れさまでした"];
  const facts: [string, string][] = [
    ["Score", `${totals.score} out of ${totals.most}`],
    ["On time", `${totals.onTime} of ${totals.stops} stops`],
    ["Perfect stops", String(totals.perfect)],
    ["Distance", `${(totals.metres / 1000).toFixed(1)} km on ${totals.lines === 1 ? "one line" : `${totals.lines} lines`}`],
    ...(stamps.length ? [["New stamps", stamps.length > 3 ? String(stamps.length) : stamps.join(", ")] as [string, string]] : []),
  ];
  showPanel(`<h1>${title} ${ja(titleJa)}</h1>
    <p>From the first train to the last, that's a whole day on the rails.</p>
    <div class="dayend">${dayStamp(date, points >= 0.9)}
      <dl>${facts.map(([term, text]) => `<div><dt>${term}</dt><dd>${text}</dd></div>`).join("")}</dl></div>
    <table><thead><tr><th>Journey</th><th>Train</th><th>Score</th></tr></thead><tbody>${done.map((d, i) => {
      const { stations, name } = routeOf(d).data;
      return `<tr><td>${hourText(d.leaves)} ${SHIFTS[i].name}<small>${stations[d.from].name} to ${stations[d.to].name}, ${name}</small></td><td>${FLEET[d.train].name}</td><td>${d.score}/${d.most}</td></tr>`;
    }).join("")}</tbody></table>
    <div class="actions"><button id="menu" type="button">Main menu</button><button id="share" type="button">Share result</button><span></span>
    <button class="primary" id="fresh" type="button">New day</button></div>`, "setup");
  bind("menu", leaveGame);
  bind("share", () => void share(dayText()));
  bind("fresh", showDayStart);
}

/** A full day to paste anywhere, with one square for each journey. */
function dayText() {
  const { done, date } = day!;
  const { score, most } = dayTotals(day!);
  return [
    `kakueki 各駅 full day 一日乗務 ${date}`,
    `${done.map((d) => square((d.score / d.most) * 100)).join("")} ${score}/${most}`,
    "https://kim-fung.github.io/kakueki/",
  ].join("\n");
}

/** Opens the start screen on its first page. */
function showMenu() {
  mode = "menu";
  menuView = MENU_VIEWS.home;
  poseScene();
  frameScene();
  $("hud").hidden = true;
  const underway = day && !isOver(day) && day.done.length ? day.done.length : 0;
  const returning = load("service") !== null;
  const verb = { drive: "Start driving", auto: "Start autopilot", relax: "Start watching" }[way];
  const today = dayKey(new Date());
  const best = load(bestKey(service, today));
  const event = eventOn(new Date());
  const special = event && MISSIONS.find((m) => m.event === event.id);
  const missionsDone = MISSIONS.filter(({ id }) => collection.completed(id)).length;
  showPanel(`<h1>kakueki ${ja("各駅")}</h1>
    <p>Drive the trains of a fictional Japanese city, from neon streets to snowy mountains.
      ${ja("ネオンの街、海辺の線路、雪の山。架空の街の電車を運転しよう。")}</p>
    ${event ? `<button class="event" id="event" type="button"><img src="${preview(`mission-${special!.id}`)}" width="576" height="324" alt="" />
      <span class="text"><b>${event.name} ${ja(event.japanese)}</b><small>${event.detail}, until ${dateText(event.to)}.</small></span><em>${special!.name}</em></button>` : ""}
    <h2>How would you like to travel? ${ja("旅のスタイル")}</h2>
    ${pictureButtons([
      { value: "drive", name: "Drive", japanese: "運転する", detail: "Pick a line, a train and the weather", picture: "mode-drive" },
      { value: "day", name: "Full day", japanese: "一日乗務", detail: underway ? `${underway} of ${SHIFTS.length} driven. Next: ${SHIFTS[underway].name.toLowerCase()}` : "First train to last, in six short drives", picture: "mode-day" },
      { value: "missions", name: "Missions", japanese: "任務", detail: `${MISSIONS.length} drives with goals to meet${missionsDone ? `, ${missionsDone} complete` : ""}`, picture: "mode-missions" },
      { value: "autopilot", name: "Autopilot", japanese: "自動運転", detail: "It drives itself", picture: "mode-auto" },
      { value: "relax", name: "Relax", japanese: "車窓の旅", detail: "Changing views and quiet music", picture: "mode-relax" },
      { value: "daily", name: "Today's challenge", japanese: "本日の運転", detail: `${describe(dailyChallenge(today).service)}${best ? `. Your best: ${Number(best)}` : ""}`, picture: "mode-daily" },
    ], "ways")}
    <div class="again"><div><b>${returning ? `Same as last time ${ja("前回と同じ")}` : `First time here? ${ja("はじめての方へ")}`}</b>
      <small>${returning ? summary() : `An easy first drive, about ${journey(service.short).minutes} minutes`}</small></div>
      <button class="primary" id="start" type="button">${verb} ${ja("出発進行")}</button></div>
    <div class="actions"><button id="help" type="button">How to drive ${ja("運転方法")}</button>
    <button id="map" type="button">Metro map ${ja("路線図")}</button>
    <button id="book" type="button">Stamp book ${ja("駅スタンプ")}</button>
    <button id="quality" type="button">${qualityLabel()}</button></div>`, "setup");
  for (const [id, next] of [["drive", "drive"], ["autopilot", "auto"], ["relax", "relax"]] as const) {
    bind(id, () => {
      setWay(next);
      showStep("line");
    });
  }
  bind("start", begin);
  bind("missions", showMissions);
  if (special) bind("event", () => showBriefing(special));
  bind("day", () => (day && !isOver(day) ? showBoard() : showDayStart()));
  bind("daily", () => {
    mission = duty = undefined;
    challenge = today;
    startGame();
  });
  bind("help", showHelp);
  bind("map", showMap);
  bind("book", showBook);
  bindQuality();
  preload("line", service.route, service.season, painted);
}

/** Which way to go along the chosen line. */
function directionPicks() {
  const { stations } = ROUTES[service.route].data;
  const [first, last] = [stations[0], stations.at(-1)!];
  return picks("way", `Direction ${ja("行き先")}`, [
    { value: "out", name: `To ${last.name}`, japanese: `${last.kanji}方面`, detail: `From ${first.name}` },
    { value: "back", name: `To ${first.name}`, japanese: `${first.kanji}方面`, detail: `From ${last.name}` },
  ], service.back ? "back" : "out");
}

/** The times and weather to choose from, as they look in the chosen season. */
const skyPicks = () => picks("time", `Time ${ja("時間")}`, timeCards(service.route, service.season), service.time)
  + picks("weather", `Weather ${ja("天気")}`, weatherCards(service.route, service.season), service.weather);

function showStep(step: Step) {
  menuView = MENU_VIEWS[step];
  const steps = STEPS[way];
  const at = steps.indexOf(step);
  const last = at === steps.length - 1;
  const [, japanese, title] = STEP_NAMES[step];
  const verb = { drive: "Start driving", auto: "Start autopilot", relax: "Start watching" }[way];
  const pages: Record<Step, () => string> = {
    line: () => `${picks("route", "Line", lineCards(), service.route)}<div id="directions">${directionPicks()}</div>`,
    train: () => picks("train", "Train", trainCards(painted), service.train, 2),
    sky: () => picks("season", `Season ${ja("季節")}`, seasonCards(service.route), service.season)
      + `<div id="skies">${skyPicks()}</div>`,
    ready: readyPage,
  };
  showPanel(`${progress(way, step)}
    <form aria-labelledby="title"><h1 id="title" tabindex="-1">${title} ${ja(japanese)}</h1>
    <div class="page ${step}">${pages[step]()}</div>
    <div class="actions"><button id="back" type="button">Back</button>
    <span></span>
    ${last ? "" : `<button id="skip" type="button">${verb.replace(/ (.+)/, '<span class="more"> $1</span>')} now</button>`}
    <button class="primary" type="submit"${last ? ' id="start"' : ""}>${last ? `${verb} ${ja("出発進行")}` : `Next<span class="more">: ${STEP_NAMES[steps[at + 1]][0].toLowerCase()}</span>`}</button></div></form>`, "setup");
  // Start reading from the heading, so the choices are next in line for the keyboard.
  // The final page needs no choices, so there the start button keeps the focus.
  if (step !== "ready") $("title").focus({ preventScroll: true });
  panel.querySelector("form")!.addEventListener("submit", (event) => {
    event.preventDefault();
    if (last) begin();
    else showStep(steps[at + 1]);
  });
  panel.querySelector("form")!.addEventListener("change", ({ target }) => {
    const { name, value } = target as HTMLInputElement;
    choose(name, value);
    if (name === "season") $("skies").innerHTML = skyPicks();
    if (name === "route") $("directions").innerHTML = directionPicks();
    if (step === "ready") setText("note", readyNote());
  });
  panel.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((button) =>
    button.addEventListener("click", () => showStep(button.dataset.step as Step)));
  bind("back", () => (at ? showStep(steps[at - 1]) : showMenu()));
  if (!last) bind("skip", begin);
  preload(steps[at + 1], service.route, service.season, painted);
}

function readyPage() {
  const { data } = ROUTES[service.route];
  const { season } = service;
  const [time, weather] = [TIME_NAMES[service.time], WEATHER_NAMES[service.weather]];
  const sky = skyPicture(service.route, season, service.weather === "clear" ? service.time : service.weather);
  const chosen: [step: Step, picture: string, text: string, japanese: string][] = [
    ["line", `line-${service.route}`, lineText(service), `${data.kanji}・${terminusOf(service).kanji}方面`],
    ["train", trainPicture(service.train, painted(service.train)), FLEET[service.train].name, FLEET[service.train].kanji],
    ["sky", sky, `${capital(whenText(service))}, ${weatherNames[service.weather]}`, `${season === "mixed" ? "" : `${SEASON_NAMES[season][1]}・`}${time[1]}・${weather[1]}`],
  ];
  const [short, full] = [journey(true), journey(false)];
  const single = short.count === full.count;
  return `<div class="picks chosen" style="--columns:3">${chosen.map(([step, picture, text, japanese]) =>
      `<button class="face" type="button" data-step="${step}"><img src="${preview(picture)}" width="576" height="324" alt="" />
        <span class="text"><b>${text}</b><small lang="ja">${japanese}</small><em>Change</em></span></button>`).join("")}</div>
    ${picks("trip", `Journey ${ja("区間")}`, [
      ...(single ? [] : [{ value: "short", name: "Short", japanese: "短区間", detail: short.text }]),
      { value: "full", name: "Full line", japanese: "全区間", detail: full.text },
    ], service.short && !single ? "short" : "full")}
    ${way === "drive" ? picks("style", `Driving style ${ja("運転モード")}`, [
      { value: "relaxed", name: "Guided", japanese: "ガイド付き", detail: "Shows when and how hard to brake" },
      { value: "expert", name: "Expert", japanese: "本格", detail: "No hints, and stricter scoring" },
    ], service.expert ? "expert" : "relaxed") : ""}
    <p id="note" role="status">${readyNote()}</p>
    ${way === "drive" ? `<details><summary>How to drive ${ja("運転方法")}</summary>${howToDrive}</details>` : ""}`;
}

function readyNote() {
  const { stations } = routeOf(service).data;
  const change = changesOn(service).map(({ station, connection }) =>
    ` You can change to the ${ROUTES[connection.route].data.name} at ${stations[station].name}.`).join("");
  if (service.auto) return `The train drives itself, so nothing is scored.${change}`;
  const best = load(bestKey(service));
  return `${weatherNote(service)} ${best ? `Your best for this service is ${Number(best)} out of ${journey(service.short).count * 100}.` : "You haven't driven this service yet."}${change}`;
}

/** Moves the picture aside so the start screen doesn't cover the train. */
function frameScene() {
  const card = Math.min(660, innerWidth);
  if (mode === "menu" && innerWidth >= 1000) camera.setViewOffset(innerWidth, innerHeight, -(card + 24) / 2, 0, innerWidth, innerHeight);
  else camera.clearViewOffset();
}

/** Every station's stamp, and what good driving has earned. */
function showBook() {
  const { count, days } = collection;
  const pages = Object.values(ROUTES).map(({ data }) => {
    const stations = STAMP_STATIONS.filter((s) => s.line === data.id);
    return `<h2 style="--route:${LINE_COLORS[data.id]}">${data.name} ${ja(data.kanji)}</h2>
      <ul class="stamps">${stations.map(({ name }) => {
        const stamp = collection.stamp(name);
        return `<li>${stampPicture(name, stamp)}<b>${name}</b><span class="hidden">${stamp ? `, stamped${stamp.perfect ? " with a gold star" : ""}` : ", not stamped yet"}</span></li>`;
      }).join("")}</ul>`;
  }).join("");
  showPanel(`<h1>Stamp book ${ja("駅スタンプ")}</h1>
    <p>${count ? `You have ${count} of ${STAMP_STATIONS.length} stamps.` : "Drive to a station to collect its stamp."} Stop within ${PERFECT * 100} cm of the marker for a gold star.
      ${ja("駅に着くと、スタンプがもらえます。")}</p>
    ${pages}
    <h2>Seasonal events ${ja("季節の行事")}</h2>
    <ul class="stamps">${EVENTS.map((event) => {
      const stamped = collection.completed(MISSIONS.find((m) => m.event === event.id)!.id);
      return `<li>${eventStamp(event, stamped)}<b>${event.name}</b><span class="hidden">${stamped ? ", stamped" : ", not stamped yet"}</span></li>`;
    }).join("")}</ul>
    ${days ? `<h2>Full days ${ja("一日乗務")}</h2>
      <div class="dayend">${dayStamp(days.date, days.best >= 0.9)}<p>You've worked ${days.count === 1 ? "one full day" : `${days.count} full days`}. ${days.count === 1 ? "You" : "On your best one you"} scored ${Math.floor(days.best * 100)}% of the points.</p></div>` : ""}
    <h2>Rewards ${ja("ごほうび")}</h2>
    <ul class="rewards">${REWARDS.map(rewardCard).join("")}</ul>
    <div class="actions"><button class="primary" id="back" type="button">Back</button></div>`, "setup book");
  panel.querySelectorAll<HTMLInputElement>("[data-reward]").forEach((input) => input.addEventListener("change", () => {
    collection.use(input.dataset.reward as RewardId, input.checked);
    // Only one horn sounds at a time, so another may have been turned off
    panel.querySelectorAll<HTMLInputElement>("[data-reward]").forEach((other) => { other.checked = collection.isUsing(other.dataset.reward as RewardId); });
    assignTrains();
  }));
  bind("back", showMenu);
}

function rewardCard({ id, name, japanese, detail, goal, train }: Reward) {
  const earned = collection.has(id);
  const picture = train ? `<img src="${preview(trainPicture(train, id))}" width="576" height="324" alt="" />` : "<i aria-hidden=\"true\">♪</i>";
  const text = `${picture}<span class="text"><b>${name} ${ja(japanese)}</b><small>${detail}</small><small class="goal">${earned ? "Earned" : goal}</small></span>`;
  return `<li>${earned
    ? `<label><input type="checkbox" role="switch" data-reward="${id}"${collection.isUsing(id) ? " checked" : ""} /><span class="face">${text}<em aria-hidden="true"></em></span></label>`
    : `<div class="face locked">${text}</div>`}</li>`;
}

const mapPicture = (svg: string) => `<div class="map" tabindex="0" role="group" aria-label="Metro map">${svg}</div>`;

function showMap() {
  showPanel(`<h1>Metro map ${ja("路線図")}</h1>
    <p>Four lines, with five places to change between them.
      ${ja("四つの路線は、五つの駅でつながります。")}</p>
    ${mapPicture(metroMap())}
    <div class="actions">${Object.values(ROUTES).map(({ data }) =>
      `<button data-route="${data.id}" type="button">Choose ${data.name}</button>`).join("")}
    <button class="primary" id="back" type="button">Back</button></div>`);
  panel.querySelectorAll<HTMLButtonElement>("[data-route]").forEach((button) => button.addEventListener("click", () => {
    choose("route", button.dataset.route!);
    showStep("train");
  }));
  bind("back", showMenu);
}

function describe({ route, back, train, season, time, weather, short }: Service) {
  const stops = servedStations({ route, back, train, short });
  const { stations, name } = routeOf({ route, back }).data;
  return `${name}, ${FLEET[train].name.toLowerCase()} to ${stations[stops[stops.length - 1]].name}, ${whenText({ season, time })}, ${weatherNames[weather]}`;
}

function showPause() {
  showPanel(`<h1>Paused ${ja("一時停止")}</h1>
    ${mission ? `<h2>${mission.name} ${ja(mission.japanese)}</h2>${goalList(mission)}` : duty ? `<h2>${duty.shift.name} ${ja(duty.shift.japanese)}, journey ${day!.done.length + 1} of ${SHIFTS.length}</h2>` : ""}
    ${mapPicture(metroMap({ service: sim.service, sim }))}
    <div class="actions"><button class="primary" id="resume" type="button">Resume</button>
    ${canPhotograph() ? `<button id="photograph" type="button">Photo mode ${ja("撮影モード")}</button>` : ""}
    <button id="restart" type="button">Restart</button>
    <button id="menu" type="button">${leaveLabel()}</button>
    <button id="quality" type="button">${qualityLabel()}</button></div>`);
  if (canPhotograph()) bind("photograph", openPhoto);
  // On a narrow screen, scroll the map to the train
  const map = panel.querySelector<HTMLElement>(".map")!;
  map.scrollLeft = (mapPoint(sim.service.route, sim.route.along(sim.position))[0] / MAP.width) * map.scrollWidth - map.clientWidth / 2;
  bind("resume", resume);
  bind("restart", startGame);
  bind("menu", leaveGame);
  bindQuality();
}

const leaveLabel = () => (mission ? "All missions" : duty ? "Departure board" : "Change service");

/** The headline for a score, given as a share of the points available. */
function verdict(share: number, passedRed: boolean): [string, string] {
  if (passedRed) return share >= 0.4 ? ["Mind the signals", "信号に注意"] : ["Room for practice", "もう少し練習"];
  if (share >= 0.9) return ["Superb driving", "見事な運転"];
  if (share >= 0.7) return ["A smooth service", "快適な運行"];
  return share >= 0.4 ? ["Everyone got home", "無事に到着"] : ["Room for practice", "もう少し練習"];
}

/** Offers another line where a trip ends at one, or the way back at the end of the line. */
function carryOnButton() {
  const [to, home] = [connectionHere(), returnHere()];
  return to ? `<button class="primary" id="onward" type="button">Carry on along the ${ROUTES[to.route].data.name} ${ja("のりかえ")}</button>`
    : home ? `<button class="primary" id="onward" type="button">Head back to ${terminusOf(home).name} ${ja("折り返し")}</button>` : "";
}

function bindCarryOn() {
  const to = connectionHere() ?? returnHere();
  if (to) bind("onward", () => boardConnection(to));
}

/** The autopilot isn't scored, so its journeys end with a simple goodbye. */
function showArrival() {
  const { stations } = sim.route.data;
  const trip = wholeTrip();
  const [first, last] = [routeOf(trip[0]).data.stations[0], stations[sim.current]];
  const stops = trip.reduce((sum, leg) => sum + leg.results.length, 0);
  showPanel(`<h1>You've arrived ${ja("終点に到着")}</h1>
    <p>The autopilot drove you from ${first.name} to ${last.name}, stopping ${stops} times. Fancy a turn at the controls?
      ${ja(`${first.kanji}から${last.kanji}まで、自動運転でお届けしました。`)}</p>
    <div class="actions">${carryOnButton()}<button${carryOnButton() ? "" : ' class="primary"'} id="again" type="button">Ride again</button>
    <button id="menu" type="button">Change service</button></div>`);
  bindCarryOn();
  bind("again", startGame);
  bind("menu", leaveGame);
}

/** Every line driven on this trip, up to now. */
const wholeTrip = (): Leg[] => [...legs, { route: sim.service.route, back: sim.service.back, results: sim.results }];

/** New stamps and rewards, for the results. */
function haul() {
  const { stamps, rewards } = collected;
  if (!stamps.length && !rewards.length) return "";
  const tally = `${stamps.length} new ${stamps.length === 1 ? "stamp" : "stamps"}`;
  return `<div class="haul">${stamps.length ? `<h2>${tally} ${ja("駅スタンプ")}</h2>
      <ul class="stamps">${stamps.map((name) => `<li>${stampPicture(name, collection.stamp(name))}<b>${name}</b></li>`).join("")}</ul>` : ""}
    ${rewards.length ? `<h2>New ${rewards.length === 1 ? "reward" : "rewards"} ${ja("ごほうび")}</h2>
      <ul>${rewards.map((r) => `<li><b>${r.name}</b>: ${r.detail[0].toLowerCase()}${r.detail.slice(1)}</li>`).join("")}</ul>
      <p>In use from your next drive. Switch rewards on and off in the stamp book.</p>` : ""}</div>`;
}

/** Every stop's points, under its line if there was more than one. */
function scoreTable(trip: Leg[]) {
  const rows = trip.map((leg) => (trip.length === 1 ? "" : `<tr class="leg"><th colspan="5" scope="rowgroup">${lineText(leg)} ${ja(ROUTES[leg.route].data.kanji)}</th></tr>`) + leg.results.map((r) => r.missed
    ? `<tr><td>${r.station}</td><td colspan="3">Passed without stopping</td><td>0</td></tr>`
    : `<tr><td>${r.station}</td><td>${r.accuracy}/50</td><td>${r.punctuality}/30</td><td>${r.smoothness}/20</td><td>${r.total}</td></tr>`).join("")).join("");
  return `<table><thead><tr><th>Station</th><th>Stop</th><th>On time</th><th>Smooth</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function lostPoints(results: StationResult[]) {
  const notes = results.filter((r) => !r.missed).flatMap((r) => r.notes.map((note) => `<li>${r.station}: ${note}</li>`)).join("");
  return notes && `<h2>Where you lost points ${ja("減点の内訳")}</h2><ul>${notes}</ul>`;
}

function showResults() {
  if (duty) return showDutyResults();
  if (sim.service.auto) return showArrival();
  const trip = wholeTrip();
  const [score, maxScore] = [totalScore(trip), mostPossible(trip)];
  // Only a trip along a whole line can be compared with an earlier one
  const single = trip.length === 1;
  const key = mission ? `mission-${mission.id}` : bestKey(sim.service, challenge);
  const previous = Number(load(key) ?? 0);
  if ((single || mission) && score > previous) save(key, String(score));
  const complete = mission?.goals.every((goal) => goal.judge(tripOf(sim, legs)) === "done");
  if (complete) collected.rewards.push(...collection.complete(mission!.id));
  if (!sim.service.from && sim.finished) collected.rewards.push(...collection.finish(sim.service.route, sim.score / sim.maxScore, []));
  collected.rewards.push(...collection.finish(sim.service.route, 0, trip.filter((leg) => leg.results.some((r) => !r.missed)).map((leg) => leg.route)));
  const results = trip.flatMap((leg) => leg.results);
  const [title, titleJa] = mission ? (complete ? ["Mission complete", "任務達成"] : ["Not this time", "もう一息"]) : verdict(score / maxScore, results.some((r) => r.passedRed));
  const following = complete ? MISSIONS.find(({ id }) => !collection.completed(id)) : undefined;
  const again = mission ? "Try again" : "Drive again";
  const extra = following ? `<button class="primary" id="following" type="button">Next mission: ${following.name}</button>` : carryOnButton();
  showPanel(`<h1>${title} ${ja(titleJa)}</h1>
    ${mission ? `<h2>${mission.name} ${ja(mission.japanese)}</h2>${goalList(mission)}` : ""}
    <p>You scored ${score} out of ${maxScore}${single ? "" : ` over ${trip.length} journeys`}.${!single && !mission ? "" : score > previous ? ` That's your best ${mission ? "on this mission" : challenge ? "today" : "on this service"}.` : ` Your best is ${previous}.`}
      ${sim.plan.incidents.length ? "<br />" + sim.plan.incidents.map(incidentRecap).join(" ") : ""}</p>
    ${haul()}
    ${scoreTable(trip)}
    ${lostPoints(results)}
    <div class="actions">${extra}<button${extra ? "" : ' class="primary"'} id="again" type="button">${again}</button>
    <button id="share" type="button">Share result</button>
    <button id="menu" type="button">${leaveLabel()}</button></div>`);
  if (following) bind("following", () => {
    leaveGame();
    showBriefing(following);
  });
  else bindCarryOn();
  bind("share", () => void share(resultText()));
  bind("again", startGame);
  bind("menu", leaveGame);
}

const incidentRecap = (incident: Incident) => ({
  held: sim.opposing ? "The train coming the other way was late." : "The train ahead was held up.",
  slow: "There was track work on the line.",
  crowd: "One platform was extra busy.",
})[incident.kind];

const square = (points: number) => (points >= 90 ? "🟩" : points >= 70 ? "🟨" : points > 0 ? "🟧" : "🟥");

/** A short summary that can be pasted anywhere, with one square for each stop. */
function resultText() {
  const { service: driven } = sim;
  const trip = wholeTrip();
  const squares = trip.flatMap((leg) => leg.results).map((r) => square(r.total)).join("");
  return [
    `kakueki 各駅${challenge ? ` daily ${challenge}` : mission ? ` mission: ${mission.name} ${mission.japanese}` : ""}`,
    `${trip.map(({ route }) => `${ROUTES[route].data.name} ${ROUTES[route].data.kanji}`).join(" → ")}, ${sim.train.name.toLowerCase()}, ${whenText(driven)}, ${weatherNames[driven.weather]}`,
    `${squares} ${totalScore(trip)}/${mostPossible(trip)}`,
    "https://kim-fung.github.io/kakueki/",
  ].join("\n");
}

async function share(text: string) {
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      setText("share", "Copied");
      setTimeout(() => $("share") && setText("share", "Share result"), 2000);
    }
  } catch (error) {
    if ((error as Error).name === "AbortError" || document.querySelector(".copy")) return;
    // Copying can be blocked, so offer the text to copy by hand
    const box = document.createElement("textarea");
    box.className = "copy";
    box.readOnly = true;
    box.rows = 4;
    box.value = text;
    box.setAttribute("aria-label", "Your result, ready to copy");
    document.querySelector(".actions")!.before(box);
    box.select();
  }
}

/** How full the trains are at each time of day. */
const BUSY: Record<Time, number> = { sunrise: 0.9, day: 0.62, sunset: 0.85, night: 0.5 };

/** The service about to run. */
const nextService = (): Service => onward ?? relaxing ?? duty?.service ?? (challenge ? dailyChallenge(challenge).service : mission?.service) ?? { ...service };

function resetGame() {
  const daily = challenge ? dailyChallenge(challenge) : undefined;
  const chosen = nextService();
  // Other trains and surprises differ every run, except in the daily challenge
  const seed = daily?.seed ?? Math.floor(Math.random() * 2 ** 31);
  sim = new Sim(onEvent, chosen, mission ? missionPlan(mission, chosen, weatherBefore) : duty ? dutyPlan(duty, seed) : createPlan(chosen, seed, !relaxing, weatherBefore));
  hours = duty?.shift.sky;
  // Boarding takes the last few seconds before it leaves
  if (duty) sim.startAt(duty.leaves - 10);
  $("goals").hidden = !mission;
  goalStates = [];
  assignTrains();
  train.board(hours ? 0.12 + busyAt(hours[0]) * 0.83 : BUSY[chosen.time], seed);
  world.setWorks(sim.slowZone);
  applyConditions();
  const run = duty?.shift.id;
  announce = createAnnouncements(sim, run === "first" || run === "last" ? run : run === "rush" ? "morning" : undefined);
  rig.reset();
  rig.recentre(true);
  strip.build(sim);
  pilot = new Autopilot();
  director.start();
  departing = idle = 0;
  changing = undefined;
  document.body.classList.toggle("relaxing", relaxing !== undefined);
  document.body.classList.toggle("automatic", sim.service.auto);
  $("music").hidden = !relaxing;
  audio.setMusic(relaxing !== undefined && musicOn);
  // Give the new scene a couple of frames to appear before lifting any fade
  requestAnimationFrame(() => requestAnimationFrame(() => $("fade").classList.remove("on")));
  messageUntil = 0;
  oncomingPosition = sim.opposing?.position ?? 900;
  nextAnnounced = approachAnnounced = 0;
  $("caption").hidden = true;
  // Or the last stamp would come down again as the controls reappear
  $("stamp").classList.remove("pressed");
  announcer.stop();
}

/** Forgets the lines already driven, ready for a new trip. */
function newTrip() {
  onward = undefined;
  legs = [];
  skyBefore = 0;
  weatherBefore = undefined;
  collected = { stamps: [], rewards: [] };
}

/** Milliseconds the loading screen stays up for at least, so that it never just flashes past. */
const LOADING = 800;

/** Gets the next journey ready and begins it. Unless its line is already built, a loading screen covers the wait. */
function setOff(prepare: () => void, ready = false) {
  const go = () => {
    $("hud").hidden = false;
    if (mode !== "playing") resume();
    announceStation(announce.boarding(sim.current));
  };
  if (ready) {
    prepare();
    go();
    return;
  }
  void (async () => {
    mode = "loading";
    const since = performance.now();
    audio.start(true);
    announcer.unlock();
    await showLoading(signFor(nextService()));
    prepare();
    panel.hidden = true;
    frameScene();
    updateConditions(0);
    preparing = true;
    await atmosphere.prepare().finally(() => { preparing = false; });
    // The first pictures of a new place are the slowest
    await pictures(2);
    await new Promise((resolve) => setTimeout(resolve, since + LOADING - performance.now()));
    go();
    hideLoading();
  })();
}

function startGame() {
  if (isLoading()) return;
  newTrip();
  setOff(resetGame);
}

function leaveGame() {
  if (duty && mode !== "finished") return showBoard();
  const wasMission = mission !== undefined;
  challenge = relaxing = mission = duty = undefined;
  newTrip();
  resetGame();
  showMenu();
  if (wasMission) showMissions();
}

function resume() {
  mode = "playing";
  frameScene();
  panel.hidden = true;
  $("hud").inert = false;
  slowFrames.reset();
  audio.start();
  announcer.resume();
  if (selfDriving()) void keepAwake();
}

let wakeLock: WakeLockSentinel | undefined;
/** Stops the screen turning off while someone is only watching. */
async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request("screen");
    if (mode !== "playing") void wakeLock?.release();
  } catch {
    // Not every browser or battery setting allows this
  }
}

/** Moves to the other train once the picture has faded. */
function updateChange(dt: number) {
  if (!changing) return;
  changing.left -= dt;
  if (changing.left <= 0) boardConnection(changing.to);
}

/** Runs relax mode: camera changes, then on to the next line at the end. */
function updateRelax(dt: number) {
  if (!relaxing) return;
  director.update(dt, sim, rig);
  idle += dt;
  document.body.classList.toggle("idle", idle > 4);
  if (departing <= 0) return;
  departing -= dt;
  if (departing < 1.2) $("fade").classList.add("on");
  if (departing > 0) return;
  // Change trains where the lines meet. Elsewhere, head back along the same line, and from there to the start of the next one
  const { route, back } = relaxing;
  const lines = Object.keys(ROUTES) as RouteId[];
  const next = connectionAt(route, sim.current, back) ?? { route: back ? lines[(lines.indexOf(route) + 1) % lines.length] : route, back: !back, from: undefined };
  relaxing = { ...relaxing, ...next };
  weatherBefore = sim.weather;
  setOff(resetGame, worlds.has(relaxing.route));
}

function wake() {
  idle = 0;
  document.body.classList.remove("idle");
}
for (const type of ["pointermove", "pointerdown", "keydown", "focusin"]) addEventListener(type, wake);

function pause() {
  if (mode !== "playing") return;
  mode = "paused";
  hold();
  showPause();
}

/** Quietens everything while the journey stands still. */
function hold() {
  wake();
  void wakeLock?.release();
  audio.suspend();
  announcer.pause();
}

// Photo mode
/** The moment being photographed. Nothing changed here carries over to the journey. */
let photo: { scene: Scene; from: Mode; shot: Shot; start: Shot; restore: () => void; ground: Ground; limits: typeof LIMITS; soaked: boolean; busyUntil: number } | undefined;
const flying = new FlyingCamera();
const held = new Set<string>();
const INDOORS: Shot[] = ["cab", "cockpit", "seat"];
/** Saved pictures are at least this many pixels wide. */
const PICTURE = 2560;

function openPhoto() {
  if ((mode !== "playing" && mode !== "paused") || changing || !canPhotograph()) return;
  if (mode === "playing") hold();
  const shot: Shot = relaxing ? director.view : view;
  photo = {
    scene: { season: sim.service.season, weather: sim.weather }, from: mode, shot, start: shot,
    restore: atmosphere.remember(), ground: new Ground(world.root), limits: LIMITS, soaked: false, busyUntil: 0,
  };
  mode = "photo";
  held.clear();
  panel.hidden = $("hud").hidden = true;
  flying.copy(camera);
  measureRoom();
  const box = $("photo");
  box.innerHTML = photoControls(photo.scene, INDOORS.includes(shot));
  box.hidden = false;
  box.classList.remove("away");
  box.inert = false;
  $<HTMLInputElement>("photo-time").value = String(Math.round((skyHour() ?? hourDuring(sim.service.time, skyShare())) * 4) / 4);
  showLens();
  showScene();
  for (const id of ["time", "zoom", "tilt"]) $("photo-" + id).addEventListener("input", () => {
    const { valueAsNumber } = $<HTMLInputElement>("photo-" + id);
    if (id === "time") photo!.scene.hour = valueAsNumber;
    else if (id === "zoom") flying.zoom = 2 ** valueAsNumber;
    else flying.tilt = valueAsNumber;
    showLens();
    showScene();
  });
  box.querySelectorAll<HTMLInputElement>("[type=radio]").forEach((input) => input.addEventListener("change", () => {
    const before = photo!.scene.weather;
    photo!.scene = input.name === "photo-season" ? inSeason(photo!.scene, input.value as Season) : { ...photo!.scene, weather: input.value as Weather };
    if (input.name === "photo-season") {
      world.setSeason(photo!.scene.season);
      atmosphere.refreshShadows();
    }
    if (photo!.scene.weather !== before) {
      atmosphere.setWeather(photo!.scene.weather);
      photo!.soaked = true;
      soakGlass();
    }
    showScene();
  }));
  bind("photo-outside", () => {
    photo!.shot = "front";
    rig.recentre(true);
    rig.update("front", sim, 0, 0, train.ride);
    startShot();
  });
  bind("photo-reset", () => {
    photo!.shot = photo!.start;
    stage(photo!.shot, 0);
    rig.update(photo!.shot, sim, 0, 0, train.ride);
    startShot();
  });
  bind("photo-hide", () => showControls(false));
  bind("photo-close", closePhoto);
  bind("photo-save", () => void savePhoto());
  $("photo-save").focus({ preventScroll: true });
}

/** Lets the camera stay as far out as it already is, but no further. */
function measureRoom() {
  const { away, high } = keepNear(flying.position.clone(), sim.route, sim.position, sim.train.length);
  photo!.limits = { away: Math.max(away, LIMITS.away), high: Math.max(high, LIMITS.high) };
}

/** Begins again from wherever the usual camera has just been put. */
function startShot() {
  flying.copy(camera);
  measureRoom();
  const inside = INDOORS.includes(photo!.shot);
  const button = $("photo-outside");
  if (!inside && document.activeElement === button) $("photo-reset").focus();
  button.hidden = !inside;
  $("photo-moves").hidden = inside;
  showLens();
}

/** Shows the camera settings, and draws the scene smoothly for a moment. */
function showLens() {
  const zoom = $<HTMLInputElement>("photo-zoom");
  const tilt = $<HTMLInputElement>("photo-tilt");
  const time = $<HTMLInputElement>("photo-time");
  zoom.value = String(Math.log2(flying.zoom));
  tilt.value = String(flying.tilt);
  for (const [input, text] of [[zoom, zoomText(flying.zoom)], [tilt, tiltText(flying.tilt)], [time, clockText(time.valueAsNumber)]] as const) {
    setText(`${input.id}-value`, text);
    input.setAttribute("aria-valuetext", text);
  }
  photo!.busyUntil = performance.now() + 600;
}

function showScene() {
  const { season, weather } = photo!.scene;
  const missing = missingIn(season);
  for (const input of $("photo").querySelectorAll<HTMLInputElement>("[name=photo-weather]")) {
    input.checked = input.value === weather;
    input.disabled = missing.includes(input.value as Weather);
  }
  photo!.busyUntil = performance.now() + 600;
}

/** Wets the windscreen as if it had been raining or snowing for a while, or dries it. */
function soakGlass() {
  const { rain, snow } = atmosphere.falling;
  cab.clearGlass();
  if (rain || snow) for (let i = 0; i < 90; i++) cab.updateGlass(1 / 30, sim.velocity, Math.max(rain, snow), snow > rain);
}

function showControls(on: boolean) {
  $("photo").classList.toggle("away", !on);
  $("photo").inert = !on;
  sayPhoto(on ? "" : "Press H to show the controls.");
}

let photoTimer = 0;
function sayPhoto(text: string, warn = false) {
  clearTimeout(photoTimer);
  $("photo-status").textContent = text;
  $("photo-status").classList.toggle("warn", warn);
  if (text) photoTimer = window.setTimeout(() => ($("photo-status").textContent = ""), 3500);
}

let saving = false;
async function savePhoto() {
  if (saving || !photo) return;
  saving = true;
  try {
    // The last change may not have been drawn yet
    photo.busyUntil = performance.now() + 600;
    await pictures(1);
    const file = await atmosphere.takePicture(PICTURE);
    if (!file) throw new Error("No picture");
    const { stations } = sim.route.data;
    const nearest = stations.reduce((a, b) => (Math.abs(b.stop - sim.position) < Math.abs(a.stop - sim.position) ? b : a));
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = fileName(nearest.name, new Date());
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    const flash = $("flash");
    flash.classList.remove("on");
    void flash.offsetWidth;
    flash.classList.add("on");
    sayPhoto("Picture saved to your downloads.");
  } catch {
    sayPhoto("The picture couldn't be saved. Try again, or lower the graphics on the pause screen.", true);
  }
  saving = false;
}

function closePhoto() {
  if (!photo) return;
  const { from, soaked, restore } = photo;
  photo = undefined;
  held.clear();
  sayPhoto("");
  $("photo").hidden = true;
  $("photo").innerHTML = "";
  $("hud").hidden = false;
  world.setSeason(sim.service.season);
  restore();
  if (soaked) soakGlass();
  resize();
  if (from === "paused") {
    mode = "paused";
    showPause();
  } else resume();
}

/** Handles a key in photo mode. Returns whether it did anything. */
function photoKey(event: KeyboardEvent): boolean {
  const { code } = event;
  const control = event.target instanceof HTMLButtonElement || event.target instanceof HTMLInputElement;
  if (code === "Escape" || code === "KeyF" || code === "KeyP") {
    if (!event.repeat) closePhoto();
  } else if (code === "KeyH") {
    if (!event.repeat) showControls($("photo").inert);
  } else if (code === "Enter" && !(event.target instanceof HTMLButtonElement)) {
    if (!event.repeat) void savePhoto();
  } else if (/^(Key[WASDQE]|Shift(Left|Right))$/.test(code) || (code.startsWith("Arrow") && !(control && !(event.target instanceof HTMLButtonElement)))) {
    held.add(code);
  } else return false;
  return true;
}
addEventListener("keyup", (event) => held.delete(event.code));
addEventListener("blur", () => held.clear());

const pressed = (more: string, less: string) => Number(held.has(more)) - Number(held.has(less));

/** Whether the photo needs drawing at full speed. A still one only needs an occasional refresh. */
const photoBusy = () => photo !== undefined && (held.size > 0 || flying.moving || performance.now() < photo.busyUntil);

function updatePhoto(dt: number) {
  const { shot, ground, limits } = photo!;
  stage(shot, 0);
  rig.frame.visible = false;
  flying.turn(pressed("ArrowLeft", "ArrowRight") * dt * 1.1, pressed("ArrowUp", "ArrowDown") * dt * 1.1);
  if (!INDOORS.includes(shot)) {
    flying.move(pressed("KeyD", "KeyA"), pressed("KeyE", "KeyQ"), pressed("KeyW", "KeyS"), held.has("ShiftLeft") || held.has("ShiftRight"), dt, !reducedMotion.matches);
    if (flying.moving) {
      keepNear(flying.position, sim.route, sim.position, sim.train.length, limits);
      ground.lift(flying.position);
    }
  }
  flying.apply(camera);
}

// Controls
const actions = {
  power: () => changeNotch(sim.notch + 1),
  brake: () => changeNotch(Math.max(sim.notch - 1, MIN_NOTCH + 1)),
  neutral: () => changeNotch(0),
  emergency: () => changeNotch(MIN_NOTCH),
  doors: () => sim.toggleDoors(),
  camera: () => stepView(1),
  lookLeft: () => rig.turn(0.35, 0),
  lookRight: () => rig.turn(-0.35, 0),
  recentre: () => rig.recentre(),
  music: () => {
    musicOn = !musicOn;
    save("music", musicOn ? "on" : "off");
    audio.setMusic(musicOn);
    showMusic();
  },
  horn: () => audio.horn(),
  change: changeTrains,
  photo: openPhoto,
  pause,
  mute: () => {
    audio.setMuted(!audio.muted);
    announcer.setMuted(audio.muted);
    $("mute").setAttribute("aria-pressed", String(audio.muted));
    $("mute").querySelector(".word")!.textContent = audio.muted ? "Unmute" : "Mute";
  },
};

function setView(next: View) {
  if (relaxing) director.cut(next);
  else {
    view = next;
    say(`Camera: ${VIEW_NAMES[next]}`, false, 1.8);
  }
  rig.reset();
  rig.recentre(true);
}

function stepView(by: number) {
  setView(VIEWS[(VIEWS.indexOf(relaxing ? director.view : view) + by + VIEWS.length) % VIEWS.length]);
}

function showMusic() {
  $("music").setAttribute("aria-pressed", String(musicOn));
  $("music").querySelector(".word")!.textContent = musicOn ? "Music on" : "Music off";
}
showMusic();

/** The driving controls do nothing while the train drives itself. */
const DRIVING: (keyof typeof actions)[] = ["power", "brake", "neutral", "emergency", "doors"];
const allowed = (action: keyof typeof actions) => (changing && DRIVING.includes(action) ? false : action === "music" ? relaxing !== undefined : !(selfDriving() && DRIVING.includes(action)));

function changeNotch(notch: number) {
  const before = sim.notch;
  sim.setNotch(notch);
  if (sim.notch !== before) audio.click();
}

const keys: Record<string, keyof typeof actions> = {
  ArrowUp: "power", KeyW: "power", ArrowDown: "brake", KeyS: "brake", KeyN: "neutral",
  KeyX: "emergency", KeyD: "doors", KeyC: "camera", KeyH: "horn", KeyM: "mute", KeyB: "music",
  KeyP: "pause", Escape: "pause", KeyQ: "lookLeft", KeyE: "lookRight", KeyR: "recentre", KeyT: "change", KeyF: "photo",
};

addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (mode === "photo") {
    if (photoKey(event)) event.preventDefault();
    return;
  }
  // Number keys jump straight to a view, and Shift+C goes back one
  const direct = VIEWS[Number(/^Digit([1-9])$/.exec(event.code)?.[1]) - 1];
  if (mode === "playing" && !event.repeat && (direct || (event.code === "KeyC" && event.shiftKey))) {
    if (direct) setView(direct);
    else stepView(-1);
    return;
  }
  const action = keys[event.code];
  if (!action) return;
  if (mode === "paused" && !event.repeat && (action === "pause" || action === "photo")) {
    if (action === "pause") resume();
    else openPhoto();
    return;
  }
  if (mode !== "playing" || !allowed(action)) return;
  event.preventDefault();
  if (event.repeat && !["power", "brake", "lookLeft", "lookRight"].includes(action)) return;
  actions[action]();
});

for (const id of ["power", "brake", "doors", "emergency", "camera", "mute", "music", "pause", "change"] as const) {
  bind(id, () => mode === "playing" && actions[id]());
}

// Drag to look around, scroll to lean in
const viewport = $("view");
let dragged = { x: 0, y: 0 };
viewport.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  viewport.setPointerCapture(event.pointerId);
  dragged = { x: event.clientX, y: event.clientY };
  viewport.classList.add("dragging");
});
viewport.addEventListener("pointermove", (event) => {
  if (!viewport.hasPointerCapture(event.pointerId)) return;
  const [yaw, pitch] = [(event.clientX - dragged.x) * 0.0034, (event.clientY - dragged.y) * 0.0034];
  if (photo) {
    flying.turn(yaw, pitch);
    showLens();
  } else rig.turn(yaw, pitch);
  dragged = { x: event.clientX, y: event.clientY };
});
viewport.addEventListener("lostpointercapture", () => viewport.classList.remove("dragging"));
viewport.addEventListener("dblclick", () => !photo && rig.recentre());
viewport.addEventListener("wheel", (event) => {
  event.preventDefault();
  const closer = Math.exp(-event.deltaY * 0.0012);
  if (photo) {
    flying.zoom *= closer;
    showLens();
  } else rig.zoom(closer);
}, { passive: false });
document.addEventListener("visibilitychange", () => document.hidden && pause());

// Rendering
function updateCamera(dt: number) {
  const shown = mode === "menu" ? menuView : relaxing ? director.view : view;
  stage(shown, dt);
  rig.update(shown, sim, reducedMotion.matches ? 0 : Math.min(sim.velocity / 14, 1) * 0.008, dt, train.ride);
}

/** Gets the train ready to be seen from one of the views. */
function stage(shown: Shot, dt: number) {
  const { route, position: front } = sim;
  const inside = shown === "cab" || shown === "cockpit";
  train.setLeadingCarVisible(!inside);
  cab.root.visible = inside;
  if (inside) {
    cab.manned = shown === "cockpit";
    cab.update(sim, dt, atmosphere.conditions.night, selfDriving());
    const s = front - 1 - (sim.train.seat?.back ?? 0);
    const p = route.trackAt(s);
    cab.root.position.set(p.x, route.heightAt(s), p.z);
    cab.root.rotation.set(Math.atan(route.gradeAt(s)), -p.heading, 0, "YXZ");
  }
  if (inside) atmosphere.shelter(cab.root, 3.1);
  else if (shown === "seat") {
    atmosphere.shelter(train.ride.car, 20);
    const { stations, id } = route.data;
    const stop = sim.doorsOpen ? sim.current : sim.target ?? sim.current;
    const { kanji, name } = stations[stop];
    showNextStop({ when: sim.doorsOpen ? "here" : sim.distanceToStop < 350 ? "soon" : "next", kanji, name, last: stop === sim.stops[sim.stops.length - 1], color: LINE_COLORS[id] });
  }
  else atmosphere.shelter();
}

/** Watches frame times and lowers the graphics if the device can't keep up. */
const slowFrames = {
  settling: 0,
  count: 0,
  total: 0,
  reset() {
    this.settling = 1.5;
    this.count = this.total = 0;
  },
  add(seconds: number) {
    // Very long gaps mean the page was in the background, not that it was slow
    // The lowest setting keeps adjusting itself, even when it was picked by hand
    if (!(autoQuality || quality === "low") || seconds > 3) return;
    if (this.settling > 0) {
      this.settling -= seconds;
      return;
    }
    this.count++;
    this.total += seconds;
    if (this.total < 3 || this.count < 4) return;
    const average = this.total / this.count;
    this.reset();
    if (average < 1 / (quality === "low" ? 28 : 38) || atmosphere.soften() || atmosphere.shorten() || quality === "low") return;
    quality = QUALITIES[QUALITIES.indexOf(quality) - 1];
    atmosphere.setQuality(quality);
    say(`Graphics set to ${quality} to keep the game smooth.`);
  },
};

let previousTime = 0;
let accumulator = 0;
let drawn = 0;
let preparing = false;
/** Seconds the scene has been moving for, so that it stays exactly as it was while the game stands still. */
let sceneTime = 0;

/** Resolves once this many more pictures of the scene have been drawn. */
async function pictures(count: number) {
  const enough = drawn + count;
  while (drawn < enough) await new Promise(requestAnimationFrame);
}

/** Milliseconds between pictures while the game is paused or hidden behind the menu. */
const RESTING = 100;

function frame(time: number) {
  // On a phone the menu covers nearly all of the scene
  if ((mode === "paused" || (mode === "photo" && !photoBusy()) || (mode === "menu" && detail.phone)) && time - previousTime < RESTING) return;
  const elapsed = (time - previousTime) / 1000;
  const dt = Math.min(elapsed, 0.1);
  previousTime = time;

  // This can start a new journey, so it runs before anything reads the current one
  if (mode === "playing") {
    updateRelax(dt);
    updateChange(dt);
  }
  const { route } = sim;
  if (mode === "playing") {
    slowFrames.add(elapsed);
    accumulator += dt;
    while (accumulator >= STEP && mode === "playing") {
      if (selfDriving()) pilot.step(sim, STEP);
      sim.step(STEP);
      accumulator -= STEP;
    }
    if (sim.opposing) oncomingPosition = sim.opposing.position;
    else oncomingPosition -= 14 * dt;
    if (!sim.opposing && oncomingPosition < route.start - 100) oncomingPosition = route.end;
    if (sim.doorsOpen) world.setBoarding(sim.current, sim.boardingTime / sim.boardingDuration, sim.position);
    updateHud();
    updateGoals();
    updateAnnouncements(dt);
    const tunnel = route.inTunnel(sim.position);
    audio.update(sim.position, Math.abs(sim.velocity), sim.notch, {
      crossing: route.data.crossings.some((c) => Math.abs(c - sim.position) < 90),
      rain: atmosphere.falling.rain, tunnel, bridge: route.onBridge(sim.position, -10), sea: sim.position > (route.data.coast ?? Infinity) || sim.position < (route.data.inland ?? 0),
    });
    audio.evening(occasion(), atmosphere.conditions.night > 0.5 && !tunnel && Math.abs(sim.velocity) < 7);
    const { rain, snow } = atmosphere.falling;
    wiping = rain || snow ? 12 : wiping - dt;
    if (wiping > 0 && cab.root.visible) cab.updateGlass(dt, sim.velocity, tunnel ? 0 : Math.max(rain, snow), snow > rain);
  }
  const moving = mode === "paused" || mode === "photo" ? 0 : dt;
  sceneTime = (sceneTime + moving) % 1000;
  const bangs = world.update(mode === "playing" || mode === "menu" ? dt : 0, sceneTime, sim.position, atmosphere.reach);
  if (bangs && mode === "playing") audio.firework();

  train.update(route, sim.position);
  train.breathe(moving, sim.velocity, Math.max(sim.notch, 0) / 4, atmosphere.conditions.night, route.inTunnel(sim.position, 12));
  const side = route.doorSideAt(route.data.stations[sim.doorsOpen ? sim.current : sim.target ?? sim.current].stop);
  train.setDoors(sim.doorsOpen, moving, side);
  train.carry(moving, {
    side,
    soon: sim.target !== undefined && sim.distanceToStop < 260, last: sim.target === undefined,
    // Curves push everyone outwards, and braking throws them forwards
    aside: -route.curvature(sim.position - sim.train.length / 2) * sim.velocity ** 2, back: sim.velocity ? sim.acceleration : 0, speed: sim.velocity,
  });
  world.setGates(sim.doorsOpen ? sim.current : undefined, moving);
  leader.root.visible = false;
  if (sim.leader) {
    leader.root.visible = !sim.leader.gone && sim.leader.position - sim.position < atmosphere.reach;
    leader.update(route, sim.leader.position);
    leader.setDoors(sim.leader.doorsOpen, moving, route.doorSideAt(sim.leader.position));
  }
  oncoming.root.visible = !sim.opposing?.gone;
  oncoming.update(route, oncomingPosition, (s) => route.secondTrackAt(s), -1);
  oncoming.breathe(moving, 12, 0.5, atmosphere.conditions.night, route.inTunnel(oncomingPosition, 12));
  oncoming.setDoors(sim.opposing?.waiting === true, moving, route.doorSideAt(oncomingPosition));
  world.setSignals((signal) => sim.aspect(signal));
  world.setCrossingLights(sim.clock, sim.position);
  // Nobody notices a slight delay while the train stands still
  if (mode !== "playing" || sim.doorsOpen) stock.send();
  if (photo) updatePhoto(dt);
  else updateCamera(moving);
  updateConditions(moving);
  atmosphere.relightMore(mode !== "playing");
  atmosphere.update(sceneTime, dt, route, sim.position, sim.velocity);
  // Drawing now would wait for surfaces that are still being made ready, behind the loading screen
  if (!preparing) atmosphere.render();
  drawn++;
}

document.body.insertAdjacentHTML("beforeend", INK);
renderer.setAnimationLoop(frame);
showMenu();
await pictures(2);
hideLoading();

if (import.meta.env.DEV) {
  Object.assign(window, { game: { flying, get day() { return day; }, get duty() { return duty; }, get photo() { return photo; }, get sim() { return sim; }, get train() { return train; }, director, rig, metroMap, set view(v: View) { view = v; }, get world() { return world; }, renderer, atmosphere, camera, scene: atmosphere.scene } });
}
