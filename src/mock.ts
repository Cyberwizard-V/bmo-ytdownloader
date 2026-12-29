import type { Backend } from "./backend";
import type { ConvertUpdate, DownloadUpdate, EngineProgress, Pack, Settings } from "./types";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const downloads = new Set<(u: DownloadUpdate) => void>();
const engines = new Set<(p: EngineProgress) => void>();
const converts = new Set<(u: ConvertUpdate) => void>();
const droppers = new Set<(p: string[]) => void>();
const cancelled = new Set<string>();
const settingsHandlers = new Set<(s: Settings) => void>();
let settings: Settings = {
  dir: "C:\\Users\\you\\Downloads", kind: "video", res: 1080, audio: "mp3", quick: false, speed_limit: 0, parallel: 3,
  playlist_folder: true, check_updates: true, boot_animation: true, agents: false, christmas: true, sound: true, sound_kind: "pop", ui_sounds: true, volume: 60,
};
let problems = `

2026-12-25 10:12 UTC, BMO 0.3.3, Looking up a link, 3 times
  YouTube wants proof that this network isn't a bot. If you use a VPN, turn it off, or try again later.
  YouTube, single video, exit code 1, after 4 s
  ERROR: [youtube] <video>: Sign in to confirm you're not a bot.

2026-12-25 09:40 UTC, BMO 0.3.3, Converting to mp4
  BMO can't read this file. It may be damaged.
  From .avi (avi, video mpeg4, audio mp3), failed while converting at 34%
  <path>: Invalid data found when processing input
  Exit code 1`;
let blockedUntil: number | null = null;
const params = new URLSearchParams(location.search);

const cover =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#27506b"/><stop offset=".6" stop-color="#d98d6a"/><stop offset="1" stop-color="#40283a"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><circle cx="430" cy="190" r="46" fill="#ffe0b0"/><path d="M0 270 140 170 260 260 380 200 640 300V360H0Z" fill="#1c2233"/></svg>`,
  );

const packers = new Set<(p: { id: string; percent: number }) => void>();
const fakeSounds = (pack: string, groups: Record<string, string[]>) =>
  Object.entries(groups).flatMap(([category, names], g) =>
    names.map((name, n) => ({
      path: `C:\\Users\\you\\Music\\BMO sounds\\${pack}\\${category}\\${name}.wav`, name, category, seconds: 0.4 + ((g * 7 + n * 5) % 23) / 5,
      shape: Array.from({ length: 28 }, (_, i) => Math.round(255 * Math.abs(Math.sin(i * (0.4 + ((n * 3 + g) % 7) / 9))) * (1 - i / (22 + ((n * 5) % 14))) ** 2)),
    })));
const packs: (Pack & { inside: Pack["sounds"] })[] = [
  { id: "memes", title: "Technically Funny", kind: "Memes and comedy", about: "Boings, fails, cats and silly voices", count: 66, bytes: 20_607_677, look: null, sounds: [], inside: fakeSounds("Technically Funny", {
    "Animals and bodies": ["Angry dog", "Burp", "Hungry cat", "Snore", "Tiny meow", "Trevor the cat"],
    Cartoon: ["Boing, short", "Boioioing", "Bonk", "Falling down the stairs", "Slide whistle down", "Slide whistle up", "Squeaky pop"],
    Punchlines: ["Ba dum tss", "Cheap fanfare", "Dramatic braam", "Drum roll", "Party horn fail", "Wah wah wah"],
  }) },
  { id: "editing", title: "Fix It in Post", kind: "Video editing", about: "Whooshes, booms, risers and pops", count: 62, bytes: 18_129_155, look: null, sounds: [], inside: fakeSounds("Fix It in Post", { Risers: ["Riser, short", "Riser, 2 s"], Whooshes: ["Swish", "Whoosh, fast and hard", "Space swoosh"] }) },
  { id: "games", title: "Skill Issue", kind: "Games and streams", about: "Coins, wins, lasers and an announcer", count: 64, bytes: 12_064_859, look: null, sounds: [], inside: fakeSounds("Skill Issue", { Announcer: ["Fight!", "Flawless victory"], "Coins and pickups": ["Coin", "Poker chips"] }) },
  { id: "glorbi", title: "Glorbipack", kind: "Inspired by GlorbiVT", about: "Adventures, memes, animals and horror", count: 76, bytes: 20_259_380, look: null, sounds: [], inside: fakeSounds("Glorbipack", {
    "Adventure games": ["Creaky hinge", "Ghost train", "Portal", "Revive"], Memes: ["Deep boom with reverb", "Fart with reverb", "Meow meow", "Open up, it's the cops"], "Voices and reactions": ["Falling to doom", "Gasp", "Losing it"],
  }) },
];
/** A second of a falling tone as a WAV file. */
function tone(): ArrayBuffer {
  const rate = 8000;
  const data = new DataView(new ArrayBuffer(44 + rate * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); data.setUint32(4, 36 + rate * 2, true); text(8, "WAVEfmt "); data.setUint32(16, 16, true);
  data.setUint16(20, 1, true); data.setUint16(22, 1, true); data.setUint32(24, rate, true); data.setUint32(28, rate * 2, true);
  data.setUint16(32, 2, true); data.setUint16(34, 16, true); text(36, "data"); data.setUint32(40, rate * 2, true);
  for (let i = 0; i < rate; i++) data.setInt16(44 + i * 2, 9000 * Math.sin(i * 0.35 * (1 - i / rate / 2)) * (1 - i / rate), true);
  return data.buffer as ArrayBuffer;
}

const quality = (res: number, fps: number, mb: number) => ({ res, label: `${res}p`, fps, size: mb * 1e6 });

export const mock: Backend = {
  engineReady: async () => !params.has("setup"),
  installEngine: async () => {
    const tools = [["yt-dlp", 24e6], ["ffmpeg", 206e6], ["deno", 44e6]] as const;
    await Promise.all(
      tools.map(async ([name, total]) => {
        for (let received = 0; received < total; received += 4e6) {
          engines.forEach((h) => h({ name, received, total, phase: "downloading" }));
          await wait(80);
        }
        engines.forEach((h) => h({ name, received: 1, total: 1, phase: "done" }));
      }),
    );
  },
  updateEngine: async (force) => (force ? "The download engine is already up to date." : ""),
  engineVersion: async () => "2026.12.12",
  youtubeWait: async () => blockedUntil,
  youtubeTryNow: async () => { blockedUntil = null; },
  fetchInfo: async (url, playlist) => {
    await wait(900);
    blockedUntil = url.includes("bot") ? Date.now() + 5 * 60_000 : null;
    if (url.includes("bot")) throw "YouTube wants proof that this network isn't a bot. If you use a VPN, turn it off, or try again later.";
    if (url.includes("private")) throw "This video is private.";
    return {
      title: playlist ? "Field recordings, volume two" : "Crossing the high plateau in winter: a 400 km ski traverse",
      channel: "Northbound",
      thumbnail: cover,
      duration: playlist ? null : 1543,
      live: url.includes("live"),
      entries: playlist
        ? Array.from({ length: 14 }, (_, i) => ({
            title: ["Rain on a tin roof", "Harbour at five in the morning", "Wind through the pass", "Night train"][i % 4],
            duration: 180 + i * 47, thumbnail: cover, available: i !== 4,
          }))
        : null,
      qualities: playlist
        ? []
        : [quality(2160, 60, 2140), quality(1440, 60, 980), quality(1080, 60, 412), quality(720, 60, 231), quality(480, 30, 98), quality(360, 30, 61)],
      audio_size: playlist ? null : 25e6,
    };
  },
  startDownload: async (request) => {
    const update: DownloadUpdate = {
      id: request.id, title: null, thumbnail: null, state: "starting", percent: 0, speed: null, eta: null, item: null,
      items: null, path: null, size: null, skipped: 0, error: null, resumes: null,
    };
    const send = (patch: Partial<DownloadUpdate>) => {
      Object.assign(update, patch);
      downloads.forEach((h) => h({ ...update }));
    };
    void (async () => {
      send({});
      await wait(600);
      if (request.url.includes("refused")) {
        blockedUntil = Date.now() + 5 * 60_000;
        send({ state: "waiting", resumes: blockedUntil });
        while (blockedUntil && !cancelled.has(request.id)) await wait(100);
        send({ state: "starting", resumes: null });
      }
      if (!request.title) send({ title: "Crossing the high plateau in winter", thumbnail: cover });
      for (let percent = 0; percent <= 100; percent += 1.5) {
        if (cancelled.delete(request.id)) return send({ state: "cancelled", speed: null, eta: null });
        send({ state: "downloading", percent, speed: 18.4e6, eta: Math.round((100 - percent) / 10) });
        await wait(100);
      }
      send({ state: "processing", percent: 100, speed: null, eta: null });
      await wait(900);
      if (request.url.includes("fail")) return send({ state: "error", error: "Your disk is full." });
      send({ state: "done", path: `${request.dir}\\video.mp4`, size: 412e6 });
    })();
  },
  cancelDownload: async (id) => void cancelled.add(id),
  discardPartial: async () => {},
  openFile: async () => { throw "That file was moved or deleted."; },
  openLink: async () => {},
  problemReport: async () => { await wait(300); return `BMO 0.3.3 (installed), yt-dlp 2026.12.12, FFmpeg ok, Deno ok\nWindows 11 (26100), WebView2 143.0.3650.96\nSettings: 3 at once, full speed, quick download off, agents off${problems || "\n\nNo errors so far."}`; },
  sendReport: async () => true,
  clearProblems: async () => { problems = ""; },
  noteWindowProblem: async () => {},
  showInFolder: async () => {},
  onDownload: async (h) => { downloads.add(h); return () => downloads.delete(h); },
  onEngine: async (h) => { engines.add(h); return () => engines.delete(h); },
  getSettings: async () => ({ settings, saved: true, version: "0.3.3", exe: "C:\\Apps\\BMO.exe" }),
  saveSettings: async (next) => { settings = next; settingsHandlers.forEach((h) => h(next)); },
  onSettings: async (h) => { settingsHandlers.add(h); return () => settingsHandlers.delete(h); },
  sessionDownloads: async () => [],
  onAdded: async () => () => {},
  checkAppUpdate: async () => (params.has("update") ? { version: "9.9.9", notes: "" } : null),
  installAppUpdate: async () => { await wait(2000); throw "This is only a preview."; },
  onAppUpdate: async () => () => {},
  inspectFiles: async (paths) => {
    await wait(500);
    return paths.map((path, i) => {
      const name = path.split("\\").pop()!;
      const audio = /\.(mp3|wav|flac)$/i.test(name);
      const bad = name.endsWith(".txt");
      return { path, name, size: 8e6 * (i + 1), duration: bad ? null : 95 * (i + 1), video: !audio && !bad, audio: !bad, error: bad ? "BMO found no video or sound in this file." : null };
    });
  },
  startConvert: async ({ id, source, format }) => {
    const send = (u: Partial<ConvertUpdate>) => converts.forEach((h) => h({ id, state: "converting", percent: 0, eta: null, path: null, size: null, error: null, ...u }));
    void (async () => {
      send({ state: "queued" });
      await wait(500 + Math.random() * 1500);
      for (let percent = 0; percent <= 100; percent += 3) {
        if (cancelled.delete(id)) return send({ state: "cancelled" });
        send({ percent, eta: (100 - percent) / 20 });
        await wait(120);
      }
      send({ state: "done", percent: 100, path: source.replace(/\.\w+$/, `.${format}`), size: 5e6 });
    })();
  },
  onConvert: async (h) => { converts.add(h); return () => converts.delete(h); },
  handOver: (files) => droppers.forEach((h) => h([...files].map((f) => `C:\\Files\\${f.name}`))),
  onDropped: async (h) => { droppers.add(h); return () => droppers.delete(h); },
  soundPacks: async () => packs.map(({ inside, ...pack }) => ({ ...pack, count: inside.length })),
  installPack: async (id) => {
    for (let percent = 0; percent <= 100; percent += 4) {
      packers.forEach((h) => h({ id, percent }));
      await wait(50);
    }
    if (params.has("offline")) throw "Couldn't download the sounds. Check your connection and try again.";
    const pack = packs.find((p) => p.id === id)!;
    // With ?partial some sounds are missing after the first time.
    pack.sounds = params.has("partial") && !pack.sounds.length ? pack.inside.slice(0, 3) : pack.inside;
  },
  onPack: async (h) => { packers.add(h); return () => packers.delete(h); },
  makePack: async (name, paths, look) => {
    const added = fakeSounds(`${name} ${Date.now()}`, { "": paths.map((p) => p.split("\\").pop()!.replace(/\.\w+$/, "")) });
    const known = packs.find((p) => p.title === name);
    if (known) known.sounds = known.sounds.concat(added);
    else packs.push({ id: null, title: name, kind: "Your own pack", about: "From sounds on your PC", count: added.length, bytes: 0, look, sounds: added, inside: added });
    return { title: name, count: added.length, skipped: 0 };
  },
  stylePack: async (title, look) => { packs.find((p) => p.title === title)!.look = look; },
  offerPack: async (...offer) => { (window as unknown as { offered?: string[] }).offered = offer; },
  removePack: async (title) => {
    if (params.has("locked")) throw 'Another program still uses "Coin", probably your editor. Close it and remove the pack again.';
    const at = packs.findIndex((p) => p.title === title);
    if (packs[at].id) packs[at].sounds = [];
    else packs.splice(at, 1);
  },
  openSounds: async () => {},
  readSound: async () => tone(),
  dragSound: async (path) => { (window as unknown as { dragged?: string }).dragged = path; await wait(100); },
  pickSounds: async () => ["bruh moment.mp3", "my laugh.wav", "airhorn.ogg"].map((n) => `C:\\Sounds\\${n}`),
  pickFiles: async () => ["Holiday 2026.mp4", "Drone over the lake.mov", "Interview take 3.mkv", "Voice memo.wav", "Old song.mp3", "notes.txt"].map((n) => `C:\\Users\\you\\Videos\\${n}`),
  copy: async () => {},
  pickDir: async () => "D:\\Videos",
  readClipboard: async () => "https://www.youtube.com/watch?v=abc123&list=PL42",
  minimize: async () => {},
  toggleMaximize: async () => {},
  close: async () => {},
  quit: async () => {},
  onClose: async () => () => {},
};
