import * as THREE from "three";
import { figureGeometry } from "./figures.ts";
import { block, merge, paint, weld } from "./models.ts";
import { seeded } from "./service.ts";

/** Somewhere to sit or stand in a car. */
export interface Place {
  x: number;
  z: number;
  /** Which way someone here faces, turning left from the front of the train. */
  turn: number;
  sitting: boolean;
}

/** Everything needed to fill a car with people who move. */
export interface Room {
  places: Place[];
  /** Middle of each doorway along the car. */
  doors: number[];
  floor: number;
  /** Seats in rows, rather than benches along the sides. */
  rows: boolean;
  /** The part of the car that whoever is watching sees best. */
  focus: number;
  /** Where the straps hang. */
  straps: [x: number, y: number, z: number][];
}

/** What the train is doing, as felt by those on board. */
export interface Motion {
  /** Whether the doors are open wide enough to walk through. */
  open: boolean;
  /** The next stop is close enough to get ready for. */
  soon: boolean;
  /** This is as far as the train goes. */
  last: boolean;
  /** Where the platform is, or will be at the next stop: -1 for the left and 1 for the right. */
  side: -1 | 1;
  /** Push to the right and to the back, in m/s². */
  aside: number;
  back: number;
  /** Metres a second. */
  speed: number;
}

/** Most people who can be in one car at once. */
export const MOST = 36;
const WALK = 1.15;
/** How far to the side of the car's middle the doorway is, and a spot on the platform that is out of sight. */
const [DOOR, OUTSIDE] = [1.4, 2.7];
/** Share of the people in a car who get off at each stop. */
const LEAVING = 0.3;

type Stage = "away" | "settled" | "rising" | "waiting" | "leaving" | "arriving";
interface Person {
  stage: Stage;
  place?: Place;
  x: number;
  z: number;
  turn: number;
  /** From 0 when sitting to 1 when standing. */
  up: number;
  path: [x: number, z: number][];
  /** Seconds until they do what they are about to. */
  delay: number;
  door: number;
  walked: number;
  /** Which way their head points, and where it is moving to. */
  yaw: number;
  nod: number;
  aim: { yaw: number; nod: number };
  bored: number;
  habit: "phone" | "doze" | "look";
}

const near = (from: number, to: number, step: number) => from + THREE.MathUtils.clamp(to - from, -step, step);
const turnTo = (from: number, to: number, share: number) => from + (THREE.MathUtils.euclideanModulo(to - from + Math.PI, Math.PI * 2) - Math.PI) * share;

/** Decides who is in the car, where they sit or stand, and when they come and go. */
export class Passengers {
  readonly people: Person[];
  /** How far everyone is being pushed, which swings back and forth before it settles. */
  readonly sway = { x: 0, z: 0 };
  private pull = { x: 0, z: 0 };
  private room: Room;
  private random: () => number;
  private readers: boolean[];
  private busy = 0.6;
  private ready = false;
  private wasOpen = false;
  private time = 0;
  /** The side everyone gets on and off by. */
  private side: Motion["side"] = -1;

  constructor(room: Room, readers: boolean[] = [], seed = 1) {
    this.room = room;
    this.readers = readers;
    this.random = seeded(seed);
    this.people = Array.from({ length: Math.min(MOST, room.places.length) }, () => this.absent());
    this.reset(this.busy, seed);
  }

  private absent(): Person {
    return { stage: "away", x: this.side * OUTSIDE, z: 0, turn: 0, up: 1, path: [], delay: 0, door: 0, walked: 0, yaw: 0, nod: 0, aim: { yaw: 0, nod: 0 }, bored: 0, habit: "look" };
  }

  /** Starts a new trip with some of the places taken. */
  reset(busy: number, seed: number) {
    this.random = seeded(seed ^ 0x7a11);
    this.busy = busy;
    this.ready = this.wasOpen = false;
    this.people.forEach((person, i) => {
      Object.assign(person, this.absent());
      person.habit = this.readers[i] ? "phone" : this.random() < 0.22 ? "doze" : "look";
    });
    this.wanted(0.75).forEach((person) => {
      const place = this.freePlace();
      if (place) Object.assign(person, { stage: "settled", place, x: place.x, z: place.z, turn: place.turn, up: place.sitting ? 0 : 1, bored: this.random() * 4 });
    });
  }

  /** How many people are in the car, without those on their way out. */
  get aboard() {
    return this.people.filter((p) => p.stage !== "away" && p.stage !== "leaving").length;
  }

  /** Some of those who are away, enough to fill the car to a share of how busy it usually is. */
  private wanted(share: number) {
    const count = Math.round(this.people.length * this.busy * share) - this.aboard;
    return this.people.filter((p) => p.stage === "away").map((person) => ({ person, order: this.random() }))
      .sort((a, b) => a.order - b.order).slice(0, Math.max(count, 0)).map(({ person }) => person);
  }

  /** People sit down if they can, more often where they can be seen. */
  private freePlace() {
    const free = this.room.places.filter((place) => !this.people.some((p) => p.place === place));
    const seats = free.filter((p) => p.sitting);
    const list = seats.length > 2 && this.random() < 0.85 ? seats : free;
    const [a, b] = [0, 1].map(() => list[Math.floor(this.random() * list.length)]);
    return a && Math.abs(a.z - this.room.focus) < Math.abs(b.z - this.room.focus) ? a : b;
  }

  private nearestDoor(z: number) {
    return this.room.doors.reduce((best, door) => (Math.abs(door - z) < Math.abs(best - z) ? door : best), this.room.doors[0]);
  }

  /** The way from a place to the middle of the car, clear of the seats around it. */
  private stepOut({ x, z, sitting }: Place): [number, number] {
    if (!sitting) return [x * 0.6, z];
    return this.room.rows ? [0, z - 0.2] : [x * 0.42, z];
  }

  private rise(person: Person, delay: number) {
    const door = this.nearestDoor(person.z);
    // They line up on both sides of the doorway, those behind a little further in
    const queue = this.people.filter((p) => p.door === door && ["rising", "waiting"].includes(p.stage)).length;
    const [x, z] = [this.side * (0.78 - Math.floor(queue / 2) * 0.42), door + (queue % 2 ? -0.24 : 0.24)];
    const out = this.stepOut(person.place!);
    Object.assign(person, { stage: "rising", delay, door, path: [out, [this.room.rows ? 0 : out[0] * 0.5, z], [x, z]] });
  }

  private leave(person: Person, delay: number) {
    Object.assign(person, { stage: "leaving", delay, path: [...person.path, [this.side * DOOR, person.door], [this.side * OUTSIDE, person.door + (this.random() - 0.5)]] });
  }

  private arrive(person: Person, delay: number) {
    const place = this.freePlace();
    if (!place) return;
    const door = this.nearestDoor(place.z);
    const out = this.stepOut(place);
    Object.assign(person, {
      stage: "arriving", delay, place, door, x: this.side * OUTSIDE, z: door + (this.random() - 0.5) * 0.6, turn: (this.side * Math.PI) / 2, up: 1, yaw: 0, nod: 0,
      path: [[this.side * DOOR, door], [this.side * 0.5, door], [this.room.rows ? 0 : out[0] * 0.5, door], out, [place.x, place.z]],
    });
  }

  update(dt: number, motion: Motion) {
    if (!dt) return;
    this.time += dt;
    this.swing(dt, motion);
    if (motion.soon && !this.ready && !motion.open) {
      this.ready = true;
      this.side = motion.side;
      for (const person of this.people) if (person.stage === "settled") {
        // Everyone looks up at the screens for a moment
        if (this.random() < 0.5) Object.assign(person, { aim: { yaw: (this.random() - 0.5) * 0.9, nod: 0.24 }, bored: 1.5 + this.random() * 2.5 });
        if (this.random() < LEAVING) this.rise(person, this.random() * 9);
      }
    }
    if (motion.open !== this.wasOpen) {
      this.wasOpen = motion.open;
      if (motion.open) {
        this.side = motion.side;
        this.opened(motion.last);
      }
      else this.shut();
    }
    for (const person of this.people) this.move(person, dt);
  }

  private opened(last: boolean) {
    let turn = 0;
    for (const person of this.people) if (person.stage === "waiting" || person.stage === "rising") this.leave(person, 0.2 + turn++ * 0.35);
    if (last) {
      for (const person of this.people) if (person.stage === "settled") {
        this.rise(person, 0);
        this.leave(person, 0.5 + this.random() * 5);
      }
      return;
    }
    // Others wait on the platform until those getting off are clear
    this.wanted(0.7 + this.random() * 0.3).forEach((person, i, all) => this.arrive(person, 1.6 + Math.min(turn, 6) * 0.3 + (i / all.length) * 2.6));
  }

  /** Anyone still on the platform has missed it, and anyone still on board stays for another stop. */
  private shut() {
    this.ready = false;
    for (const person of this.people) {
      if (person.x * this.side > DOOR - 0.15) Object.assign(person, { stage: "away", place: undefined, path: [] });
      else if (person.stage === "leaving") Object.assign(person, { stage: "arriving", path: [this.stepOut(person.place!), [person.place!.x, person.place!.z]] });
    }
  }

  private move(person: Person, dt: number) {
    if (person.stage === "away") return;
    this.look(person, dt);
    if (person.delay > 0) {
      person.delay -= dt;
      return;
    }
    const [next] = person.path;
    if (next) {
      person.up = near(person.up, 1, dt / 0.8);
      if (person.up < 0.55) return;
      const [dx, dz] = [next[0] - person.x, next[1] - person.z];
      const gap = Math.hypot(dx, dz);
      const step = Math.min(WALK * dt, gap);
      const sittingDown = person.stage === "arriving" && person.path.length === 1 && person.place!.sitting;
      if (gap > 0.001) {
        person.x += (dx / gap) * step;
        person.z += (dz / gap) * step;
        // Turning round to sit down happens on the way to the seat
        person.turn = turnTo(person.turn, sittingDown ? person.place!.turn : Math.atan2(-dx, -dz), 1 - Math.exp(-dt * 7));
        person.walked += step;
      }
      if (gap - step > 0.02) return;
      person.path.shift();
      if (person.path.length) return;
      person.walked = 0;
      if (person.stage === "leaving") Object.assign(person, { stage: "away", place: undefined });
      else if (person.stage === "rising") person.stage = "waiting";
      else if (person.stage === "arriving") Object.assign(person, { stage: "settled", bored: 1 + this.random() * 3 });
      return;
    }
    if (person.stage === "waiting") person.turn = turnTo(person.turn, (-this.side * Math.PI) / 2, 1 - Math.exp(-dt * 5));
    if (person.stage !== "settled") return;
    const { turn, sitting } = person.place!;
    person.turn = turnTo(person.turn, turn, 1 - Math.exp(-dt * 6));
    if (sitting) person.up = near(person.up, 0, dt / 0.9);
  }

  /** People read, doze off, and look around now and then. */
  private look(person: Person, dt: number) {
    const { random } = this;
    const between = (lo: number, hi: number) => lo + random() * (hi - lo);
    const settled = person.stage === "settled";
    person.bored -= dt;
    if (!settled) person.aim = { yaw: 0, nod: person.habit === "phone" ? -0.1 : 0 };
    else if (person.bored <= 0) {
      const glance = random();
      if (person.habit === "phone") [person.aim, person.bored] = glance < 0.68 ? [{ yaw: between(-0.08, 0.08), nod: between(-0.5, -0.36) }, between(4, 11)] : [{ yaw: between(-0.8, 0.8), nod: between(-0.05, 0.12) }, between(1, 2.6)];
      else if (person.habit === "doze") [person.aim, person.bored] = glance < 0.8 ? [{ yaw: between(-0.2, 0.2), nod: between(-0.62, -0.4) }, between(5, 12)] : [{ yaw: between(-0.3, 0.3), nod: 0 }, between(0.8, 2)];
      else [person.aim, person.bored] = [{ yaw: between(-1, 1), nod: between(-0.16, 0.14) }, between(1.6, 6)];
    }
    // Heads drop slowly when dozing off, and turn briskly otherwise
    const ease = 1 - Math.exp(-dt * (settled && person.habit === "doze" && person.aim.nod < person.nod ? 0.7 : 4.5));
    person.yaw += (person.aim.yaw - person.yaw) * ease;
    person.nod += (person.aim.nod - person.nod) * ease;
  }

  /** Bodies follow the train like weights on springs. */
  private swing(dt: number, { aside, back, speed }: Motion) {
    const { sway, pull, time } = this;
    const shake = Math.min(speed / 18, 1) * 0.16;
    const push = { x: aside + Math.sin(time * 3.1) * shake + Math.sin(time * 7.3) * shake * 0.4, z: back + Math.sin(time * 2.3) * shake * 0.5 };
    for (const axis of ["x", "z"] as const) {
      const target = THREE.MathUtils.clamp(push[axis], -1.8, 1.8) * 0.045;
      // Short steps keep the spring steady when pictures are far apart
      for (let left = Math.min(dt, 0.2); left > 0; left -= 0.02) {
        const step = Math.min(left, 0.02);
        pull[axis] += ((target - sway[axis]) * 14 - pull[axis] * 2.8) * step;
        sway[axis] += pull[axis] * step;
      }
    }
  }
}

/** One person who can both sit and stand, tagged for the shader. */
function bodyGeometry(index: number) {
  const pose = (sitting: boolean) => figureGeometry(seeded(index * 613 + 5), sitting, true);
  const [body, stood] = [pose(true), pose(false)];
  const { position } = stood.attributes;
  const tags = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const [x, y] = [position.getX(i), position.getY(i)];
    tags.set([THREE.MathUtils.smoothstep(y, 1.41, 1.5), y < 0.88 ? Math.sign(x) * (0.88 - y) : 0, index], i * 3);
  }
  body.setAttribute("stood", position);
  body.setAttribute("tag", new THREE.BufferAttribute(tags, 3));
  return body;
}

/** A strap hanging from its rail, which only swings. */
function strapGeometry([x, y, z]: [number, number, number]) {
  const strap = merge([
    block(0.012, 0.2, 0.025, x, y - 0.1, z, 0xb7bcc0), paint(new THREE.TorusGeometry(0.05, 0.009, 6, 16).rotateY(Math.PI / 2).translate(x, y - 0.25, z), 0xf5f3ea),
  ]);
  const { position } = strap.attributes;
  const tags = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) tags.set([y - position.getY(i), 0, -1], i * 3);
  strap.setAttribute("stood", position.clone());
  strap.setAttribute("tag", new THREE.BufferAttribute(tags, 3));
  return strap;
}

/** Everyone who might be in a car, and the straps they hold, as one shape. */
export function passengersGeometry(room: Room) {
  const count = Math.min(MOST, room.places.length);
  const people = Array.from({ length: count }, (_, i) => bodyGeometry(i));
  const all = merge([...people, ...room.straps.map(strapGeometry)]);
  // Darker towards the floor, like everything else in the car
  const { position, color, tag } = all.attributes;
  for (let i = 0; i < position.count; i++) {
    const shade = 0.46 + 0.46 * THREE.MathUtils.smoothstep(position.getY(i) + (tag.getZ(i) < 0 ? 0 : room.floor), room.floor, 2.9);
    color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade * 0.98, color.getZ(i) * shade * 0.92);
  }
  const shape = weld(all);
  // Where each person begins in the list of corners, and then the straps
  let at = 0;
  shape.userData.starts = [...people.map((p) => (at += p.attributes.position.count) - p.attributes.position.count), at];
  return shape;
}

/** The same shape for one train, which leaves out everyone who is away. */
export class Aboard {
  readonly shape = new THREE.BufferGeometry();
  private all: THREE.TypedArray;
  private starts: number[];
  private here: boolean[] = [];

  constructor(shape: THREE.BufferGeometry) {
    for (const [name, attribute] of Object.entries(shape.attributes)) this.shape.setAttribute(name, attribute);
    this.all = shape.index!.array;
    this.starts = shape.userData.starts;
    this.shape.setIndex(new THREE.BufferAttribute(this.all.slice(), 1));
  }

  show({ people }: Passengers) {
    const { here, starts, all } = this;
    if (people.length === here.length && people.every((p, i) => here[i] === (p.stage !== "away"))) return;
    this.here = people.map((p) => p.stage !== "away");
    const index = this.shape.index!;
    let count = 0;
    for (let i = 0; i < starts.length; i++) {
      if (i < people.length && !this.here[i]) continue;
      const part = all.subarray(starts[i], starts[i + 1]);
      index.array.set(part, count);
      count += part.length;
    }
    index.needsUpdate = true;
    this.shape.setDrawRange(0, count);
  }
}

/** Whether each of the people `passengersGeometry` makes is holding a phone. */
export const readersIn = (room: Room) => Array.from({ length: Math.min(MOST, room.places.length) }, (_, i) => {
  // The fifth and sixth choices made for a figure are its hair and whether it is reading
  const random = seeded(i * 613 + 5);
  for (let k = 0; k < 5; k++) random();
  return random() < 0.5;
});

/** Moves the people of one train. `color` is shared with the rest of the car, so they are lit alike. */
export class PassengerMaterial {
  readonly material: THREE.MeshBasicMaterial;
  private where = { value: new Float32Array(MOST * 4) };
  private how = { value: new Float32Array(MOST * 4) };
  private sway = { value: new THREE.Vector2() };

  constructor(color: THREE.Color, floor: number) {
    this.material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.material.color = color;
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { where: this.where, how: this.how, sway: this.sway });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>
          attribute vec3 stood;
          attribute vec3 tag; // How much a part turns with the head, how far it swings in a step, and whose it is
          uniform vec4 where[${MOST}]; // Along and across the car, which way they face, and how far they have stood up
          uniform vec4 how[${MOST}]; // Head turned and nodded, how far through a step, and whether they are here
          uniform vec2 sway;
          vec2 spin(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c + p.y * s, p.y * c - p.x * s); }`)
        .replace("#include <begin_vertex>", `
          vec3 transformed = position;
          if (tag.z < -0.5) transformed.xz += sway * tag.x * 1.5;
          else {
            int who = int(tag.z + 0.5);
            vec4 at = where[who];
            vec4 act = how[who];
            float up = at.w * at.w * (3.0 - 2.0 * at.w);
            transformed = mix(position, stood, up);
            vec3 neck = vec3(0.0, mix(1.05, 1.45, up), 0.0);
            vec3 head = transformed - neck;
            head.yz = spin(head.yz, -act.y);
            head.xz = spin(head.xz, act.x);
            transformed = mix(transformed, neck + head, tag.x);
            float swing = sin(act.z) * tag.y * 0.45 * up;
            transformed.z += swing;
            transformed.xz = spin(transformed.xz, at.z);
            // Those on their feet are thrown about more than those in a seat
            float grip = 0.8 + 0.4 * fract(float(who) * 0.37);
            transformed.xz += sway * grip * max(transformed.y - mix(0.45, 0.1, up), 0.0) * mix(0.45, 1.0, up);
            transformed += vec3(at.x, ${floor.toFixed(3)}, at.y);
            if (act.w < 0.5) transformed = vec3(0.0, -90.0, 0.0);
          }`);
    };
    this.material.customProgramCacheKey = () => `passengers-${floor}`;
  }

  show({ people, sway }: Passengers) {
    const [where, how] = [this.where.value, this.how.value];
    for (let i = 0, k = 0; i < people.length; i++, k += 4) {
      const p = people[i];
      where[k] = p.x;
      where[k + 1] = p.z;
      where[k + 2] = p.turn;
      where[k + 3] = p.up;
      how[k] = p.yaw;
      how[k + 1] = p.nod;
      how[k + 2] = p.walked * 4.6;
      how[k + 3] = p.stage === "away" ? 0 : 1;
    }
    this.sway.value.set(sway.x, sway.z);
  }
}
