import { connectionAt } from "./network.ts";
import type { Incident } from "./service.ts";
import type { Sim } from "./sim.ts";
import { routeOf } from "./track.ts";

export interface Announcement {
  /** Text for the voice. Station names are in kana so they are never misread. */
  speech: string;
  japanese: string;
  english: string;
}

/** What the announcer says on one particular service. `run` is for a train at a special time of day. */
export function createAnnouncements({ route, service, train, stops, opposing }: Sim, run?: "first" | "morning" | "last") {
  const { stations, name, kanji: lineKanji, kana: lineKana } = route.data;
  /** "Densha" is only for electric trains. */
  const vehicle = train.engine ? "列車" : "電車";
  const isTerminus = (station: number) => station === stops[stops.length - 1];
  const last = stations[stops[stops.length - 1]];
  const announcement = (template: string, station: number, english: string): Announcement => {
    const fill = (station: string, line: string, service: string) =>
      template.replaceAll("{name}", station).replaceAll("{line}", line).replaceAll("{service}", service);
    const { kana, kanji } = stations[station];
    return {
      speech: fill(kana, lineKana, train.kana).replace("{bound}", `${last.kana}ゆき`),
      japanese: fill(kanji, lineKanji, train.kanji).replace("{bound}", `${last.kanji}行き`), english,
    };
  };
  /** Adds the line you can change to at a station, if it goes any further. */
  const withTransfers = (station: number, said: Announcement): Announcement => {
    const connection = connectionAt(service.route, station, service.back);
    if (!connection) return said;
    const line = routeOf(connection).data;
    const change = (name: string) => (run === "last" ? `${name}の、本日の運転は終了しました。` : `${name}は、お乗り換えです。`);
    if (run === "last") return {
      speech: said.speech + change(line.kana), japanese: said.japanese + change(line.kanji),
      english: `${said.english} The ${line.name} has finished for today.`,
    };
    return {
      speech: said.speech + change(line.kana), japanese: said.japanese + change(line.kanji),
      english: `${said.english} Change here for the ${line.name}.`,
    };
  };
  return {
    boarding: (station: number) => {
      const [before, after, english] = run === "last"
        ? ["", `この${vehicle}が、本日の最終${vehicle}です。お乗り遅れのないよう、ご注意ください。`, " This is the last train today. Please don't miss it."]
        : run === "first" ? ["おはようございます。", `本日の始発${vehicle}です。`, " This is the first train of the day."]
        : [run === "morning" ? "おはようございます。" : "", "", ""];
      return announcement(
        `${before}{name}、{name}です。この${vehicle}は、{line}、{service}、{bound}です。${after}`, station,
        `${before ? "Good morning. " : ""}This is ${stations[station].name}. ${name} ${train.name.toLowerCase()} service to ${last.name}.${english}`,
      );
    },
    doorsClosing: (station: number) => announcement(
      "ドアを閉めます。ご注意ください。", station, "The doors are closing. Please take care.",
    ),
    next: (station: number) => withTransfers(station, announcement(
      isTerminus(station) ? `次は、{name}、{name}。この${vehicle}の終点です。` : "次は、{name}、{name}です。", station,
      `Next stop, ${stations[station].name}${isTerminus(station) ? ", where this train terminates" : ""}.`,
    )),
    incident: (kind: Incident["kind"], station: number) => announcement(...({
      held: opposing
        ? ["反対方向の電車が遅れているため、行き違いの駅でしばらく停車いたします。", station, "The train coming the other way is late. We will wait for it at the passing loop."]
        : ["前の電車との間隔を調整するため、速度を落として運転いたします。", station, "We are slowing down to keep our distance from the train ahead."],
      slow: ["この先、線路の工事のため、速度を落として運転いたします。", station, "We will be slowing down for track work ahead."],
      crowd: ["発車まで、しばらくお待ちください。", station, "We will be leaving shortly. Thank you for waiting."],
    } satisfies Record<Incident["kind"], [string, number, string]>)[kind]),
    approaching: (station: number) => {
      const [side, way] = route.doorSideAt(stations[station].stop) > 0 ? ["右側", "right"] : ["左側", "left"];
      return announcement(`まもなく、{name}です。${side}のドアが開きます。`, station, `Arriving soon at ${stations[station].name}. Doors open on the ${way}.`);
    },
    arrived: (station: number) => run === "last" && isTerminus(station) ? announcement(
      "{name}、終点です。本日もご乗車ありがとうございました。お気をつけて、お帰りください。", station,
      `${stations[station].name}, the last stop. Thank you for travelling with us today, and take care on your way home.`,
    ) : announcement(
      isTerminus(station) ? "{name}、終点です。ご乗車ありがとうございました。" : "{name}、{name}です。", station,
      isTerminus(station) ? `${stations[station].name}, the last stop. Thank you for travelling with us.` : `This is ${stations[station].name}.`,
    ),
  };
}

export class Announcer {
  private synth = "speechSynthesis" in window ? window.speechSynthesis : undefined;
  private voice?: SpeechSynthesisVoice;
  /** Kept so the browser does not discard an utterance before it finishes. */
  private current?: SpeechSynthesisUtterance;
  private muted = false;
  private unlocked = false;

  constructor() {
    this.pickVoice();
    // Voices often load after the page does.
    this.synth?.addEventListener?.("voiceschanged", () => this.pickVoice());
  }

  private pickVoice() {
    const voices = (this.synth?.getVoices() ?? []).filter((v) => /^ja\b/i.test(v.lang.replace("_", "-")));
    this.voice = voices.find((v) => /natural/i.test(v.name)) ?? voices.find((v) => v.localService) ?? voices[0];
  }

  /** Some phones only allow a voice that first spoke straight after a tap, so this says nothing at all. */
  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    this.synth?.speak(new SpeechSynthesisUtterance(""));
  }

  speak(text: string) {
    if (!this.synth || !this.voice || this.muted) return;
    this.synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = this.voice;
    utterance.lang = this.voice.lang;
    utterance.rate = 0.95;
    this.current = utterance;
    utterance.onend = () => {
      if (this.current === utterance) this.current = undefined;
    };
    this.synth.speak(utterance);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.synth?.cancel();
  }

  pause() {
    this.synth?.pause();
  }

  resume() {
    this.synth?.resume();
  }

  stop() {
    this.synth?.cancel();
  }
}
