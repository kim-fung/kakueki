import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { Autopilot } from "../src/autopilot.ts";
import { FLEET, LONGEST_TRAIN, type TrainId } from "../src/fleet.ts";
import { SEASONS, SKIES, WEATHERS, createPlan, dailyChallenge, dayKey, seasonOn, seeded, servedStations, stopsOf, skiesIn, weatherIn, type Season, type Service } from "../src/service.ts";
import { BOARDING_TIME, MIN_NOTCH, Sim, type SimEvent } from "../src/sim.ts";
import { ISLAND_OFFSET, ISLAND_ROOM, PLATFORM_BACK, PLATFORM_FRONT, ROUTES, TURNED, otherEnd, routeOf, type RouteId } from "../src/track.ts";
import { VIEWS } from "../src/camera.ts";

import { EVENTS, dateText, eventOn, suits } from "../src/events.ts";
import { createAnnouncements } from "../src/announcer.ts";
import { sideOpenings } from "../src/carside.ts";
import { Collection, MISSION_REWARDS, REWARDS, STAMP_STATIONS, type Saved } from "../src/collection.ts";
import { Layout } from "../src/layout.ts";
import { signFor } from "../src/loading.ts";
import { mapPoint } from "../src/map.ts";
import { MISSIONS, MISSION_GROUPS, missionPlan, missionTrip, tripOf, type Mission } from "../src/missions.ts";
import { changesOn, connectionAt, type Leg } from "../src/network.ts";
import { MOST, Passengers, type Motion, type Place, type Room } from "../src/passengers.ts";
import { figureGeometry } from "../src/figures.ts";
import { Seasons } from "../src/seasons.ts";
import { lineCards, missionCards, seasonCards, timeCards, trainCards, weatherCards } from "../src/setup.ts";
import { hasScene, stampPicture } from "../src/stamps.ts";
import { FlyingCamera, Ground, LIMITS, TILT, ZOOM, clockText, fileName, inSeason, keepNear, missingIn, tiltText } from "../src/photo.ts";
import { hourDuring, sunAt, sunDuring } from "../src/sun.ts";
import { SHIFTS, dayTotals, dayWeather, departures, dutyPlan, isOver, readDay, recordDrive, startDay } from "../src/day.ts";
import { PACKED, USUAL, busyAt, isAbout, isLate, waiting } from "../src/hours.ts";

const DT = 1 / 60;
const routes = Object.keys(ROUTES) as RouteId[];
const trains = Object.keys(FLEET) as TrainId[];

function run(sim: Sim, seconds: number) {
  for (let t = 0; t < seconds; t += DT) sim.step(DT);
}

function depart(sim: Sim) {
  run(sim, BOARDING_TIME + 0.1);
  sim.toggleDoors();
  assert.equal(sim.doorsOpen, false);
}

/** Puts a train with its doors shut somewhere along the Yukimi Line. */
function onHill(position: number, train: TrainId = "local") {
  const events: string[] = [];
  const sim = new Sim((e) => events.push(e.type), { route: "yukimi", train });
  sim.doorsOpen = false;
  sim.position = position;
  // Out of the way, so it doesn't hold the single track ahead
  sim.opposing!.position = -500;
  const next = sim.stops.findIndex((i) => sim.route.data.stations[i].stop > position);
  Object.assign(sim, { next, current: sim.stops[next - 1] });
  return { sim, events };
}

/** Lets the autopilot run a whole service and returns everything that happened. */
function complete(service: Partial<Service>, seed: number, surprises = true) {
  const events: SimEvent[] = [];
  const probe = new Sim(undefined, service);
  const sim = new Sim((e) => events.push(e), service, createPlan(probe.service, seed, surprises));
  const pilot = new Autopilot();
  let elapsed = 0;
  while (!sim.finished && elapsed < 2400) {
    pilot.step(sim, DT);
    sim.step(DT);
    elapsed += DT;
  }
  return { sim, events, elapsed };
}

for (const route of routes) {
  for (const train of trains) {
    test(`a careful driver does well: ${route}, ${train}`, () => {
      for (const weather of SKIES) {
        for (const expert of [false, true]) {
          for (let seed = 1; seed <= 4; seed++) {
            const service = { route, train, weather, expert, short: false };
            const { sim, events } = complete(service, seed);
            const label = JSON.stringify({ weather, expert, seed, incidents: sim.plan.incidents });
            assert.equal(sim.finished, true, `never finished ${label} at ${sim.position}`);
            assert.equal(events.some((e) => e.type === "red-passed"), false, `red ${label}`);
            assert.equal(sim.results.length, sim.stops.length - 1);
            for (const r of sim.results) assert.ok(r.total >= 80, `${label} ${JSON.stringify(r)}`);
          }
        }
      }
    });
  }
}

for (const route of routes) {
  test(`a careful driver does well on the way back: ${route}`, () => {
    for (const train of trains) for (const weather of ["clear", "rain", "auto"] as const) for (let seed = 1; seed <= 3; seed++) {
      const { sim, events } = complete({ route, back: true, train, weather, expert: seed % 2 === 0, short: false }, seed);
      const label = JSON.stringify({ train, weather, seed, incidents: sim.plan.incidents });
      assert.equal(sim.finished, true, `never finished ${label} at ${sim.position}`);
      assert.equal(events.some((e) => e.type === "red-passed"), false, `red ${label}`);
      assert.equal(sim.results.length, sim.stops.length - 1);
      assert.equal(sim.results.at(-1)!.station, ROUTES[route].data.stations[0].name);
      for (const r of sim.results) assert.ok(r.total >= 80, `${label} ${JSON.stringify(r)}`);
    }
  });
}

test("the way back is the same track, seen from the other end", () => {
  for (const id of routes) {
    const [out, back] = [ROUTES[id], ROUTES[id].back];
    assert.equal(back.back, out);
    assert.equal(routeOf({ route: id, back: true }), back);
    const { length } = out.data;
    for (let s = 5; s < length - 5; s += 7) {
      // Trains on their way back use the second track, where there is one
      const [there, here] = [out.offsetAt(s, out.secondTrackAt(s)), back.trackAt(back.flip(s))];
      assert.ok(Math.hypot(there.x - here.x, there.z - here.z) < 0.01, `${id} at ${s}`);
      const ahead = back.trackAt(back.flip(s) + 1);
      assert.ok((ahead.x - here.x) * Math.sin(here.heading) - (ahead.z - here.z) * Math.cos(here.heading) > 0.97, `${id} faces the wrong way at ${s}`);
      // The first track is as far to their right as theirs is to its right
      const other = back.offsetAt(back.flip(s), back.secondTrackAt(back.flip(s)));
      assert.ok(Math.hypot(other.x - out.trackAt(s).x, other.z - out.trackAt(s).z) < 0.01, `${id} tracks don't match at ${s}`);
      assert.ok(Math.abs(out.heightAt(s) - back.heightAt(back.flip(s))) < 1e-6);
      assert.ok(Math.abs(out.gradeAt(s) + back.gradeAt(back.flip(s))) < 1e-9);
      assert.equal(out.inTunnel(s), back.inTunnel(back.flip(s)));
      assert.equal(out.placeAt(s), back.placeAt(back.flip(s) - 1e-6));
      assert.ok(out.limitAt(s) === back.limitAt(back.flip(s)) || out.data.limits.some((z) => z.from === s));
    }
    const { stations, signals, crossings, roads = [], loop, limits } = back.data;
    assert.deepEqual(stations.map((st) => st.name), out.data.stations.map((st) => st.name).reverse());
    stations.forEach((st, i) => {
      const there = out.data.stations[back.numberOf(i)];
      assert.equal(back.along(st.stop), there.stop - TURNED);
      // The longest train has some platform to spare at both ends
      assert.ok(there.stop - TURNED > there.stop - PLATFORM_BACK + 9 && there.stop - TURNED + LONGEST_TRAIN < there.stop + PLATFORM_FRONT - 9);
      const [from, to] = [there.stop - PLATFORM_BACK, there.stop + PLATFORM_FRONT].map((s) => back.flip(s));
      assert.ok(signals.every((s) => s < to || s > from), `a signal stands on the platform at ${st.name}`);
      assert.ok(signals.some((s) => s > st.stop + 14 && s < st.stop + 60), `${st.name} has no departure signal`);
      assert.equal(back.doorSideAt(st.stop), st.island || !out.data.otherTrack ? 1 : -1, st.name);
      if (i) assert.ok(back.secondTrackAt(st.stop) === (st.island ? ISLAND_OFFSET : out.data.otherTrack));
    });
    assert.deepEqual(signals, [...signals].sort((a, b) => a - b));
    for (const s of signals) assert.ok([...crossings, ...roads].every((c) => Math.abs(c - s) > 8) && limits.every((z) => !z.from || Math.abs(z.from - s) > 4), `${id} signal at ${s}`);
    if (loop) {
      assert.equal(stations[loop.station].island, true);
      assert.ok(signals.some((s) => s < loop.from && s > loop.from - 90) && signals.some((s) => s > stations[loop.station].stop && s < loop.to - 40), id);
    }
  }
});

test("every train calls at the same stations on the way back, and a short trip still stops along the way", () => {
  for (const route of routes) for (const train of trains) {
    const count = ROUTES[route].data.stations.length;
    const [out, back] = [false, true].map((back) => servedStations({ route, back, train, short: false }));
    assert.deepEqual(back.map((i) => count - 1 - i).reverse(), out);
    assert.ok(servedStations({ route, back: true, train, short: true }).length >= 3);
  }
});

test("a train on its way back changes to a line that goes the same way, or the only way it can", () => {
  const found = routes.flatMap((route) => ROUTES[route].data.stations.flatMap((_, i) => {
    const to = connectionAt(route, i, true);
    const name = routeOf({ route, back: true }).data.stations[i].name;
    if (!to) return [];
    assert.equal(routeOf(to).data.stations[to.from].name, name);
    assert.ok(to.from < ROUTES[to.route].data.stations.length - 1);
    return [`${name}: ${route} > ${to.route} to ${routeOf(to).data.stations.at(-1)!.name}`];
  }));
  assert.deepEqual(found, [
    "Mikazukibashi: hoshimi > shiokaze to Kazamizaka", "Subarudai: hoshimi > tenku to Akariza", "Tsukimidai: hoshimi > yukimi to Todaimae",
    "Todaimae: shiokaze > yukimi to Kitsunebi", "Mikazukibashi: shiokaze > hoshimi to Hoshimachi", "Kazamizaka: shiokaze > tenku to Akariza",
    "Tsukimidai: yukimi > hoshimi to Hoshimachi", "Todaimae: yukimi > shiokaze to Kazamizaka", "Kazamizaka: tenku > shiokaze to Todaimae", "Subarudai: tenku > hoshimi to Hoshimachi",
  ]);
});

test("nothing stands in the way when a trip begins, whichever way it goes and wherever it starts", () => {
  for (const route of routes) for (const back of [false, true]) for (const train of trains) {
    const { stations } = routeOf({ route, back }).data;
    for (const from of stopsOf({ route, back, train }).slice(0, -1)) for (let seed = 1; seed <= 4; seed++) {
      const service: Partial<Service> = { route, back, train, from, short: false };
      const sim = new Sim(undefined, service, createPlan(new Sim(undefined, service).service, seed));
      const label = JSON.stringify({ route, back, train, from, seed });
      const gap = sim.leader ? sim.leader.position - LONGEST_TRAIN - sim.position : Infinity;
      assert.ok(gap > 300, `the train ahead is ${gap} m away ${label}`);
      const held = sim.plan.incidents.find((i) => i.kind === "held");
      if (sim.leader && held) assert.ok(held.at > sim.leader.position + 500, `held too soon ${label}`);
      for (let t = 0; t < 40 && !sim.boarded; t += DT) sim.step(DT);
      sim.toggleDoors();
      for (let t = 0; t < 3; t += DT) sim.step(DT);
      assert.equal(sim.position, stations[from].stop, `moved before setting off ${label}`);
    }
  }
});

test("the first announcement says where the train is heading", () => {
  for (const [back, japanese, english] of [[false, "からくり町行き", "Karakuricho"], [true, "灯座行き", "Akariza"]] as const) {
    const said = createAnnouncements(new Sim(undefined, { route: "tenku", back, train: "local", short: false })).boarding(0);
    assert.ok(said.japanese.endsWith(`各駅停車、${japanese}です。`), said.japanese);
    assert.match(said.speech, /ゆきです。$/);
    assert.ok(said.english.endsWith(`local service to ${english}.`), said.english);
  }
});

test("the full day and the daily challenge go both ways", () => {
  const ways = Array.from({ length: 30 }, (_, seed) => departures(startDay(seed * 977, "2027-01-05", "mixed", false))).flat().map(({ service }) => service.back);
  assert.ok(ways.includes(true) && ways.includes(false));
  const month = Array.from({ length: 30 }, (_, i) => dailyChallenge(`2027-01-${i + 1}`).service.back);
  assert.ok(month.includes(true) && month.includes(false));
});

test("traffic varies between runs but repeats for the same seed", () => {
  const service = new Sim().service;
  assert.deepEqual(createPlan(service, 5), createPlan(service, 5));
  assert.notDeepEqual(createPlan(service, 5).leader, createPlan(service, 6).leader);
});

test("the daily challenge is fixed for a day and changes between days", () => {
  assert.equal(dayKey(new Date(2027, 0, 5)), "2027-01-05");
  assert.deepEqual(dailyChallenge("2027-01-05"), dailyChallenge("2027-01-05"));
  const month = Array.from({ length: 30 }, (_, i) => dailyChallenge(`2027-01-${i + 1}`));
  assert.equal(new Set(month.map((d) => d.seed)).size, 30);
  assert.ok(new Set(month.map((d) => JSON.stringify(d.service))).size > 8);
});

test("changing weather suits the season, and a mixed one can have anything", () => {
  const seen = (season: Season) => {
    const service = { ...new Sim().service, season, weather: "auto" as const };
    return new Set(Array.from({ length: 80 }, (_, seed) => createPlan(service, seed).forecast).flat().map(({ weather }) => weather));
  };
  assert.deepEqual([...seen("mixed")].sort(), [...WEATHERS].sort());
  assert.deepEqual([...seen("winter")].sort(), ["clear", "fog", "snow"]);
  for (const season of ["spring", "summer", "autumn"] as const) assert.deepEqual([...seen(season)].sort(), ["clear", "fog", "rain"]);
  for (const season of SEASONS) assert.equal(weatherIn(season, "clear"), "clear");
});

test("snow can only be chosen in winter, or when seasons are mixed", () => {
  assert.deepEqual(SEASONS.filter((season) => skiesIn(season).includes("snow")), ["mixed", "winter"]);
  for (const { service } of MISSIONS) assert.ok(skiesIn(service.season).includes(service.weather));
  for (const season of SEASONS) assert.ok(skiesIn(season).includes("rain") && skiesIn(season).includes("auto"));
});

test("every choice on the start screen has a picture", () => {
  const cards = [
    ...lineCards(), ...missionCards(() => false), ...trainCards(() => undefined), ...trainCards((train) => REWARDS.find((r) => "train" in r && r.train === train)?.id),
    ...routes.flatMap((route) => [...seasonCards(route), ...SEASONS.flatMap((season) => [...timeCards(route, season), ...weatherCards(route, season)])]),
  ];
  assert.deepEqual(cards.map(({ picture }) => picture).filter((name) => !existsSync(new URL(`../public/preview/${name}.webp`, import.meta.url))), []);
});

test("the loading screen shows where a journey starts and stops next", () => {
  const sign = (service: Partial<Service>) => {
    const { code, name, next } = signFor({ route: "hoshimi", train: "local", season: "mixed", time: "day", weather: "clear", expert: false, auto: false, short: false, ...service });
    return [code, name, next.name];
  };
  const { stations } = ROUTES.hoshimi.data;
  assert.deepEqual(sign({}), ["H01", stations[0].name, stations[1].name]);
  assert.deepEqual(sign({ from: 2 }), ["H03", stations[2].name, stations[3].name]);
  const [stop] = FLEET.express.stops.hoshimi.filter((station) => station > 0);
  assert.deepEqual(sign({ train: "express" }), ["H01", stations[0].name, stations[stop].name]);
});

test("the daily challenge follows the calendar", () => {
  assert.deepEqual(["2027-01-05", "2027-03-01", "2027-05-31", "2027-07-20", "2027-09-01", "2027-11-30", "2027-12-01"].map(seasonOn), ["winter", "spring", "spring", "summer", "autumn", "autumn", "winter"]);
  for (let day = 10; day < 29; day++) {
    assert.notEqual(dailyChallenge(`2027-01-${day}`).service.weather, "rain");
    assert.notEqual(dailyChallenge(`2027-07-${day}`).service.weather, "snow");
  }
});

test("plants change with the season and go back to how they were", () => {
  const seasons = new Seasons();
  const [flowers, grass] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial({ color: 0x5a7a3a })];
  const own = grass.color.clone();
  seasons.only(flowers, ["spring", "summer"]);
  seasons.tint(grass, { autumn: [1.5, 1, 0.5] });
  const shown = SEASONS.map((season) => {
    seasons.set(season);
    return flowers.visible;
  });
  assert.deepEqual(shown, [true, true, true, false, false]);
  seasons.set("autumn");
  assert.ok(grass.color.r > own.r && grass.color.b < own.b);
  seasons.set("mixed");
  assert.deepEqual(grass.color.toArray(), own.toArray());
});

test("surprises stay within the journey and are reported once", () => {
  const kinds = new Set<string>();
  for (let seed = 1; seed <= 40; seed++) {
    const { sim, events } = complete({ expert: true, short: true }, seed);
    const end = sim.route.data.stations[sim.stops[sim.stops.length - 1]].stop;
    const reported = events.filter((e) => e.type === "incident");
    assert.equal(new Set(reported.map((e) => e.incident)).size, reported.length);
    for (const incident of sim.plan.incidents) {
      kinds.add(incident.kind);
      if (incident.kind === "slow") assert.ok(incident.from > 160 && incident.to < end - 90, JSON.stringify(incident));
      if (incident.kind === "crowd") assert.ok(sim.stops.slice(1, -1).includes(incident.station));
      assert.ok(reported.some((e) => e.incident === incident), `seed ${seed}: ${JSON.stringify(incident)} never reported`);
    }
  }
  assert.deepEqual([...kinds].sort(), ["crowd", "held", "slow"]);
});

test("the train ahead shows red behind it, then yellow", () => {
  const sim = new Sim();
  const { signals } = sim.route.data;
  const seen = new Set<string>();
  for (let t = 0; t < 120; t += DT) {
    sim.step(DT);
    signals.forEach((from, i) => {
      const to = signals[i + 1] ?? Infinity;
      const tail = sim.leader!.position - LONGEST_TRAIN;
      if (tail >= from && tail < to) {
        assert.equal(sim.aspect(i), "red");
        if (i > 0) assert.equal(sim.aspect(i - 1), "yellow");
      }
      seen.add(sim.aspect(i));
    });
  }
  assert.deepEqual([...seen].sort(), ["green", "red", "yellow"]);
});

test("passing a red signal stops the train, costs points and never causes a collision", () => {
  for (const weather of WEATHERS) {
    const events: string[] = [];
    const sim = new Sim((e) => events.push(e.type), { weather });
    depart(sim);
    for (let t = 0; t < 200 && !events.includes("red-passed"); t += DT) {
      sim.setNotch(3);
      sim.step(DT);
    }
    assert.ok(events.includes("red-passed"));
    assert.equal(sim.notch, MIN_NOTCH);
    sim.setNotch(4);
    assert.equal(sim.notch, MIN_NOTCH);
    while (sim.velocity > 0) {
      sim.step(DT);
      assert.ok(sim.position < sim.leader!.position - LONGEST_TRAIN);
    }
    const pilot = new Autopilot();
    while (sim.results.length === 0) {
      pilot.step(sim, DT);
      sim.step(DT);
    }
    assert.equal(sim.results[0].passedRed, true);
    assert.ok(sim.results[0].total <= 30, JSON.stringify(sim.results[0]));
  }
});

test("on the single line, trains only ever pass each other inside the loop", () => {
  for (let seed = 1; seed <= 24; seed++) {
    const route = seed % 2 ? "shiokaze" : "yukimi";
    const sim = new Sim(undefined, { route, short: false }, createPlan(new Sim(undefined, { route }).service, seed));
    const pilot = new Autopilot();
    let met = false;
    while (!sim.finished) {
      pilot.step(sim, DT);
      sim.step(DT);
      const other = sim.opposing!;
      if (other.gone) continue;
      // The stretch where the two trains are side by side
      const [from, to] = [Math.max(sim.position - sim.train.length, other.position), Math.min(sim.position, other.position + LONGEST_TRAIN)];
      if (from >= to) continue;
      met = true;
      assert.ok([from, to].every((s) => ROUTES[route].secondTrackAt(s) > 3.5), `side by side from ${from} to ${to}`);
    }
    assert.ok(met, `seed ${seed}: trains never met`);
  }
});

test("running a red on the single line stops short of the oncoming train", () => {
  const sim = new Sim(undefined, { route: "shiokaze", short: false });
  depart(sim);
  for (let t = 0; t < 400 && !sim.finished; t += DT) {
    if (!sim.tripped) sim.setNotch(4);
    sim.step(DT);
    if (sim.opposing!.blocking) assert.ok(sim.position < sim.route.data.loop!.to);
  }
});

test("full power slips on wet rails and pulls away more slowly", () => {
  const speeds = [3, 4].map((notch) => {
    const sim = new Sim(undefined, { weather: "rain" });
    depart(sim);
    sim.setNotch(notch);
    run(sim, 8);
    assert.equal(sim.slipping, notch === 4);
    return sim.velocity;
  });
  assert.ok(speeds[0] > speeds[1]);
});

test("automatic weather changes along the way, with warning before the rails get slippery", () => {
  const seen = new Set<string>();
  for (const route of routes) {
    for (let seed = 1; seed <= 12; seed++) {
      const service = { route, weather: "auto", short: true } as const;
      const events: [string, number][] = [];
      let grip: number | undefined;
      const sim: Sim = new Sim((e) => { if (e.type === "weather") events.push([e.weather, sim.position]); }, service, createPlan(new Sim(undefined, service).service, seed));
      seen.add(sim.weather);
      const pilot = new Autopilot();
      let before = sim.slippery;
      while (!sim.finished) {
        pilot.step(sim, DT);
        sim.step(DT);
        if (sim.slippery !== before && events.length) grip ??= sim.position - events.at(-1)![1];
        before = sim.slippery;
      }
      assert.ok(events.length >= 1, `${route} ${seed} never changed`);
      assert.ok(grip === undefined || grip > 100, String(grip));
      for (const [weather, at] of events) {
        seen.add(weather);
        assert.ok(sim.route.data.stations.every(({ stop }) => stop < at || stop - at > 400), `changed just before a station at ${at}`);
      }
    }
  }
  assert.deepEqual([...seen].sort(), [...WEATHERS].sort());
  // A trip carried on along another line keeps the weather it had, and a fixed choice never changes
  const { service } = new Sim(undefined, { weather: "auto", from: 2 });
  for (const now of WEATHERS) assert.equal(createPlan(service, 3, true, now).forecast[0].weather, now);
  assert.deepEqual(createPlan({ ...service, weather: "fog" }, 3, true, "rain").forecast, [{ from: 0, weather: "fog" }]);
});

test("trains need their brakes to stay still on a hill", () => {
  for (const train of trains) {
    const { sim } = onHill(900, train);
    sim.setNotch(-3);
    run(sim, 10);
    assert.equal(sim.velocity, 0, `${train} slipped away with its brakes on`);
    assert.equal(sim.position, 900);
    sim.setNotch(0);
    run(sim, 3);
    assert.ok(sim.velocity < 0 && sim.position < 900, `${train} didn't roll back`);
    sim.setNotch(4);
    run(sim, 30);
    assert.ok(sim.velocity > 3 && sim.position > 900, `${train} couldn't climb`);
  }
});

test("a train rolling backwards is stopped automatically", () => {
  const { sim, events } = onHill(900);
  sim.setNotch(0);
  run(sim, 30);
  assert.deepEqual(events, ["rolled-back"]);
  assert.equal(sim.velocity, 0);
  assert.equal(sim.notch, MIN_NOTCH);
  assert.ok(900 - sim.position < 12, String(sim.position));
});

test("coasting downhill gathers speed, and the hint says how to hold it", () => {
  const { sim } = onHill(5060);
  sim.velocity = 10;
  sim.setNotch(0);
  run(sim, 5);
  assert.ok(sim.velocity > 11);
  const hold = sim.holdingBrake;
  assert.ok(hold > 0);
  sim.setNotch(-hold);
  run(sim, 2);
  const before = sim.velocity;
  run(sim, 5);
  assert.ok(Math.abs(sim.velocity - before) < 0.8, `${before} to ${sim.velocity}`);
});

test("each train stops in a noticeably different distance", () => {
  const distances = trains.map((train) => {
    const sim = new Sim(undefined, { train });
    sim.doorsOpen = false;
    sim.position = 0;
    sim.velocity = 15;
    sim.setNotch(-3);
    while (sim.velocity > 0) sim.step(DT);
    return sim.position;
  });
  const shortest = ["bullet", "commuter", "express", "local", "railcar", "metro", "steam", "sleeper"];
  const order = [...trains].sort((a, b) => distances[trains.indexOf(a)] - distances[trains.indexOf(b)]);
  assert.deepEqual(order, shortest);
  const sorted = [...distances].sort((a, b) => a - b);
  sorted.slice(1).forEach((d, i) => assert.ok(d - sorted[i] > 2, String(sorted)));
});

test("power is refused while the doors are open", () => {
  const sim = new Sim();
  sim.setNotch(4);
  run(sim, 3);
  assert.equal(sim.velocity, 0);
  assert.ok(sim.notch <= 0);
});

test("doors stay shut while moving or away from a platform", () => {
  const sim = new Sim();
  depart(sim);
  sim.setNotch(4);
  run(sim, 10);
  sim.toggleDoors();
  assert.equal(sim.doorsOpen, false);
  sim.setNotch(MIN_NOTCH);
  run(sim, 15);
  assert.equal(sim.velocity, 0);
  sim.toggleDoors();
  assert.equal(sim.doorsOpen, false);
});

test("running through every station scores zero and still ends", () => {
  const sim = new Sim();
  depart(sim);
  for (let t = 0; t < 1800 && !sim.finished; t += DT) {
    if (!sim.tripped) sim.setNotch(4);
    sim.step(DT);
  }
  assert.equal(sim.finished, true);
  assert.ok(sim.results.every((r) => r.missed));
  assert.equal(sim.score, 0);
});

test("there are eight trains, each fitting the platforms and starting and ending every line", () => {
  assert.equal(trains.length, 8);
  assert.equal(new Set(trains.map((id) => FLEET[id].kanji)).size, 8);
  for (const id of trains) {
    const { length, doors, stops } = FLEET[id];
    assert.ok(length <= LONGEST_TRAIN && doors.every((d) => d > 0 && d < length), id);
    for (const route of routes) {
      assert.equal(stops[route][0], 0);
      assert.equal(stops[route].at(-1), ROUTES[route].data.stations.length - 1);
    }
  }
});

test("doors slide into the wall without crossing a window or each other", () => {
  const paint = { body: "#fff", stripes: [], label: "", mask: "#000" } as const;
  for (const windows of ["wide", "band", "small", "ports", "berths", "round"] as const) {
    for (const centres of [[2.5, 7.5, 12.5, 17.5], [3.5, 10, 16.5], [4, 16], [2.5, 17.5], [2, 18]]) {
      const label = `${windows} ${centres}`;
      const { windows: panes, doors } = sideOpenings({ ...paint, stripes: [], windows, doors: centres });
      assert.equal(doors.length, centres.length);
      assert.ok(panes.length > 0, label);
      const moved = doors.flatMap((d) => d.leaves.map((l) => [Math.min(l.from, l.from + l.slide), Math.max(l.to, l.to + l.slide)]));
      for (const [from, to] of moved) {
        assert.ok(from > -10 && to < 2058, `${label}: a door slides past the end of the car`);
        assert.ok(panes.every((p) => p.x >= to || p.x + p.w <= from), `${label}: a door slides over a window`);
      }
    }
  }
});

test("there are nine camera views, each on its own number key", () => {
  assert.deepEqual(VIEWS, ["cab", "cockpit", "seat", "window", "chase", "trackside", "platform", "aerial", "orbit"]);
});

test("every station has scenery of its own, shared only where lines meet", () => {
  const seen = new Map<string, string>();
  for (const id of routes) {
    const { data } = ROUTES[id];
    for (const { name, stop } of data.stations) {
      const place = ROUTES[id].placeAt(stop);
      assert.ok(place, `${name} has no scenery of its own`);
      // The whole platform is inside it
      assert.ok(ROUTES[id].placeAt(stop - PLATFORM_BACK) === place && ROUTES[id].placeAt(stop + PLATFORM_FRONT) === place, name);
      assert.equal(seen.get(place) ?? name, name, `${name} looks like ${seen.get(place)}`);
      seen.set(place, name);
    }
  }
  assert.equal(seen.size, 22);
});

test("routes are laid out sensibly", () => {
  for (const id of routes) {
    const route = ROUTES[id];
    const { stations, signals, tunnels, bridges, crossings, length } = route.data;
    for (let s = 0; s < length - 1; s += 5) {
      const a = route.trackAt(s);
      const b = route.trackAt(s + 1);
      assert.ok(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 1) < 0.001);
    }
    const straight = (from: number, to: number, what: string) => {
      for (let s = from; s <= to; s += 5) assert.equal(route.curvature(s), 0, `${id} ${what} is curved at ${s}`);
    };
    for (const st of stations) {
      const [from, to] = [st.stop - PLATFORM_BACK, st.stop + PLATFORM_FRONT];
      assert.ok(from > 0 && to < length && PLATFORM_BACK > LONGEST_TRAIN + 5, `${st.name} has no room for the longest train`);
      straight(from, to, st.name);
      for (let s = from; s <= to; s++) assert.equal(route.gradeAt(s), 0, `${st.name} is on a slope`);
      assert.ok(signals.every((s) => s < from || s > to), `a signal stands on the platform at ${st.name}`);
      if (st !== stations[0]) assert.ok(signals.some((s) => s > st.stop + 14 && s < st.stop + 60), `${st.name} has no departure signal`);
      assert.ok(!route.inTunnel(from) && !route.onBridge(from) && !route.inTunnel(st.stop, 90) && !route.onBridge(st.stop, 30), st.name);
    }
    for (const z of [...tunnels, ...bridges]) straight(z.from - 10, z.to + 10, "tunnel or bridge");
    for (const c of crossings) {
      assert.ok(!route.inTunnel(c, 40) && !route.onBridge(c, 40));
      // Masts for the overhead line stand every 40 m from 20 m along
      assert.ok(Math.abs(((c + 20) % 40) - 20) <= 14, `a mast stands in the road at ${id} ${c}`);
      assert.ok(stations.every((st) => c < st.stop - PLATFORM_BACK - 8 || c > st.stop + 25), `crossing ${c}`);
    }
    assert.deepEqual(signals, [...signals].sort((a, b) => a - b));
  }
});

test("the second track swings out around an island platform and comes back before anything is in its way", () => {
  for (const id of routes) {
    const route = ROUTES[id];
    const { stations, crossings, tunnels, loop, otherTrack, transfers, length } = route.data;
    const islands = stations.filter((st) => st.island);
    assert.equal(islands.length, 1, id);
    for (const { name, stop } of islands) {
      const [from, to] = [stop - PLATFORM_BACK, stop + PLATFORM_FRONT];
      for (let s = from; s <= to; s++) assert.equal(route.secondTrackAt(s), ISLAND_OFFSET, `${name} at ${s}`);
      const [start, end] = loop ? [loop.from, loop.to] : [from - ISLAND_ROOM, to + ISLAND_ROOM];
      for (const s of [start, end]) assert.equal(route.secondTrackAt(s), otherTrack);
      assert.ok(crossings.every((c) => c < start - 6 || c > end + 6) && tunnels.every((z) => z.to < start - 6 || z.from > end + 6), name);
      assert.ok(transfers.every((t) => stations[t.station].name !== name), `${name} is shared with another line`);
      // No sharper than any other set of points
      for (let s = start; s < end; s++) assert.ok(Math.abs(route.secondTrackAt(s + 1) - route.secondTrackAt(s)) < 0.18);
    }
    for (let s = 0; s < length; s += 10) assert.equal(route.doorSideAt(s), islands.some(({ stop }) => s > stop - PLATFORM_BACK && s < stop + PLATFORM_FRONT) ? 1 : -1);
  }
});

test("the viaduct is only slim where there are no platforms beside it, and only open where it is slim", () => {
  const route = ROUTES.tenku;
  const { slim, open, stations, tunnels, roads, bridges } = route.data;
  for (const { stop, island } of stations) for (let s = stop - PLATFORM_BACK; s <= stop + PLATFORM_FRONT; s++) assert.equal(route.slimAt(s), island ? 1 : 0, `at ${s}`);
  for (const z of tunnels) for (let s = z.from - 5; s <= z.to + 5; s++) assert.equal(route.slimAt(s), 0);
  for (const z of open!) {
    for (let s = z.from; s <= z.to; s++) assert.ok(route.slimAt(s) === 1 && route.secondTrackAt(s) === route.data.otherTrack, `at ${s}`);
    assert.ok([...roads!, ...bridges.map((b) => (b.from + b.to) / 2)].some((c) => c > z.from && c < z.to), `nothing to see at ${z.from}`);
  }
  assert.ok(slim!.reduce((sum, z) => sum + z.to - z.from, 0) < route.data.length * 0.6);
});

test("the announcer says which side the doors open on", () => {
  for (const route of routes) {
    const { approaching } = createAnnouncements(new Sim(undefined, { route }));
    ROUTES[route].data.stations.forEach(({ island }, i) => {
      assert.match(approaching(i).english, island ? /on the right/ : /on the left/);
      assert.match(approaching(i).speech, island ? /右側/ : /左側/);
    });
  }
});

test("stations are spaced evenly on the map, and the marker moves steadily between them", () => {
  const legs: number[] = [];
  for (const id of routes) {
    const { stations } = ROUTES[id].data;
    for (const [i, { stop, name }] of stations.slice(1).entries()) {
      let length = 0;
      let [x, y] = mapPoint(id, stations[i].stop);
      for (let s = stations[i].stop + 10; s <= stop; s += 10) {
        const [nx, ny] = mapPoint(id, s);
        const step = Math.hypot(nx - x, ny - y);
        assert.ok(step > 0 && step < 2, `${id} jumps or stalls before ${name}`);
        length += step;
        [x, y] = [nx, ny];
      }
      legs.push(length);
    }
  }
  assert.ok(Math.max(...legs) < Math.min(...legs) * 1.5, `from ${Math.min(...legs)} to ${Math.max(...legs)}`);
});

test("lines that meet agree on where, in the world and on the map", () => {
  for (const id of routes) {
    for (const transfer of ROUTES[id].data.transfers) {
      const { station, line, lateral, setting } = transfer;
      const back = otherEnd(id, transfer);
      assert.ok(back, `${line} doesn't list ${id}`);
      const [here, there] = [ROUTES[id].data.stations[station], ROUTES[line].data.stations[back.station]];
      assert.deepEqual([here.name, here.kanji, here.kana], [there.name, there.kanji, there.kana]);
      assert.equal(lateral + back.lateral, 0);
      // Where one line passes over the other, both are straight and clear of their platforms
      assert.equal(setting === "across", back.setting === "across");
      if (setting === "across") {
        assert.ok(ROUTES[id].data.deck || ROUTES[line].data.deck);
        const at = here.stop + transfer.at!;
        assert.ok(transfer.at! > 30 || transfer.at! < -90);
        for (const c of ROUTES[id].data.curves) assert.ok(at < c.from || at > c.to, `${id} bends at ${at}`);
      }
      assert.deepEqual(mapPoint(id, here.stop).map(Math.round), mapPoint(line, there.stop).map(Math.round));
    }
  }
});

test("the announcer says where to change lines", () => {
  const { next } = createAnnouncements(new Sim(undefined, { route: "shiokaze" }));
  assert.match(next(1).english, /Change here for the Hoshimi Line/);
  assert.match(next(1).japanese, /星見線は、お乗り換えです/);
  assert.doesNotMatch(next(2).english, /Change here/);
  // Only where the other line goes any further
  const hoshimi = createAnnouncements(new Sim());
  ROUTES.hoshimi.data.stations.forEach((_, station) => {
    assert.equal(/Change here/.test(hoshimi.next(station).english), connectionAt("hoshimi", station) !== undefined);
  });
});

test("repeated objects are joined, simplified far away and hidden once too small to see", () => {
  const layout = new Layout(ROUTES.hoshimi);
  const material = new THREE.MeshStandardMaterial();
  const add = (geometry: THREE.BufferGeometry, s: number) => layout.add(geometry, material, s, layout.place(s, 5, 0));
  const wall = new THREE.BoxGeometry(5, 5, 5, 2, 2, 2);
  wall.userData.far = new THREE.BoxGeometry(5, 5, 5);
  const pin = new THREE.BoxGeometry(0.02, 1, 0.02);
  for (const s of [10, 20]) [wall, new THREE.BoxGeometry(4, 4, 4), pin].forEach((geometry) => add(geometry, s));
  layout.build();
  const seen = (position: number) => {
    layout.show(position, 1200);
    const meshes: THREE.Mesh[] = [];
    layout.root.traverseVisible((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
    return meshes.map(({ geometry }) => geometry.attributes.position.count).sort((a, b) => a - b);
  };
  // Two walls of 48 triangles with two boxes of 12, and the pins on their own
  assert.deepEqual(seen(0), [24, 2 * (48 + 12) * 3]);
  assert.deepEqual(seen(-350), [2 * (12 + 12) * 3]);
  assert.deepEqual(seen(-1300), []);
});

test("short trips stop somewhere along the way and never promise a train they won't meet", () => {
  for (const route of routes) {
    for (const train of trains) {
      const { stops, service } = new Sim(undefined, { route, train, short: true });
      assert.ok(stops.length >= 3);
      const { loop, stations } = ROUTES[route].data;
      if (!loop || stations[stops[stops.length - 1]].stop > loop.from) continue;
      for (let seed = 1; seed <= 30; seed++) assert.ok(createPlan({ ...service, expert: true }, seed).incidents.every((i) => i.kind !== "held"));
    }
  }
});

test("every change of trains leads to a line with stops still to come", () => {
  const found = routes.flatMap((route) => ROUTES[route].data.stations.flatMap((_, i) => {
    const to = connectionAt(route, i);
    return to ? [`${route} ${i} > ${to.route} ${to.from}`] : [];
  }));
  assert.deepEqual(found, ["hoshimi 2 > yukimi 5", "hoshimi 4 > tenku 1", "hoshimi 5 > shiokaze 1", "shiokaze 0 > tenku 4", "shiokaze 1 > hoshimi 5", "shiokaze 5 > yukimi 0", "yukimi 0 > shiokaze 0", "yukimi 5 > hoshimi 2", "tenku 1 > hoshimi 4", "tenku 4 > shiokaze 0"]);
  for (const train of trains) {
    for (const route of routes) assert.ok(changesOn({ route, train, short: false }).length, `${train} never changes on ${route}`);
  }
});

test("a train joined partway along a line starts there, and a careful driver still does well", () => {
  for (const train of trains) {
    for (const [route, from] of [["hoshimi", 2], ["hoshimi", 4], ["hoshimi", 5], ["shiokaze", 1], ["yukimi", 5], ["tenku", 1], ["tenku", 4]] as [RouteId, number][]) {
      for (let seed = 1; seed <= 6; seed++) {
        const { sim, events } = complete({ route, train, from, expert: true, short: false }, seed);
        const label = `${train} ${route} from ${from}, seed ${seed}`;
        assert.equal(sim.stops[0], from);
        assert.equal(sim.finished, true, `never finished: ${label}`);
        assert.equal(events.some((e) => e.type === "red-passed"), false, `red: ${label}`);
        assert.equal(sim.results.length, sim.stops.length - 1);
        for (const r of sim.results) assert.ok(r.total >= 80, `${label} ${JSON.stringify(r)}`);
        for (const i of sim.plan.incidents) if (i.kind === "crowd") assert.ok(sim.stops.slice(1, -1).includes(i.station), label);
      }
    }
  }
  const sim = new Sim(undefined, { from: 5, short: false });
  const allowed = sim.dueAt - sim.clock;
  sim.startAt(70000);
  assert.equal(sim.clock, 70000);
  assert.equal(sim.dueAt - sim.clock, allowed);
});

test("a train that joins a single line past the loop never meets the one coming the other way", () => {
  const { sim, events } = complete({ route: "yukimi", train: "local", from: 5, expert: true, short: false }, 3);
  assert.deepEqual(sim.stops, [5, 6]);
  assert.equal(sim.opposing!.gone, true);
  assert.equal(sim.opposing!.blocking, false);
  assert.ok(!events.some((e) => e.type === "red-passed"));
  for (let seed = 1; seed <= 40; seed++) assert.ok(createPlan({ ...sim.service }, seed).incidents.every((i) => i.kind !== "held"));
});

test("every station has its own stamp, shared where lines meet", () => {
  assert.equal(STAMP_STATIONS.length, 22);
  const pictures = STAMP_STATIONS.map(({ name }) => {
    assert.ok(hasScene(name), `${name} has no picture`);
    return stampPicture(name, { day: "2027-01-05", perfect: false });
  });
  assert.equal(new Set(pictures).size, 22);
});

/** A small car with benches down both sides and three doorways. */
function smallCar(rows = false): Room {
  const places: Place[] = [-6.5, -1.5, 3.5].flatMap((from) => [0, 0.5, 1, 1.5, 2, 2.5].flatMap((d) => [-1.08, 1.08].map((x) => ({ x, z: from + d, turn: Math.sign(x) * (Math.PI / 2), sitting: true }))));
  return { places: [...places, { x: 0.42, z: -3, turn: 0, sitting: false }], doors: [-7.5, -2.5, 2.5, 7.5], floor: 1, focus: 0, rows, straps: [] };
}
const still: Motion = { open: false, soon: false, last: false, side: -1, aside: 0, back: 0, speed: 0 };

test("people on board get ready, get off and get on within the time the doors are open", () => {
  for (const side of [-1, 1] as const) for (const rows of [false, true]) for (let seed = 1; seed <= 25; seed++) {
    const car = new Passengers(smallCar(rows), [], seed);
    car.reset(0.8, seed);
    const pass = (seconds: number, motion: Partial<Motion>) => { for (let t = 0; t < seconds; t += 1 / 30) car.update(1 / 30, { ...still, side, ...motion }); };
    const before = car.people.filter((p) => p.stage === "settled");
    assert.ok(before.length > 15 && car.people.length <= MOST);
    pass(20, { speed: 12 });
    assert.ok(car.people.every((p) => p.stage === "settled" || p.stage === "away"), "someone got up between stations");
    pass(22, { speed: 9, soon: true });
    const leaving = car.people.filter((p) => p.stage === "waiting");
    assert.ok(leaving.every((p) => Math.sign(p.x) === side || Math.abs(p.x) < 0.4), "someone waits by the wrong doors");
    pass(BOARDING_TIME, { open: true });
    assert.ok(leaving.every((p) => p.stage !== "waiting"), `seed ${seed}: someone never got off`);
    pass(8, { speed: 5 });
    for (const p of car.people) {
      assert.ok(p.stage === "settled" || p.stage === "away", `seed ${seed}: ${p.stage}`);
      if (p.stage === "settled") assert.ok(Math.hypot(p.x - p.place!.x, p.z - p.place!.z) < 0.05 && Math.abs(p.x) < 1.3);
      else assert.equal(p.place, undefined);
    }
    const taken = car.people.flatMap((p) => p.place ?? []);
    assert.equal(new Set(taken).size, taken.length, "two people share a seat");
    // Everyone gets off at the end of the line
    pass(10, { soon: true });
    pass(12, { open: true, last: true });
    assert.equal(car.aboard, 0);
  }
});

test("braking throws people forwards, and they settle again", () => {
  const car = new Passengers(smallCar());
  for (let t = 0; t < 1; t += 1 / 60) car.update(1 / 60, { ...still, back: -1 });
  assert.ok(car.sway.z < -0.03, String(car.sway.z));
  for (let t = 0; t < 8; t += 1 / 60) car.update(1 / 60, still);
  assert.ok(Math.abs(car.sway.z) < 0.002 && Math.abs(car.sway.x) < 0.002);
  // Slow pictures don't shake anyone to pieces
  for (let t = 0; t < 20; t += 0.1) car.update(0.1, { ...still, back: 1, aside: 1 });
  assert.ok(Math.abs(car.sway.z - 0.045) < 0.01);
});

test("a figure is built from the same parts sitting and standing", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const [sat, stood] = [true, false].map((sitting) => figureGeometry(seeded(seed), sitting, true).attributes);
    assert.equal(sat.position.count, stood.position.count);
    assert.deepEqual(sat.color.array, stood.color.array);
  }
});

test("stamps are kept once each and can gain a gold star", () => {
  let saved: Saved | undefined;
  const book = new Collection({}, (data) => { saved = structuredClone(data); });
  assert.equal(book.visit("Kawabata", "2027-01-05", false).added, "stamp");
  assert.equal(book.visit("Kawabata", "2027-01-06", false).added, undefined);
  assert.equal(book.visit("Kawabata", "2027-01-07", true).added, "star");
  assert.equal(book.visit("Kawabata", "2027-01-08", false).added, undefined);
  assert.deepEqual(new Collection(saved).stamp("Kawabata"), { day: "2027-01-05", perfect: true });
  assert.equal(new Collection({ stamps: { Nowhere: { day: "", perfect: true } }, earned: ["bogus"] } as unknown as Saved).count, 0);
});

/** Drives a mission, changing lines if it asks for that, and says how each goal turned out. */
function attempt(mission: Mission, step: (sim: Sim, pilot: Autopilot) => void) {
  const legs: Leg[] = [];
  let service = mission.service;
  for (;;) {
    const sim = new Sim(undefined, service, missionPlan(mission, service));
    const pilot = new Autopilot();
    const change = () => {
      const to = !legs.length && sim.doorsOpen && sim.results.length ? connectionAt(service.route, sim.current, service.back) : undefined;
      return to?.route === mission.change ? to : undefined;
    };
    for (let t = 0; t < 2400 && !sim.finished && !change(); t += DT) {
      step(sim, pilot);
      sim.step(DT);
    }
    const to = change();
    if (!to) {
      assert.equal(sim.finished, true, `${mission.id} never finished`);
      return mission.goals.map((goal) => goal.judge(tripOf(sim, legs)));
    }
    legs.push({ route: service.route, results: sim.results });
    service = { ...service, ...to, short: false };
  }
}

test("a careful driver can complete every mission", () => {
  assert.equal(new Set(MISSIONS.map((m) => m.id)).size, MISSIONS.length);
  for (const mission of MISSIONS) {
    const goals = attempt(mission, (sim, pilot) => pilot.step(sim, DT));
    assert.ok(goals.every((state) => state === "done"), `${mission.id}: ${goals}`);
    const { minutes } = missionTrip(mission);
    assert.ok(minutes >= 5 && minutes <= 16, `${mission.id} takes ${minutes} minutes`);
    for (const i of mission.incidents ?? []) if (i.kind === "crowd") assert.ok(new Sim(undefined, mission.service).stops.slice(1, -1).includes(i.station), mission.id);
  }
});

test("events come out on their own days, and each has a mission in its season", () => {
  const on = (day: string) => eventOn(new Date(`${day}T12:00:00`))?.id;
  assert.deepEqual(["2026-12-25", "2026-12-26", "2026-12-31", "2027-01-01", "2027-01-07", "2027-01-08"].map(on), [undefined, "newyear", "newyear", "newyear", "newyear", undefined]);
  assert.deepEqual(["2027-03-19", "2027-04-15", "2027-07-15", "2027-08-31", "2027-09-10", "2027-10-11"].map(on), [undefined, "hanami", "hanabi", "hanabi", "tsukimi", undefined]);
  assert.equal(dateText([1, 7]), "7 January");
  for (const event of EVENTS) {
    const own = MISSIONS.filter((m) => m.event === event.id);
    assert.equal(own.length, 1, event.id);
    assert.equal(own[0].service.season, event.season);
    assert.deepEqual(SEASONS.filter((season) => suits(event, season)).sort(), ["mixed", event.season].sort());
  }
});

test("every line has a mission on the way back, and every mission is listed once", () => {
  assert.deepEqual(MISSION_GROUPS.flatMap((g) => g.missions), MISSIONS);
  const [, back] = MISSION_GROUPS;
  assert.deepEqual(back.missions.map((m) => m.service.route).sort(), [...routes].sort());
});

test("driving straight through everything completes no mission", () => {
  for (const mission of MISSIONS) {
    const goals = attempt(mission, (sim) => {
      if (sim.doorsOpen && sim.boarded) sim.toggleDoors();
      if (!sim.doorsOpen && !sim.tripped) sim.setNotch(4);
    });
    assert.ok(goals.includes("failed"), `${mission.id}: ${goals}`);
  }
});

test("a goal is lost as soon as it can't be met, and perfect stops must follow each other", () => {
  const mission = (id: string) => MISSIONS.find((m) => m.id === id)!;
  const stop = { station: "", missed: false, error: 0, lateBy: 0, accuracy: 50, punctuality: 30, smoothness: 20, total: 100, passedRed: false, overspeed: 0, slipped: 0, jolted: false, emergency: false, notes: [] };
  const trip = (errors: number[], left: number) => ({ ...tripOf(new Sim()), results: errors.map((error) => ({ ...stop, error })), left });
  const [row] = mission("mark").goals;
  assert.equal(row.judge(trip([0.1, 0.2], 5)), "open");
  assert.equal(row.judge(trip([0.1, 0.2, 0.9, 0.1], 3)), "open");
  assert.equal(row.count!(trip([0.1, 0.2, 0.9, 0.1], 3)), "1 of 3");
  assert.equal(row.judge(trip([0.1, 0.2, 0.9, 0.1], 1)), "failed");
  assert.equal(row.judge(trip([0.1, -0.2, 0.2], 4)), "done");
  const [limit] = mission("gorge").goals;
  assert.equal(limit.judge(trip([], 2)), "open");
  assert.equal(limit.judge({ ...trip([], 2), leg: { overspeed: 1, slipped: 0, emergency: false, passedRed: false } }), "failed");
  const [change] = mission("festival").goals;
  const at = (...stations: string[]) => ({ ...trip([], 5), results: stations.map((station) => ({ ...stop, station })) });
  assert.equal(change.judge(at("Kawabata", "Tsukimidai")), "open");
  assert.equal(change.judge(at("Kawabata", "Tsukimidai", "Hotarugaoka")), "failed");
});

test("missions are remembered, and completing more of them earns rewards", () => {
  let saved: Saved | undefined;
  const book = new Collection({}, (data) => { saved = structuredClone(data); });
  const earned = MISSIONS.map(({ id }) => book.complete(id).map((r) => r.id));
  assert.deepEqual(earned.flatMap((ids, i) => ids.map((id) => [i + 1, id])), MISSION_REWARDS);
  assert.equal(MISSION_REWARDS.at(-1)![0], MISSIONS.length);
  assert.deepEqual(book.complete("first"), []);
  assert.equal(new Collection(saved).completed("last"), true);
  // Saves from before there were missions still work
  assert.equal(new Collection({ stamps: {}, earned: ["starlight"], using: [] }).completed("first"), false);
});

test("every reward can be earned, once, and switched off", () => {
  const book = new Collection();
  assert.deepEqual(book.finish("hoshimi", 0.79, ["hoshimi"]), []);
  const earned = [
    ...book.finish("hoshimi", 0.8, []), ...book.finish("shiokaze", 1, []), ...book.finish("yukimi", 0.9, []), ...book.finish("tenku", 0.9, []),
    ...book.finish("hoshimi", 1, ["shiokaze", "yukimi", "hoshimi", "tenku"]),
    ...STAMP_STATIONS.flatMap(({ name }, i) => book.visit(name, "2027-01-05", i < 5).rewards),
    ...MISSIONS.flatMap(({ id }) => book.complete(id)),
  ].map((r) => r.id);
  assert.deepEqual([...earned].sort(), REWARDS.map((r) => r.id).sort());
  assert.deepEqual(trains.map((train) => book.paintFor(train)), ["starlight", "breeze", "bluesky", "snowfall", "midnight", "leaf", "meteor", "evergreen"]);
  // Only one horn at a time
  assert.equal(book.horn, "drum");
  book.use("melody", true);
  assert.equal(book.horn, "melody");
  book.use("whistle", true);
  assert.equal(book.horn, "whistle");
  assert.equal(book.isUsing("melody"), false);
  book.use("whistle", false);
  assert.equal(book.horn, undefined);
  book.use("starlight", false);
  assert.equal(book.paintFor("local"), undefined);
});

test("autopilot services never carry over into the daily challenge", () => {
  assert.equal(dailyChallenge("2026-12-28").service.auto, false);
});

test("the sun rises, crosses the sky and sets without jumping", () => {
  let before = sunAt(0);
  for (let hour = 0; hour < 24; hour += 0.05) {
    const sun = sunAt(hour);
    assert.ok(Math.abs(sun.height - before.height) < 1.1 && sun.bearing >= before.bearing && sun.bearing - before.bearing < 2, `at ${hour}`);
    before = sun;
  }
  assert.ok(sunAt(0).height < -13 && sunAt(23.75).height < -13 && sunAt(12.5).height > 45);
  assert.ok(sunAt(6).height < 9 && sunAt(8).height > 9 && sunAt(17).height > 9 && sunAt(19).height < 0);
});

test("the clock in photo mode starts at an hour that looks like the journey", () => {
  for (const time of ["sunrise", "day", "sunset", "night"] as const) for (const progress of [0, 0.3, 0.7, 1]) {
    const [now, then] = [sunDuring(time, progress), sunAt(hourDuring(time, progress))];
    assert.ok(Math.abs(now.height - then.height) < 7.5, `${time} ${progress}: ${now.height} and ${then.height}`);
    assert.ok(Math.cos(((now.bearing - then.bearing) * Math.PI) / 180) > 0.9, `${time} ${progress}`);
  }
});

test("the photo camera starts where the last one was, and moves the way it faces", () => {
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.2, 1000);
  camera.position.set(5, 3, -20);
  camera.lookAt(30, 1, -40);
  const flying = new FlyingCamera();
  flying.copy(camera);
  const before = camera.quaternion.clone();
  flying.apply(camera);
  assert.ok(camera.quaternion.angleTo(before) < 1e-6 && Math.abs(camera.fov - 60) < 1e-6);

  const ahead = new THREE.Vector3(25, 0, -20).normalize();
  for (let i = 0; i < 60; i++) flying.move(0, 0, 1, false, 1 / 60);
  const moved = flying.position.clone().sub(new THREE.Vector3(5, 3, -20));
  assert.ok(moved.length() > 5 && moved.normalize().dot(ahead) > 0.999, "forwards follows the view");
  assert.ok(flying.moving);
  for (let i = 0; i < 120; i++) flying.move(0, 0, 0, false, 1 / 60);
  assert.ok(!flying.moving, "it glides to a stop");

  flying.zoom = 100;
  assert.equal(flying.zoom, ZOOM.most);
  flying.zoom = 0;
  assert.equal(flying.zoom, ZOOM.least);
  flying.turn(0, 9);
  assert.ok(flying.pitch < Math.PI / 2);
});

test("the photo camera stays near the train and above the ground", () => {
  for (const id of routes) {
    const route = ROUTES[id];
    for (const [aside, up] of [[400, 5], [-300, 200], [20, 10]]) {
      const { x, z } = route.offsetAt(2000, aside);
      const point = new THREE.Vector3(x, route.heightAt(2000) + up, z);
      keepNear(point, route, 2010, 80);
      const after = keepNear(point.clone(), route, 2010, 80);
      assert.ok(after.away <= LIMITS.away + 0.01 && after.high <= LIMITS.high + 6, `${id}: ${JSON.stringify(after)}`);
      if (aside === 20) assert.ok(Math.abs(point.x - x) < 1e-9 && Math.abs(point.z - z) < 1e-9, "nothing changes within the limits");
    }
  }
  // A street with a bridge across it
  const root = new THREE.Group();
  const floor = (y: number, width: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, 50).rotateX(-Math.PI / 2));
    mesh.position.y = y;
    mesh.userData.ground = true;
    root.add(mesh);
  };
  floor(0, 50);
  floor(8, 6);
  root.updateMatrixWorld(true);
  const ground = new Ground(root);
  const lifted = (y: number, x = 0) => {
    const point = new THREE.Vector3(x, y, 0);
    ground.lift(point);
    return point.y;
  };
  assert.equal(lifted(4), 4);
  assert.ok(lifted(0.1) > 0.3 && lifted(0.1) < 1, "kept off the street");
  assert.ok(lifted(-3) > 0.3 && lifted(-3) < 1, "brought back up to the street, not onto the bridge");
  assert.ok(lifted(8.1) > 8.3, "stands on the bridge");
  assert.equal(lifted(4, 200), 4);
});

test("photo mode only offers weather that suits the season, and names pictures by place and time", () => {
  assert.deepEqual(missingIn("summer"), ["snow"]);
  assert.deepEqual(missingIn("winter"), []);
  assert.deepEqual(inSeason({ season: "winter", weather: "snow", hour: 9 }, "spring"), { season: "spring", weather: "rain", hour: 9 });
  assert.equal(inSeason({ season: "spring", weather: "rain" }, "winter").weather, "rain");
  assert.equal(fileName("Yukimi-Onsen", new Date(2026, 11, 30, 7, 5, 9)), "kakueki-yukimi-onsen-20261230-070509.jpg");
  assert.equal(clockText(6.25), "06:15");
  assert.equal(tiltText(-TILT), "45° left");
});

test("a full day offers different trains for every shift, on journeys of a sensible length", () => {
  const totals: number[] = [];
  for (let seed = 1; seed <= 40; seed++) {
    const day = startDay(seed * 7919, "2027-01-05", "mixed", false);
    let minutes = 0;
    while (!isOver(day)) {
      const shift = SHIFTS[day.done.length];
      const trains = departures(day);
      assert.deepEqual(trains, departures(day), "the board stays the same when it is opened again");
      assert.ok(trains.length >= 2 && trains.length <= 3, `${shift.id}: ${trains.length} trains`);
      assert.equal(new Set(trains.map((t) => t.service.route)).size, trains.length);
      assert.equal(new Set(trains.map((t) => t.service.train)).size, trains.length);
      assert.equal(trains[0].leaves, shift.at);
      for (const { service, minutes, leaves } of trains) {
        assert.ok(shift.trains.includes(service.train) && minutes >= 3 && minutes <= 8 && leaves < shift.at + 15 * 60);
        assert.ok(servedStations(service).length >= 3);
        assert.ok(!day.done.some((d) => d.route === service.route && d.back === service.back && d.from === service.from), "nothing comes up twice");
      }
      const driven = new Set(day.done.map((d) => d.route));
      assert.ok(driven.size === routes.length || trains.some((t) => !driven.has(t.service.route)), "there is always a line that is new today");
      const { service, leaves, minutes: length } = trains[seed % trains.length];
      minutes += length;
      const sim = new Sim(undefined, service);
      day.done.push(recordDrive(sim, leaves));
    }
    totals.push(minutes);
  }
  const mean = totals.reduce((a, b) => a + b) / totals.length;
  assert.ok(mean > 25 && mean < 38, `${mean} minutes`);
});

test("the weather of a full day suits the season, and fog lifts by midday", () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 300; seed++) for (const season of ["mixed", "summer", "winter"] as const) {
    const weather = dayWeather({ seed, season });
    assert.equal(weather.length, SHIFTS.length);
    if (season === "summer") assert.ok(!weather.includes("snow"));
    if (season === "winter") assert.ok(!weather.includes("rain"));
    assert.ok(!weather.slice(2).includes("fog"));
    weather.forEach((w) => seen.add(w));
  }
  assert.equal(seen.size, 4);
});

test("every journey of a full day can be driven well, even at rush hour", () => {
  for (let seed = 1; seed <= 14; seed++) {
    const day = startDay(seed * 104729, "2027-01-05", "mixed", seed % 2 === 0);
    while (!isOver(day)) {
      const trains = departures(day);
      const departure = trains[seed % trains.length];
      const label = `day ${seed}, ${departure.shift.id}, ${departure.service.train} on ${departure.service.route} from ${departure.service.from}`;
      const sim = new Sim(undefined, departure.service, dutyPlan(departure, seed));
      sim.startAt(departure.leaves - 10);
      const pilot = new Autopilot();
      for (let i = 0; i < 60 * 1500 && !sim.finished; i++) {
        pilot.step(sim, 1 / 60);
        sim.step(1 / 60);
      }
      assert.ok(sim.finished, `${label} never arrived`);
      const drive = recordDrive(sim, departure.leaves);
      assert.ok(drive.score / drive.most > 0.8, `${label}: ${drive.score}/${drive.most}`);
      assert.ok(!sim.results.some((r) => r.passedRed), label);
      assert.ok(sim.clock - departure.leaves < 14 * 60, `${label} took ${(sim.clock - departure.leaves) / 60} minutes`);
      day.done.push(drive);
    }
    assert.ok(dayTotals(day).score / dayTotals(day).most > 0.85);
  }
});

test("a full day can be saved and carried on, and a broken one is ignored", () => {
  const day = startDay(12, "2027-01-05", "winter", true);
  const sim = new Sim(undefined, departures(day)[0].service);
  day.done.push(recordDrive(sim, 18720));
  day.stamps.push("Hoshimachi");
  assert.deepEqual(readDay(JSON.stringify(day)), day);
  for (const bad of [null, "", "null", "{}", "[]", "oops", JSON.stringify({ ...day, season: "rainy" }), JSON.stringify({ ...day, done: [{ route: "gone" }] }), JSON.stringify({ ...day, done: Array(9).fill(day.done[0]) })]) assert.equal(readDay(bad), undefined);
  assert.deepEqual(readDay(JSON.stringify({ ...day, stamps: ["Nowhere", "Shiomi"] }))!.stamps, ["Shiomi"]);
});

test("the stamp book keeps the best full day", () => {
  let saved: Partial<Saved> = {};
  const book = new Collection({}, (data) => { saved = JSON.parse(JSON.stringify(data)); });
  assert.equal(book.days, undefined);
  book.finishDay("2027-01-05", 0.8);
  book.finishDay("2027-01-06", 0.93);
  book.finishDay("2027-01-07", 0.6);
  assert.deepEqual(new Collection(saved).days, { count: 3, best: 0.93, date: "2027-01-06" });
  assert.equal(new Collection({ days: { count: 1, best: 4, date: "x" } }).days, undefined);
});

test("crowds follow the clock, and the first and last trains are announced", () => {
  assert.ok(busyAt(0) < 0.2 && busyAt(5.2) < USUAL / 2 && busyAt(8) === 1 && busyAt(18) === 1 && busyAt(24) < 0.2);
  for (let hour = 0; hour <= 24; hour += 0.1) assert.ok(busyAt(hour) >= 0.1 && busyAt(hour) <= 1);
  assert.ok(waiting() === 1 && Math.abs(waiting(1) - PACKED) < 1e-9 && waiting(0.2) < 0.4);
  assert.ok(isLate(23.5) && isLate(2) && isLate(6) && !isLate(8) && !isLate(21.25));
  assert.equal([...Array(1000).keys()].filter((i) => isAbout(i, 1)).length, 1000);
  assert.ok(Math.abs([...Array(1000).keys()].filter((i) => isAbout(i, 0.3)).length - 300) < 10);
  const sim = new Sim(undefined, { route: "hoshimi", train: "local", short: false });
  assert.match(createAnnouncements(sim, "first").boarding(0).speech, /^おはようございます。.*始発電車です。$/);
  assert.match(createAnnouncements(sim, "last").boarding(0).speech, /最終電車です/);
  assert.match(createAnnouncements(sim, "last").next(2).speech, /ゆきみせんの、本日の運転は終了しました。$/);
  assert.match(createAnnouncements(sim).next(2).speech, /ゆきみせんは、お乗り換えです。$/);
  assert.doesNotMatch(createAnnouncements(sim).boarding(0).speech, /おはよう|最終|始発/);
});

test("a journey that starts at the passing loop can leave without a long wait", () => {
  for (const [route, from] of [["yukimi", 3], ["yukimi", 2], ["shiokaze", 4], ["shiokaze", 3]] as const) for (let seed = 1; seed <= 6; seed++) {
    const sim = new Sim(undefined, { route, from, train: "local", short: false }, createPlan(new Sim(undefined, { route, from, short: false }).service, seed, false));
    const pilot = new Autopilot();
    let stood = 0;
    for (let i = 0; i < 60 * 300 && !sim.finished; i++) {
      pilot.step(sim, 1 / 60);
      sim.step(1 / 60);
      if (sim.velocity === 0 && sim.boarded) stood += 1 / 60;
    }
    assert.ok(stood < 60, `${route} from ${from}: stood still for ${stood} s`);
  }
});
