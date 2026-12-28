import assert from "node:assert/strict";
import { test } from "node:test";
import { BOARDING_TIME, MIN_NOTCH, Sim, type SimEvent, type SimOptions } from "../src/sim.ts";
import { SIGNALS, STATIONS, TRAIN_LENGTH, trackAt } from "../src/track.ts";
import { DT, driveUntil } from "./driver.ts";

function run(sim: Sim, seconds: number) {
  for (let t = 0; t < seconds; t += DT) sim.step(DT);
}

function depart(sim: Sim) {
  run(sim, BOARDING_TIME + 0.1);
  sim.toggleDoors();
  assert.equal(sim.doorsOpen, false);
}

const services: SimOptions[] = [
  { expert: false, wet: false }, { expert: true, wet: false },
  { expert: false, wet: true }, { expert: true, wet: true },
];

for (const options of services) {
  test(`a careful driver scores well: ${JSON.stringify(options)}`, () => {
    const events: SimEvent[] = [];
    const sim = new Sim((e) => events.push(e), options);
    for (let i = 1; i < STATIONS.length; i++) {
      depart(sim);
      driveUntil(sim);
      sim.toggleDoors();
      assert.equal(sim.current, i);
    }
    run(sim, 6);
    assert.equal(sim.finished, true);
    assert.equal(events.some((e) => e.type === "red-passed"), false);
    for (const r of sim.results) {
      assert.ok(r.lateBy < 10, `late: ${JSON.stringify(r)}`);
      assert.ok(r.total >= 85, `score: ${JSON.stringify(r)}`);
    }
  });
}

test("the train ahead shows red behind it, then yellow", () => {
  const sim = new Sim();
  const seen = new Set<string>();
  for (let t = 0; t < 120; t += DT) {
    sim.step(DT);
    SIGNALS.forEach((from, i) => {
      const to = SIGNALS[i + 1] ?? Infinity;
      const tail = sim.leader.position - TRAIN_LENGTH;
      if (tail >= from && tail < to) {
        assert.equal(sim.aspect(i), "red");
        if (i > 0) assert.equal(sim.aspect(i - 1), "yellow");
      }
      seen.add(sim.aspect(i));
    });
  }
  assert.deepEqual([...seen].sort(), ["green", "red", "yellow"]);
});

test("passing a red signal stops the train before it reaches the one ahead", () => {
  for (const wet of [false, true]) {
    const events: string[] = [];
    const sim = new Sim((e) => events.push(e.type), { wet });
    depart(sim);
    sim.setNotch(3);
    for (let t = 0; t < 200 && !events.includes("red-passed"); t += DT) sim.step(DT);
    assert.ok(events.includes("red-passed"));
    assert.equal(sim.notch, MIN_NOTCH);
    sim.setNotch(4);
    assert.equal(sim.notch, MIN_NOTCH);
    while (sim.velocity > 0) {
      sim.step(DT);
      assert.ok(sim.leader.gone || sim.position < sim.leader.position - TRAIN_LENGTH);
    }
  }
});

test("full power slips on wet rails and pulls away more slowly", () => {
  const speeds = [3, 4].map((notch) => {
    const sim = new Sim(undefined, { wet: true });
    depart(sim);
    sim.setNotch(notch);
    run(sim, 8);
    assert.equal(sim.slipping, notch === 4);
    return sim.velocity;
  });
  assert.ok(speeds[0] > speeds[1]);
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
  for (let t = 0; t < 600 && !sim.finished; t += DT) {
    if (!sim.tripped) sim.setNotch(4);
    sim.step(DT);
  }
  assert.equal(sim.finished, true);
  assert.deepEqual(sim.results.map((r) => r.missed), [true, true]);
  assert.equal(sim.score, 0);
});

test("brakes never push the train backwards", () => {
  const sim = new Sim();
  depart(sim);
  const start = sim.position;
  sim.setNotch(-5);
  run(sim, 10);
  assert.equal(sim.position, start);
});

test("track is continuous and distance matches arc length", () => {
  for (let s = 0; s < 2700; s += 5) {
    const a = trackAt(s);
    const b = trackAt(s + 1);
    assert.ok(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 1) < 0.001);
  }
});
