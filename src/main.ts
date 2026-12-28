import * as THREE from "three";
import "./style.css";
import { Announcer, createAnnouncements, type Announcement } from "./announcer.ts";
import { Atmosphere, QUALITIES, type Quality } from "./atmosphere.ts";
import { TrainAudio } from "./audio.ts";
import { CameraRig, VIEWS, type View } from "./camera.ts";
import { FLEET, type TrainId } from "./fleet.ts";
import {
  DEFAULT_SERVICE, TIMES, WEATHERS, createPlan, dailyChallenge, dayKey, servedStations, type Incident, type Service, type Time, type Weather,
} from "./service.ts";
import { MAX_NOTCH, MIN_NOTCH, Sim, notchLabel, tripTime, type SimEvent } from "./sim.ts";
import { ROUTES } from "./track.ts";
import { Cab, Train } from "./train.ts";
import { createWorld, setConditions } from "./world.ts";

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
    if (TIMES.includes(service.time) && WEATHERS.includes(service.weather) && service.route in ROUTES && service.train in FLEET) return service;
  } catch {
    // Fall through to the default
  }
  return { ...DEFAULT_SERVICE };
}

type Mode = "menu" | "playing" | "paused" | "finished";
let mode: Mode = "menu";
let view: View = "cab";
/** The service set up in the menu. The one being driven is `sim.service`. */
const service = loadService();
/** Date of the daily challenge being driven, if it is one. */
let challenge: string | undefined;
let sim = new Sim(onEvent, service);
let announce = createAnnouncements(sim);
let messageUntil = 0;

const savedQuality = QUALITIES.find((q) => q === load("graphics"));
let quality: Quality = savedQuality ?? "high";
/** Until the player picks a setting, graphics drop by themselves if frames are slow. */
let autoQuality = savedQuality === undefined;

const panel = $("panel");
let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas: $<HTMLCanvasElement>("view"), antialias: true, powerPreference: "high-performance",
  });
} catch (error) {
  panel.innerHTML = `<section class="card"><h1>3D graphics are unavailable</h1>
    <p>This game needs WebGL. Turn on hardware acceleration in your browser settings, or try another browser.</p></section>`;
  throw error;
}

const camera = new THREE.PerspectiveCamera(60, 1, 0.2, 1300);
const atmosphere = new Atmosphere(renderer, camera);
const world = createWorld(service.route);
world.activate();
const cab = new Cab();
const rig = new CameraRig(camera);
atmosphere.scene.add(world.root, cab.root, rig.frame);

/** Trains are built the first time they are needed, then swapped in and out. */
const depot = new Map<string, Train>();
function swapTrain(role: string, id: TrainId, previous?: Train): Train {
  const key = `${role}-${id}`;
  if (!depot.has(key)) depot.set(key, new Train(id));
  const next = depot.get(key)!;
  if (previous && previous !== next) atmosphere.scene.remove(previous.root);
  atmosphere.scene.add(next.root);
  return next;
}
let train = swapTrain("player", service.train);
let leader = swapTrain("leader", "local");
let oncoming = swapTrain("oncoming", "local");

/** Brings out the trains for the service about to run. */
function assignTrains() {
  const { train: id } = sim.service;
  const { seed } = sim.plan;
  train = swapTrain("player", id, train);
  leader = swapTrain("leader", id === "local" ? "local" : "express", leader);
  oncoming = swapTrain("oncoming", (["local", "express", "local", "vintage", "sleeper"] as const)[seed % 5], oncoming);
  cab.setTrain(id, sim.train.kanji);
  audio.setTrain(id);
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
  camera.fov = innerWidth < innerHeight ? 75 : 60;
  camera.updateProjectionMatrix();
  atmosphere.resize();
}

function applyConditions() {
  atmosphere.setService(sim.service.time, sim.service.weather);
  cab.clearGlass();
}

let shownNight = NaN;

/** Moves the sky along with the journey and lights the city to match. */
function updateConditions() {
  const { stations } = sim.route.data;
  const [first, last] = [stations[sim.stops[0]].stop, stations[sim.stops[sim.stops.length - 1]].stop];
  atmosphere.setProgress((sim.position - first) / (last - first));
  const { conditions } = atmosphere;
  const state = conditions.night + conditions.wet * 10 + conditions.snow * 100;
  if (Math.abs(state - shownNight) < 0.004) return;
  shownNight = state;
  setConditions(world.site, conditions);
}

atmosphere.setQuality(quality);
applyConditions();
addEventListener("resize", resize);
resize();

// HUD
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
  if (sim.doorsOpen && sim.target === undefined) return ["Last stop. Well driven.", false];
  if (sim.doorsOpen) return [sim.boarded ? "Everyone is aboard. Close the doors." : "Passengers boarding…", false];
  if (sim.canOpenDoors) return ["Open the doors.", false];
  if (sim.slipping) return [`Wheels slipping. Ease back to ${sim.notch > 0 ? "P3" : `B${sim.strongestBrake}`}.`, true];
  if (sim.kmh > sim.limit + 3) return ["Too fast. Ease off.", true];
  if (sim.velocity === 0 && redAhead && signal.distance < 60) return ["Wait here for the signal to clear.", false];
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
  setText("score", String(sim.score));
  setText("speed", String(Math.round(sim.kmh)));

  const signal = sim.nextSignal;
  setText("signal", signal ? `${aspectNames[signal.aspect]}, ${Math.ceil(signal.distance / 10) * 10} m` : "–");
  $("signal-dot").className = signal?.aspect ?? "";

  setText("limit", String(limit));
  const next = sim.nextLimit;
  setText("limit-next", next && next.kmh !== limit && next.distance < 300 ? `, then ${next.kmh} in ${Math.ceil(next.distance / 10) * 10} m` : "");
  document.querySelector(".speed")!.classList.toggle("over", sim.kmh > limit + 3);

  const hint = sim.expert ? 0 : sim.suggestedBrake();
  for (const [n, li] of rungs) {
    li.className = n === sim.notch ? `on ${n > 0 ? "power" : n < 0 ? "braking" : ""}` : "";
    if (hint > 0 && n === -hint) li.classList.add("hint");
  }
  $("doors").classList.toggle("ready", sim.canOpenDoors || (sim.doorsOpen && sim.boarded));

  if (performance.now() > messageUntil) {
    const [text, warn] = currentAdvice(hint);
    setText("message", text);
    $("message").classList.toggle("warn", warn);
  }
}

function onEvent(event: SimEvent) {
  switch (event.type) {
    case "doors-open": {
      const { error, total } = event.result;
      const metres = Math.abs(error).toFixed(1);
      const stop = Math.abs(error) < 0.3 ? "Perfect stop!" : `${metres} m ${error > 0 ? "past" : "short of"} the marker.`;
      say(`${stop} ${total} points out of 100.`, false, 5);
      audio.chime(Math.abs(error) < 0.3 ? [784, 988, 1175] : [784, 659]);
      announceStation(announce.arrived(event.station));
      world.alight(event.station, sim.train.doors);
      break;
    }
    case "boarded":
      audio.chime([523, 659, 784, 1047]);
      break;
    case "doors-closed":
      say("Doors closed. Add power to set off.");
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
    case "red-passed":
      say("You passed a red signal. The automatic brake is stopping the train.", true, 6);
      audio.chime([880, 880, 880]);
      break;
    case "finished":
      mode = "finished";
      audio.suspend();
      showResults();
  }
}

const incidentText = (incident: Incident) => ({
  held: "The train ahead is being held, so expect red signals.",
  slow: "Track work ahead. Slow to 35.",
  crowd: "The platform is busy, so boarding will take longer.",
})[incident.kind];

// Panels
const ja = (text: string) => `<span class="ja" lang="ja">${text}</span>`;

function showPanel(html: string) {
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

const bestKey = (service: Service, day?: string) => day ? `daily-${day}` : `best-${service.route}-${service.train}-${service.weather}-${service.expert ? "expert" : "relaxed"}-${service.short ? "short" : "full"}`;

function choice(name: string, legend: string, options: [value: string, label: string, detail?: string][], selected: string) {
  return `<fieldset class="of-${options.length}"><legend>${legend}</legend>${options.map(([value, label, detail]) =>
    `<label><input type="radio" name="${name}" value="${value}"${value === selected ? " checked" : ""} />
      <span><b>${label}</b>${detail ? `<small>${detail}</small>` : ""}</span></label>`).join("")}</fieldset>`;
}

/** Applies one menu choice to the service being set up. */
function choose(name: string, value: string) {
  if (name === "trip") service.short = value === "short";
  if (name === "train") {
    service.train = value as TrainId;
    sim = new Sim(onEvent, service);
    assignTrains();
  }
  if (name === "style") service.expert = value === "expert";
  if (name === "time") service.time = value as Time;
  if (name === "weather") service.weather = value as Weather;
  if (name === "time" || name === "weather") {
    sim = new Sim(onEvent, service);
    applyConditions();
  }
  save("service", JSON.stringify(service));
}

const weatherNames: Record<Weather, string> = { clear: "clear", rain: "rain", snow: "snow", fog: "fog" };

const weatherNotes: Record<Weather, string> = {
  clear: "Dry rails.",
  rain: "Slippery rails: avoid P4, B4 and B5.",
  snow: "Slippery rails and a short view: avoid P4, B4 and B5.",
  fog: "You won't see far, so trust the signal and distance readings.",
};

function showMenu() {
  mode = "menu";
  $("hud").hidden = true;
  const { stations } = ROUTES[service.route].data;
  const endOf = (short: boolean) => {
    const stops = servedStations({ ...service, short });
    const minutes = Math.round(tripTime({ ...service, short }) / 60);
    const count = stops.length - 1;
    return { count, text: `${count} stops to ${stations[stops[count]].name}, about ${minutes} minutes` };
  };
  const [short, full] = [endOf(true), endOf(false)];
  showPanel(`<h1>kakueki ${ja("各駅")}</h1>
    <p>Drive across Tokyo, over the rivers and through the hills.
      ${ja("川を渡り、トンネルを抜けて。東京の電車を運転しよう。")}</p>
    ${dailyCard()}
    <div class="setup">
    ${choice("train", `Train ${ja("車両")}`, Object.values(FLEET).map((t) => [t.id, `${t.name} ${ja(t.kanji)}`, t.detail]), service.train)}
    ${choice("trip", `Journey ${ja("区間")}`, short.count === full.count
      ? [["full", `Full line ${ja("全区間")}`, full.text]]
      : [["short", `Short ${ja("短区間")}`, short.text], ["full", `Full line ${ja("全区間")}`, full.text]],
    service.short && short.count !== full.count ? "short" : "full")}
    ${choice("style", `Driving style ${ja("運転モード")}`, [
      ["relaxed", `Relaxed ${ja("のんびり")}`, "Shows how hard to brake"],
      ["expert", `Expert ${ja("本格")}`, "No hints, tighter stops and times"],
    ], service.expert ? "expert" : "relaxed")}
    ${choice("time", `Time ${ja("時間")}`, [
      ["sunrise", `Sunrise ${ja("朝焼け")}`], ["day", `Day ${ja("昼")}`], ["sunset", `Sunset ${ja("夕暮れ")}`], ["night", `Night ${ja("夜")}`],
    ], service.time)}
    ${choice("weather", `Weather ${ja("天気")}`, [
      ["clear", `Clear ${ja("晴れ")}`], ["rain", `Rain ${ja("雨")}`], ["snow", `Snow ${ja("雪")}`], ["fog", `Fog ${ja("霧")}`],
    ], service.weather)}
    </div>
    <p id="note"></p>
    <details><summary>How to drive ${ja("運転方法")}</summary><ol>
      <li>Close the doors with <b>D</b> once everyone is aboard.</li>
      <li>Press <b>↑</b> for power and <b>↓</b> to ease off, then brake.</li>
      <li>Slow to 45 at a yellow signal and stop before a red one.</li>
      <li>Stop just before the yellow <b>3</b> marker, with the distance near 0, and open the doors.</li>
    </ol></details>
    <div class="actions"><button class="primary" id="start" type="button">Start driving ${ja("出発進行")}</button>
    <button id="quality" type="button">${qualityLabel()}</button></div>`);
  const showBest = () => {
    const best = load(bestKey(service));
    const most = endOf(service.short).count * 100;
    const record = best ? `Your best for this service is ${Number(best)} out of ${most}.` : "You haven't driven this service yet.";
    setText("note", `${weatherNotes[service.weather]} ${record}`);
  };
  showBest();
  panel.querySelectorAll<HTMLInputElement>("input").forEach((input) => input.addEventListener("change", () => {
    choose(input.name, input.value);
    if (input.name === "train") {
      // Each train serves different stations, so the journeys on offer change too
      showMenu();
      panel.querySelector<HTMLInputElement>('[name="train"]:checked')?.focus({ preventScroll: true });
    } else showBest();
  }));
  bind("start", () => {
    challenge = undefined;
    startGame();
  });
  bind("daily", () => {
    challenge = dayKey(new Date());
    startGame();
  });
  bindQuality();
}

function describe({ route, train, time, weather, short }: Service) {
  const stops = servedStations({ route, train, short });
  const { stations } = ROUTES[route].data;
  return `${FLEET[train].name} to ${stations[stops[stops.length - 1]].name}, ${time}, ${weatherNames[weather]}, expert rules`;
}

function dailyCard() {
  const day = dayKey(new Date());
  const best = load(bestKey(service, day));
  return `<div class="daily"><div><b>Today's challenge ${ja("本日の運転")}</b>
    <small>${describe(dailyChallenge(day).service)}. ${best ? `Your best today is ${Number(best)}.` : "Same trip for everyone, new every day."}</small></div>
    <button id="daily" type="button">Drive</button></div>`;
}

function showPause() {
  showPanel(`<h1>Paused ${ja("一時停止")}</h1>
    <div class="actions"><button class="primary" id="resume" type="button">Resume</button>
    <button id="restart" type="button">Restart</button>
    <button id="menu" type="button">Change service</button>
    <button id="quality" type="button">${qualityLabel()}</button></div>`);
  bind("resume", resume);
  bind("restart", startGame);
  bind("menu", leaveGame);
  bindQuality();
}

/** The headline for a score, given as a share of the points available. */
function verdict(share: number, passedRed: boolean): [string, string] {
  if (passedRed) return share >= 0.4 ? ["Mind the signals", "信号に注意"] : ["Room for practice", "もう少し練習"];
  if (share >= 0.9) return ["Superb driving", "見事な運転"];
  if (share >= 0.7) return ["A smooth service", "快適な運行"];
  return share >= 0.4 ? ["Everyone got home", "無事に到着"] : ["Room for practice", "もう少し練習"];
}

function showResults() {
  const { score, maxScore } = sim;
  const key = bestKey(sim.service, challenge);
  const previous = Number(load(key) ?? 0);
  if (score > previous) save(key, String(score));
  const [title, titleJa] = verdict(score / maxScore, sim.results.some((r) => r.passedRed));
  const rows = sim.results.map((r) => r.missed
    ? `<tr><td>${r.station}</td><td colspan="3">Passed without stopping</td><td>0</td></tr>`
    : `<tr><td>${r.station}</td><td>${r.accuracy}/50</td><td>${r.punctuality}/30</td><td>${r.smoothness}/20</td><td>${r.total}</td></tr>`).join("");
  const notes = sim.results.filter((r) => !r.missed)
    .flatMap((r) => r.notes.map((note) => `<li>${r.station}: ${note}</li>`)).join("");
  showPanel(`<h1>${title} ${ja(titleJa)}</h1>
    <p>You scored ${score} out of ${maxScore}.${score > previous ? ` That's your best ${challenge ? "today" : "on this service"}.` : ` Your best is ${previous}.`}
      ${sim.plan.incidents.length ? "<br />" + sim.plan.incidents.map(incidentRecap).join(" ") : ""}</p>
    <table><thead><tr><th>Station</th><th>Stop</th><th>On time</th><th>Smooth</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
    ${notes ? `<h2>Where you lost points ${ja("減点の内訳")}</h2><ul>${notes}</ul>` : ""}
    <div class="actions"><button class="primary" id="again" type="button">Drive again</button>
    <button id="share" type="button">Share result</button>
    <button id="menu" type="button">Change service</button></div>`);
  bind("share", () => void share());
  bind("again", startGame);
  bind("menu", leaveGame);
}

const incidentRecap = (incident: Incident) => ({
  held: "The train ahead was held up.",
  slow: "There was track work on the line.",
  crowd: "One platform was extra busy.",
})[incident.kind];

/** A short summary that can be pasted anywhere, with one square for each stop. */
function resultText() {
  const { route, service: driven, score, maxScore, results } = sim;
  const squares = results.map((r) => (r.total >= 90 ? "🟩" : r.total >= 70 ? "🟨" : r.total > 0 ? "🟧" : "🟥")).join("");
  return [
    `kakueki 各駅${challenge ? ` daily ${challenge}` : ""}`,
    `${route.data.name} ${route.data.kanji}, ${driven.time}, ${weatherNames[driven.weather]}`,
    `${squares} ${score}/${maxScore}`,
    "https://kim-fung.github.io/kakueki/",
  ].join("\n");
}

async function share() {
  const text = resultText();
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

function resetGame() {
  const daily = challenge ? dailyChallenge(challenge) : undefined;
  const chosen = daily?.service ?? { ...service };
  // Other trains and surprises differ every run, except in the daily challenge
  const seed = daily?.seed ?? Math.floor(Math.random() * 2 ** 31);
  sim = new Sim(onEvent, chosen, createPlan(chosen, seed));
  world.setWorks(sim.slowZone);
  assignTrains();
  applyConditions();
  announce = createAnnouncements(sim);
  sim.route.data.stations.forEach((_, i) => world.setBoarding(i, 0, sim.train.doors));
  rig.reset();
  messageUntil = 0;
  oncomingPosition = 900;
  nextAnnounced = approachAnnounced = 0;
  $("caption").hidden = true;
  announcer.stop();
}

function startGame() {
  resetGame();
  $("hud").hidden = false;
  resume();
  announceStation(announce.boarding(sim.current));
}

function leaveGame() {
  challenge = undefined;
  resetGame();
  showMenu();
}

function resume() {
  mode = "playing";
  panel.hidden = true;
  $("hud").inert = false;
  slowFrames.reset();
  audio.start();
  announcer.resume();
}

function pause() {
  if (mode !== "playing") return;
  mode = "paused";
  audio.suspend();
  announcer.pause();
  showPause();
}

// Controls
const actions = {
  power: () => changeNotch(sim.notch + 1),
  brake: () => changeNotch(Math.max(sim.notch - 1, MIN_NOTCH + 1)),
  neutral: () => changeNotch(0),
  emergency: () => changeNotch(MIN_NOTCH),
  doors: () => sim.toggleDoors(),
  camera: () => {
    view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
    rig.reset();
  },
  horn: () => audio.horn(),
  pause,
  mute: () => {
    audio.setMuted(!audio.muted);
    announcer.setMuted(audio.muted);
    $("mute").setAttribute("aria-pressed", String(audio.muted));
    $("mute").firstChild!.textContent = audio.muted ? "Unmute " : "Mute ";
  },
};

function changeNotch(notch: number) {
  const before = sim.notch;
  sim.setNotch(notch);
  if (sim.notch !== before) audio.click();
}

const keys: Record<string, keyof typeof actions> = {
  ArrowUp: "power", KeyW: "power", ArrowDown: "brake", KeyS: "brake", KeyN: "neutral",
  KeyX: "emergency", KeyD: "doors", KeyC: "camera", KeyH: "horn", KeyM: "mute",
  KeyP: "pause", Escape: "pause",
};

addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const action = keys[event.code];
  if (!action) return;
  if (mode === "paused" && action === "pause" && !event.repeat) {
    resume();
    return;
  }
  if (mode !== "playing") return;
  event.preventDefault();
  if (event.repeat && action !== "power" && action !== "brake") return;
  actions[action]();
});

for (const id of ["power", "brake", "doors", "emergency", "camera", "mute", "pause"] as const) {
  bind(id, () => mode === "playing" && actions[id]());
}
document.addEventListener("visibilitychange", () => document.hidden && pause());

// Rendering
function updateCamera() {
  const { route, position: front } = sim;
  const shown = mode === "menu" ? "chase" : view;
  const inCab = shown === "cab";
  train.setLeadingCarVisible(!inCab);
  cab.root.visible = inCab;
  if (inCab) {
    const p = route.trackAt(front - 1);
    cab.root.position.set(p.x, 0, p.z);
    cab.root.rotation.y = -p.heading;
  }
  rig.update(shown, sim, reducedMotion.matches ? 0 : Math.min(sim.velocity / 14, 1) * 0.008);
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
    if (!autoQuality || quality === "low" || seconds > 3) return;
    if (this.settling > 0) {
      this.settling -= seconds;
      return;
    }
    this.count++;
    this.total += seconds;
    if (this.total < 3 || this.count < 4) return;
    const average = this.total / this.count;
    this.reset();
    if (average < 1 / 38) return;
    quality = QUALITIES[QUALITIES.indexOf(quality) - 1];
    atmosphere.setQuality(quality);
    say(`Graphics set to ${quality} to keep the game smooth.`);
  },
};

let previousTime = 0;
let accumulator = 0;

function frame(time: number) {
  const elapsed = (time - previousTime) / 1000;
  const dt = Math.min(elapsed, 0.1);
  previousTime = time;
  const { route } = sim;
  const { weather } = sim.service;

  if (mode === "playing") {
    slowFrames.add(elapsed);
    accumulator += dt;
    while (accumulator >= STEP && mode === "playing") {
      sim.step(STEP);
      accumulator -= STEP;
    }
    oncomingPosition -= 14 * dt;
    if (oncomingPosition < -100) oncomingPosition = route.data.length;
    if (sim.doorsOpen) world.setBoarding(sim.current, sim.boardingTime / sim.boardingDuration, sim.train.doors);
    updateHud();
    updateAnnouncements(dt);
    const tunnel = route.inTunnel(sim.position);
    audio.update(sim.position, sim.velocity, sim.notch, {
      crossing: route.data.crossings.some((c) => Math.abs(c - sim.position) < 90),
      rain: weather === "rain", tunnel, bridge: route.onBridge(sim.position, -10),
    });
    if (weather === "rain" || weather === "snow") cab.updateGlass(dt, sim.velocity, weather === "snow", !tunnel);
  }
  const clock = mode === "paused" ? sim.clock % 1000 : (time / 1000) % 1000;
  const bangs = world.update(mode === "playing" || mode === "menu" ? dt : 0, clock, sim.position, atmosphere.reach);
  if (bangs && mode === "playing") audio.firework();

  train.update(route, sim.position);
  train.setDoors(sim.doorsOpen);
  if (sim.leader) {
    leader.root.visible = !sim.leader.gone && sim.leader.position - sim.position < atmosphere.reach;
    leader.update(route, sim.leader.position);
    leader.setDoors(sim.leader.doorsOpen);
  }
  oncoming.update(route, oncomingPosition, route.data.otherTrack, -1);
  cab.setNotch(sim.notch, dt);
  world.setSignals((signal) => sim.aspect(signal));
  world.setCrossingLights(sim.clock, sim.position);
  updateCamera();
  updateConditions();
  atmosphere.update(clock, dt, route, sim.position, sim.velocity);
  atmosphere.render();
}

renderer.setAnimationLoop(frame);
showMenu();

if (import.meta.env.DEV) {
  Object.assign(window, { game: { get sim() { return sim; }, set view(v: View) { view = v; }, get world() { return world; }, renderer, scene: atmosphere.scene } });
}
