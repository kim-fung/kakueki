# kakueki 各駅

**Drive the local train through a small slice of Tokyo.**<br>
**東京の小さな路線で、各駅停車を運転しよう。**

### [▶ Play in your browser ブラウザで遊ぶ](https://kim-fung.github.io/kakueki/)

![Driving through a rainy, neon-lit Tokyo street at night](public/rainy-night.jpg)

kakueki is a short train simulator that runs in the browser. Close the doors, follow the signals, and bring the train to rest exactly at the platform marker. A short trip takes about six minutes and the full line about fourteen.

kakueki（各駅）は、ブラウザで遊べる短編の電車運転シミュレーターです。ドアを閉め、信号に従い、停止位置にぴったり電車を止めましょう。短区間は約6分、全区間は約14分です。

| Over the river 川を渡る | Station stop 駅に到着 |
|---|---|
| ![Crossing a steel river bridge at sunset](public/bridge.jpg) | ![Pulling into Kawabata station](public/station.jpg) |

## Where the name comes from 名前の由来

**kakueki** (各駅, "kah-koo-eh-kee") means "each station". It is short for **kakueki teisha** (各駅停車), the words shown on Japanese trains that stop everywhere along the line:

| Japanese | Reading | Meaning |
|---|---|---|
| 各 | kaku | each |
| 駅 | eki | station |
| 停車 | teisha | stopping (of a train or vehicle) |

In English it would simply be "the local". It is the slowest train on the line, and the one where stopping well matters most, which is what this game is about.

「各駅」は「各駅停車」を短くした言葉です。すべての駅に止まる、いちばん身近な電車。一駅ずつ丁寧に止まることが、このゲームのテーマです。

The railway is fictional, and most of its names look up at the night sky:

- **Hoshimi Line** 星見線: "stargazing"
- **Hoshimachi** 星町: "star town"
- **Kawabata** 川端: "riverside"
- **Tsukimidai** 月見台: "moon-viewing heights"
- **Hotarugaoka** 蛍ヶ丘: "firefly hill"
- **Subarudai** 昴台: "Pleiades heights"
- **Mikazukibashi** 三日月橋: "crescent moon bridge"
- **Gingakoen** 銀河公園: "galaxy park"
- **Shin-Hoshimi** 新星見: "new Hoshimi"

### The games behind it ゲームの原点

Train driving is a game genre of its own in Japan. Its best-known series, *Densha de GO!* (電車でGO!), began in Taito's arcades in 1996 and made a challenge out of keeping to the timetable and stopping on the mark. kakueki is a small, independent tribute to that idea.

日本には、電車の運転を楽しむゲームの文化があります。代表作『電車でGO!』は、1996年にタイトーのアーケードゲームとして始まりました。kakuekiは、その楽しさに敬意を込めた、小さな個人制作のゲームです。

kakueki is not affiliated with Taito, Square Enix or any railway company. All of its scenery, sounds and announcements are original.

## Features 特徴

- **A line across the city 路線:** eight stations, two river bridges, a hillside tunnel and a quiet suburb.
- **Working signals 信号:** a train runs ahead of you. Slow to 45 km/h after a yellow signal and stop before a red one, or lose 50 points.
- **Four trains 車両:** the all-stops local (各駅停車), the express (急行) that skips stations, a vintage two-car set (旧型電車) with slow brakes, and a heavy night train (寝台特急) pulled by an engine. Each drives and sounds different.
- **Two driving styles 運転モード:** Relaxed (のんびり) shows how hard to brake. Expert (本格) hides the hints and tightens the timetable and stopping distance.
- **Time and weather 時間と天気:** start at sunrise (朝焼け), in daylight (昼), at sunset (夕暮れ) or at night (夜), in clear weather, rain, snow or fog. The sky changes as you drive, so a sunset journey ends under the stars.
- **A city that is busy 街のにぎわい:** passengers get on and off, people cross town under umbrellas, and Hotarugaoka holds a summer festival (夏祭り) with lanterns, food stalls and fireworks on clear evenings.
- **Japanese announcements 車内放送:** spoken in Japanese, with captions in Japanese and English.
- **Surprises 出来事:** other trains run differently every time, and you may meet track work, a held train or a crowded platform.
- **Today's challenge 本日の運転:** one trip a day, the same for everyone, with a result you can share.
- **Scoring 採点:** each stop is marked on accuracy, punctuality and smoothness, and you can see where you lost points.
- **Everything made in code すべてコードで生成:** there are no model, image or sound files in the game.

## How to play 遊び方

1. Close the doors once everyone is aboard.
2. Add power to set off, then ease off and brake.
3. Stop just before the yellow **3** marker, with the distance near 0.
4. Open the doors.

| Key | Action |
|---|---|
| ↑ / W | More power, or release the brake |
| ↓ / S | Less power, or brake harder |
| N | Neutral |
| X | Emergency brake |
| D | Doors |
| C | Camera: cab, behind, front, side, trackside, passenger window or above |
| H | Horn |
| M | Mute |
| P / Esc | Pause |

There are on-screen buttons for touch.

In rain and snow, P4, B4 and B5 make the wheels slip, so B3 is the strongest safe brake.

**Graphics:** the game starts on High and lowers itself if it runs slowly. You can also choose a setting on the start or pause screen.

**No voice?** Announcements use your device's Japanese voice. Without one you still get the captions. On Windows, add Japanese under **Settings > Time & language > Speech**.

## Run it yourself 開発

You need a current version of [Node.js](https://nodejs.org/).

```
git clone https://github.com/kim-fung/kakueki.git
cd kakueki
npm install
npm run dev
```

`npm test` drives every service automatically to check the rules, and `npm run build` makes a production build in `dist`. Pushing to `main` publishes the game to GitHub Pages.

Built with [Three.js](https://threejs.org/) (WebGL), TypeScript and Vite.

- `src/track.ts`: route, stations, curves, signals and speed limits
- `src/sim.ts`: train handling, doors, timetable and scoring
- `src/service.ts` and `src/fleet.ts`: what can be driven, and how other trains behave
- `src/autopilot.ts`: the self-driving logic used by the tests
- `src/world.ts`: puts a line together from `railway.ts` (track, signals, stations), `town.ts` (streets, buildings) `terrain.ts` (rivers, hills, tunnels) and `life.ts` (people, the festival)
- `src/site.ts`, `src/layout.ts` and `src/kit.ts`: placing objects beside the track, and shared materials
- `src/models.ts` and `src/textures.ts`: shapes and surfaces
- `src/atmosphere.ts`: sky, sunlight, weather and graphics quality
- `src/train.ts`: how the trains and their cabs look
- `src/audio.ts` and `src/announcer.ts`: sounds and announcements
- `src/main.ts`: camera, controls and display

## Licence ライセンス

[MIT](LICENSE) © 2026 Kim Fung
