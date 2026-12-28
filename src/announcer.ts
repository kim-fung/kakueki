import type { Sim } from "./sim.ts";

export interface Announcement {
  /** Text for the voice. Station names are in kana so they are never misread. */
  speech: string;
  japanese: string;
  english: string;
}

/** What the announcer says on one particular service. */
export function createAnnouncements({ route, train, stops }: Sim) {
  const { stations, name, kanji: lineKanji, kana: lineKana } = route.data;
  const isTerminus = (station: number) => station === stops[stops.length - 1];
  const announcement = (template: string, station: number, english: string): Announcement => {
    const fill = (station: string, line: string, service: string) =>
      template.replaceAll("{name}", station).replaceAll("{line}", line).replaceAll("{service}", service);
    const { kana, kanji } = stations[station];
    return { speech: fill(kana, lineKana, train.kana), japanese: fill(kanji, lineKanji, train.kanji), english };
  };
  return {
    boarding: (station: number) => announcement(
      "{name}、{name}です。この電車は、{line}、{service}です。", station,
      `This is ${stations[station].name}. ${name} ${train.name.toLowerCase()} service.`,
    ),
    doorsClosing: (station: number) => announcement(
      "ドアを閉めます。ご注意ください。", station, "The doors are closing. Please take care.",
    ),
    next: (station: number) => announcement(
      isTerminus(station) ? "次は、{name}、{name}。この電車の終点です。" : "次は、{name}、{name}です。", station,
      `Next stop, ${stations[station].name}${isTerminus(station) ? ", where this train terminates" : ""}.`,
    ),
    approaching: (station: number) => announcement(
      "まもなく、{name}です。左側のドアが開きます。", station,
      `Arriving soon at ${stations[station].name}. Doors open on the left.`,
    ),
    arrived: (station: number) => announcement(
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

  constructor() {
    this.pickVoice();
    // Voices often load after the page does.
    this.synth?.addEventListener?.("voiceschanged", () => this.pickVoice());
  }

  private pickVoice() {
    const voices = (this.synth?.getVoices() ?? []).filter((v) => /^ja\b/i.test(v.lang.replace("_", "-")));
    this.voice = voices.find((v) => /natural/i.test(v.name)) ?? voices.find((v) => v.localService) ?? voices[0];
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
