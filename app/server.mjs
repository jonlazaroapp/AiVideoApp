// Local editor server for the AI Video App.
// Serves the UI and runs the pipeline (voice draft, Whisper, audio mix, Remotion render).
// Run: node app/server.mjs   →   http://localhost:4317
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createFacebook, loadEnv } from "./facebook.mjs";
import { createWorkflow, WORDS_PER_SEC } from "./workflow.mjs";
import { createYouTube } from "./youtube.mjs";
import { createBatches } from "./batch.mjs";

const APP = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(APP, "..");
const STUDIO = path.join(ROOT, "studio");
const AUDIO_SRC = path.join(STUDIO, "audio-src");
const OUTPUT = path.join(ROOT, "output");
const PROJECT = path.join(STUDIO, "project.json");
const VO_JSON = path.join(STUDIO, "src", "data", "vo.json");
loadEnv(path.join(APP, ".env"));
const PORT = Number(process.env.PORT || 4317);
const fb = createFacebook({ appDir: APP, outputDir: OUTPUT, port: PORT });
const yt = createYouTube({ appDir: APP, outputDir: OUTPUT, port: PORT });
const wf = createWorkflow({ root: ROOT, appDir: APP });

const SCENES = [
  { name: "Hook", desc: "TV clicks on, static" },
  { name: "The Store", desc: "Lola's sari-sari store at night" },
  { name: "Doorway", desc: "Green suit crosses the doorway" },
  { name: "Ceiling", desc: "Hands gripping the beam" },
  { name: "Lights Out", desc: "TV off — he's behind it" },
  { name: "Realization", desc: "Daylight, the gap behind the TV" },
  { name: "Outro", desc: "Reflection, then end card" },
];

const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".mp4": "video/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".aiff": "audio/aiff", ".m4a": "audio/mp4", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };

const readJSON = async (p, fallback) => { try { return JSON.parse(await fsp.readFile(p, "utf8")); } catch { return fallback; } };
const writeJSON = (p, v) => fsp.writeFile(p, JSON.stringify(v, null, 1) + "\n");
const safeName = (s) => path.basename(String(s)).replace(/[^\w.\- ]+/g, "_");

/* ---------- jobs ---------- */
const jobs = new Map();
const scriptJobs = new Map(); // project slug → id of its latest script-writing job
let autoScript = null;
let jobSeq = 0;

// Voice, captions, mixing, painting and rendering all write the studio's shared files (studio/project.json,
// src/data/vo.json, plan.json, public/mix.wav) and use the GPU, so only one job may do that at a time.
// Jobs wait here in the order they asked; script writing, transcription and uploads don't need to.
let studioTail = Promise.resolve();
function studioLock() {
  let release;
  const mine = new Promise((r) => (release = r));
  const ready = studioTail.then(() => release);
  studioTail = studioTail.then(() => mine);
  return ready;
}

// lockFrom: index of the first step that needs the studio (undefined = never). While waiting, job.waiting is true.
// job.done resolves when the job ends (either way); job.cancel() stops it before its next step.
function runJob(kind, steps, onError, { lockFrom } = {}) {
  const id = String(++jobSeq);
  const job = { id, kind, status: "running", log: "", progress: null, startedAt: Date.now() };
  let finish;
  Object.defineProperty(job, "done", { value: new Promise((r) => (finish = r)) });
  Object.defineProperty(job, "cancel", { value: () => { job.cancelled = true; } });
  jobs.set(id, job);
  (async () => {
    let release = null;
    try {
      for (const [i, step] of steps.entries()) {
        if (i === lockFrom) {
          job.waiting = true;
          if (i === 0) job.log += "Waiting for the studio (another video is being made)…\n";
          release = await studioLock();
          job.waiting = false;
        }
        if (job.cancelled) throw new Error("Cancelled");
        if (typeof step === "function") { await step(job); continue; }
        await new Promise((resolve, reject) => {
          job.log += `$ ${step.cmd} ${step.args.join(" ")}\n`;
          const p = spawn(step.cmd, step.args, { cwd: step.cwd || STUDIO, env: process.env });
          const onData = (d) => {
            const s = d.toString();
            job.log = (job.log + s).slice(-20000);
            const m = s.match(/Rendered (\d+)\/(\d+)/g);
            if (m) { const [a, b] = m[m.length - 1].match(/\d+/g).map(Number); job.progress = a / b; }
            const w = s.match(/(\d+)%\|/g);
            if (w) job.progress = Number(w[w.length - 1].match(/\d+/)[0]) / 100;
          };
          p.stdout.on("data", onData); p.stderr.on("data", onData);
          p.on("error", reject);
          p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${step.cmd} exited with ${code}`))));
        });
      }
      job.status = "done"; job.progress = 1;
    } catch (e) {
      job.status = "error"; job.log += `\nERROR: ${e.message}\n`;
      if (onError) await onError(e).catch(() => {});
    } finally {
      job.waiting = false;
      if (release) release();
    }
    job.endedAt = Date.now();
    finish(job);
  })();
  return job;
}

/* ---------- whisper with a clean percentage ---------- */
// Runs Whisper quietly (no FP16 warning, no segment dump) and keeps one "<label>… N%" line in the log.
function whisperStep(args, { from = 0, to = 1, label = "Transcribing", cwd } = {}) {
  return (job) => new Promise((resolve, reject) => {
    const status = (pct) => {
      const line = `${label}… ${pct}%\n`;
      job.log = job.log.replace(new RegExp(`${label}… \\d+%\\n$`), "") + line;
    };
    status(0);
    let errTail = "";
    const p = spawn("whisper", [...args, "--verbose", "False"], { cwd: cwd || STUDIO, env: { ...process.env, PYTHONWARNINGS: "ignore" } });
    const on = (d) => {
      const s = d.toString();
      const w = s.match(/(\d+)%\|/g);
      if (w) {
        const pct = Number(w[w.length - 1].match(/\d+/)[0]);
        job.progress = from + (pct / 100) * (to - from);
        status(pct);
      }
      const rest = s.split(/[\r\n]+/).filter((l) => l.trim() && !/\d+%\||FP16|warnings\.warn|frames\/s/.test(l)).join("\n");
      if (rest) errTail = (errTail + rest + "\n").slice(-2000);
    };
    p.stdout.on("data", on); p.stderr.on("data", on);
    p.on("error", reject);
    p.on("close", (c) => {
      if (c === 0) { status(100); return resolve(); }
      job.log += errTail; reject(new Error("Whisper failed"));
    });
  });
}

/* ---------- pipeline steps ---------- */
// After Whisper: merge split hyphen tokens, keep or auto-place the 5 scene anchors.
async function postTranscribe(job, whisperJson) {
  const d = await readJSON(whisperJson);
  const out = [];
  for (const seg of d.segments) for (const w of seg.words || []) {
    const t = { w: w.word.trim(), start: +w.start.toFixed(2), end: +w.end.toFixed(2) };
    if (t.w.startsWith("-") && out.length) { out[out.length - 1].w += t.w; out[out.length - 1].end = t.end; continue; }
    if (t.w) out.push(t);
  }
  const prev = await readJSON(VO_JSON, {});
  let anchors = prev.anchors;
  const valid = Array.isArray(anchors) && anchors.length === 5 && anchors.every((a, i) => a < out.length && (i === 0 || a > anchors[i - 1]));
  if (!valid || prev.words?.length !== out.length) anchors = autoAnchors(out);
  await writeJSON(VO_JSON, { words: out, anchors });
  job.log += `\nSaved ${out.length} words, scene anchors at words ${anchors.join(", ")}\n`;
}

function autoAnchors(words) {
  const end = words[words.length - 1].end;
  const cands = words.map((w, i) => i).filter((i) => i > 0 && /[.?!…]$/.test(words[i - 1].w));
  const pool = cands.length >= 5 ? cands : words.map((_, i) => i).slice(1);
  const picks = [];
  for (let k = 1; k <= 5; k++) {
    const target = (end * k) / 6;
    const free = pool.filter((i) => i > (picks[picks.length - 1] ?? 0) && i < words.length - (5 - k));
    const best = free.reduce((a, b) => (Math.abs(words[b].start - target) < Math.abs(words[a].start - target) ? b : a), free[0]);
    picks.push(best);
  }
  return picks;
}

/* ---------- podcasts: link → audio → transcript ---------- */
const PODCASTS = path.join(ROOT, "podcasts");
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36" };
const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const slugify = (s) => norm(s).replace(/\s+/g, "-").slice(0, 60) || "episode";
const decodeXml = (s) => String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();

async function getText(url) {
  const r = await fetch(url, { headers: UA, redirect: "follow" });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.text();
}
function parseFeed(xml) {
  const show = decodeXml((xml.match(/<channel>[\s\S]*?<title>([\s\S]*?)<\/title>/) || [])[1]);
  const items = [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map((m) => {
    const it = m[0];
    return {
      title: decodeXml((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1]),
      audio: decodeXml((it.match(/<enclosure[^>]*url="([^"]+)"/) || [])[1]),
      guid: decodeXml((it.match(/<guid[^>]*>([\s\S]*?)<\/guid>/) || [])[1]),
    };
  }).filter((i) => i.audio);
  return { show, items };
}
function matchEpisode(items, title) {
  const t = norm(title);
  return items.find((i) => norm(i.title) === t) || items.find((i) => norm(i.title).includes(t) || t.includes(norm(i.title)));
}
async function itunesFeed(showName) {
  const j = JSON.parse(await getText(`https://itunes.apple.com/search?media=podcast&limit=5&term=${encodeURIComponent(showName)}`));
  const hit = j.results.find((r) => norm(r.collectionName) === norm(showName)) || j.results[0];
  if (!hit?.feedUrl) throw new Error(`Couldn't find a public feed for "${showName}".`);
  return hit.feedUrl;
}

// Returns { kind: "audio", audio, title, show } or { kind: "ytdlp", url }
async function resolvePodcast(link, log) {
  const u = new URL(link);
  const host = u.hostname.replace(/^www\./, "");
  if (/\.(mp3|m4a|wav|aac|ogg)$/i.test(u.pathname)) return { kind: "audio", audio: link, title: path.basename(u.pathname).replace(/\.[^.]+$/, ""), show: host };

  if (host === "open.spotify.com") {
    if (!/\/episode\//.test(u.pathname)) throw new Error("Paste a Spotify *episode* link (open.spotify.com/episode/…).");
    const clean = `https://open.spotify.com${u.pathname}`;
    const title = JSON.parse(await getText(`https://open.spotify.com/oembed?url=${encodeURIComponent(clean)}`)).title;
    // The embed page names the show; the full page only does for simple user agents.
    const id = u.pathname.split("/").filter(Boolean).pop();
    let show = "";
    try {
      const embed = await getText(`https://open.spotify.com/embed/episode/${id}`);
      show = JSON.parse(`"${(embed.match(/"subtitle":"((?:[^"\\]|\\.)*)"/) || [])[1] || ""}"`);
    } catch {}
    if (!show) {
      const page = await (await fetch(clean, { headers: { "User-Agent": "Mozilla/5.0" } })).text();
      show = decodeXml((page.match(/<meta property="og:description" content="([^"]*)"/) || [])[1]).split("·")[0].trim();
    }
    log(`Spotify: "${title}" from "${show}"`);
    if (!show) throw new Error("Couldn't read the show name from Spotify.");
    const feed = await itunesFeed(show);
    log(`Public feed: ${feed}`);
    const { items } = parseFeed(await getText(feed));
    const ep = matchEpisode(items, title);
    if (!ep) throw new Error("This episode isn't in the show's public feed — it may be Spotify-exclusive.");
    return { kind: "audio", audio: ep.audio, title: ep.title, show };
  }

  if (host === "podcasts.apple.com") {
    const showId = (u.pathname.match(/id(\d+)/) || [])[1];
    const epId = u.searchParams.get("i");
    if (!showId) throw new Error("Couldn't read the show id from the Apple Podcasts link.");
    const j = JSON.parse(await getText(`https://itunes.apple.com/lookup?id=${showId}&entity=podcastEpisode&limit=300`));
    const show = j.results.find((r) => r.wrapperType === "track" && r.kind === "podcast") || j.results[0];
    const eps = j.results.filter((r) => r.wrapperType === "podcastEpisode");
    const ep = epId ? eps.find((e) => String(e.trackId) === epId) : eps[0];
    if (!ep?.episodeUrl) throw new Error("Couldn't find that episode's audio on Apple Podcasts.");
    log(`Apple Podcasts: "${ep.trackName}"${epId ? "" : " (latest episode — paste an episode link to pick another)"}`);
    return { kind: "audio", audio: ep.episodeUrl, title: ep.trackName, show: show?.collectionName || "" };
  }

  // A raw RSS/Atom feed → latest episode
  if (/(feed|rss|\.xml)/i.test(link)) {
    const xml = await getText(link);
    if (/<rss|<feed/i.test(xml.slice(0, 2000))) {
      const { show, items } = parseFeed(xml);
      if (!items.length) throw new Error("That feed has no audio episodes.");
      log(`RSS feed: latest episode "${items[0].title}"`);
      return { kind: "audio", audio: items[0].audio, title: items[0].title, show };
    }
  }
  // YouTube, SoundCloud and most other sites
  return { kind: "ytdlp", url: link, show: host };
}

async function download(url, dest, job) {
  const r = await fetch(url, { headers: UA, redirect: "follow" });
  if (!r.ok || !r.body) throw new Error(`Download failed (${r.status})`);
  const total = Number(r.headers.get("content-length")) || 0;
  let got = 0;
  const out = fs.createWriteStream(dest);
  for await (const chunk of r.body) {
    got += chunk.length; out.write(chunk);
    if (total) job.progress = got / total * 0.15;
  }
  await new Promise((res) => out.end(res));
  job.log += `Downloaded ${(got / 1e6).toFixed(1)} MB\n`;
}

// Whisper JSON → readable script: paragraphs break on pauses longer than 1.4s.
function whisperToScript(d, meta) {
  const paras = []; let cur = [], lastEnd = 0;
  for (const s of d.segments) {
    const t = s.text.trim(); if (!t) continue;
    if (cur.length && (s.start - lastEnd > 1.4 || cur.join(" ").length > 700)) { paras.push(cur.join(" ")); cur = []; }
    cur.push(t); lastEnd = s.end;
  }
  if (cur.length) paras.push(cur.join(" "));
  const head = [meta.title, meta.show && `${meta.show}`, `Transcribed with Whisper (${d.language || "auto"})`].filter(Boolean).join("\n");
  return `${head}\n\n${paras.join("\n\n")}\n`;
}

async function listPodcasts() {
  const dirs = await fsp.readdir(PODCASTS).catch(() => []);
  const out = [];
  for (const d of dirs) {
    const m = await readJSON(path.join(PODCASTS, d, "meta.json"), null);
    if (m) out.push({ slug: d, ...m });
  }
  return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

const voPath = async () => path.join(AUDIO_SRC, safeName((await readJSON(PROJECT, {})).voFile || "vo_take1.mp3"));

const probeSeconds = (file) => new Promise((resolve) => {
  let out = "";
  const p = spawn("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  p.stdout.on("data", (d) => (out += d));
  p.on("close", () => resolve(Number(out.trim()) || 0));
  p.on("error", () => resolve(0));
});

// Transcript text of a podcast folder, without the 3-line header whisperToScript adds.
async function podcastTranscript(slug) {
  const dir = within(PODCASTS, slug || "");
  if (!dir) throw new Error("bad podcast id");
  const txt = await fsp.readFile(path.join(dir, "script.txt"), "utf8").catch(() => "");
  return txt.split(/\n\n/).slice(1).join("\n\n").trim() || txt;
}

const PLAN_JSON = path.join(STUDIO, "src", "data", "plan.json");
// Make a guided-workflow video the editor's active project (studio/project.json, vo.json, plan.json).
async function activateProject(proj) {
  const s = proj.short || {};
  const cur = await readJSON(PROJECT, {});
  await writeJSON(PROJECT, { ...cur, template: "story", title: s.title || proj.title, slug: proj.slug, voFile: `${proj.slug}.mp3`, script: s.script, highlights: s.highlights || [], outroText: s.outroText || cur.outroText });
  const dir = wf.dirOf(proj.slug);
  const audio = path.join(AUDIO_SRC, `${proj.slug}.mp3`);
  if (!fs.existsSync(audio) && fs.existsSync(path.join(dir, "voice.mp3"))) await fsp.copyFile(path.join(dir, "voice.mp3"), audio);
  const vo = await readJSON(path.join(dir, "vo.json"), null);
  if (vo) await writeJSON(VO_JSON, vo);
  const plan = await readJSON(path.join(dir, "plan.json"), null);
  if (plan) await writeJSON(PLAN_JSON, plan);
}
// Thumbnail steps for a guided-workflow video: a 1080×1920 cover and a 1280×720 thumbnail in output/.
// Text: what the user typed, else the last thumbnail text, else Claude's suggestion, else the title.
function thumbSteps(slug, opts = {}) {
  let props;
  const files = { file: `${safeName(slug)}-thumb.jpg`, wideFile: `${safeName(slug)}-thumb-wide.jpg` };
  const propsFile = path.join(wf.dirOf(slug), "thumb-props.json");
  return [
    async (j) => {
      const proj = await wf.getProject(slug);
      if (!proj.short) throw new Error("Make the short script first (step 3).");
      const text = String(opts.text ?? proj.thumb?.text ?? proj.post?.thumbnailText ?? "").trim() || proj.short.title || "Midnight Prompt Diaries";
      const highlight = String(opts.highlight ?? (opts.text === undefined ? proj.thumb?.highlight ?? proj.post?.thumbnailHighlight : "") ?? "").trim();
      const scene = Number.isInteger(opts.scene) ? Math.max(-1, Math.min(5, opts.scene)) : proj.thumb?.scene ?? -1;
      props = { text: text.slice(0, 60), highlight: highlight.slice(0, 30), scene, tag: "Kwentong Katatakutan" };
      // painted videos: use the painting of the scary scene as the thumbnail picture
      if (proj.style === "painted" && fs.existsSync(path.join(STUDIO, "public", "paint", slug, "scene-0.png"))) {
        const plan = await readJSON(path.join(wf.dirOf(slug), "plan.json"), { scenes: [] });
        const pick = scene >= 0 ? scene : [4, 3, 2, 5, 1, 0].find((k) => plan.scenes[k]?.entity?.kind && plan.scenes[k].entity.kind !== "none") ?? 4;
        Object.assign(props, { bg: `paint/${slug}/scene-${pick}.png`, bgFocus: [540, 900], bgZoom: 1.0, bgFocusWide: [540, 780], bgZoomWide: 0.7 });
      }
      await activateProject(proj);
      await writeJSON(propsFile, props);
      await fsp.mkdir(OUTPUT, { recursive: true });
      j.log += `Making thumbnails: "${props.text}"\n`;
    },
    { cmd: "npx", args: ["remotion", "still", "Thumbnail", path.join(OUTPUT, files.file), `--props=${propsFile}`, "--jpeg-quality=90"] },
    { cmd: "npx", args: ["remotion", "still", "ThumbnailWide", path.join(OUTPUT, files.wideFile), `--props=${propsFile}`, "--jpeg-quality=90"] },
    async (j) => { await wf.patchProject(slug, { thumb: { ...props, ...files, createdAt: Date.now() } }); j.log += "Thumbnails ready.\n"; },
  ];
}
const isStory = async () => (await readJSON(PROJECT, {})).template === "story";
const renderSteps = async (out) => {
  const story = await isStory();
  return [
    { cmd: "python3", args: ["-I", story ? "build_audio_story.py" : "build_audio.py", await voPath()] },
    { cmd: "npx", args: ["remotion", "render", story ? "StoryReel" : "ManBehindTheScreen", out, "--codec=h264", "--crf=18", "--audio-codec=aac"] },
  ];
};
// After any render: remember it on the guided-workflow project it belongs to.
async function recordVideo(out) {
  const slug = (await readJSON(PROJECT, {})).slug;
  try { await wf.getProject(slug); } catch { return; }
  await wf.patchProject(slug, { video: { file: path.basename(out), createdAt: Date.now(), duration: +(await probeSeconds(out)).toFixed(2) } });
}

const escHtml = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// Small page for the default browser after Google sign-in.
function sendPage(res, title, msg) {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><meta charset="utf-8"><title>${escHtml(title)}</title><body style="font:16px -apple-system,sans-serif;background:#0b0c10;color:#e8e8ea;display:grid;place-items:center;height:100vh;margin:0"><div style="max-width:460px;text-align:center"><div style="font-size:42px">🌙</div><h2>${escHtml(title)}</h2><p style="color:#a8abb3;line-height:1.5">${msg}</p></div>`);
}
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };

/* ---------- starting jobs (used by the HTTP route and by batches) ---------- */
class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const bad = (msg) => { throw new HttpError(400, msg); };
async function startJob(kind, opts = {}) {
  const project = await readJSON(PROJECT, {});
  let job;
  if (kind === "fb-upload") {
    const file = within(OUTPUT, opts.file || "");
    if (!file || !fs.existsSync(file)) bad("Pick a render to upload");
    if (!["PUBLISHED", "DRAFT", "SCHEDULED"].includes(opts.videoState || "PUBLISHED")) bad("bad videoState");
    const steps = [fb.uploadStep({ file, name: path.basename(file), description: String(opts.description || "").slice(0, 2200), videoState: opts.videoState || "PUBLISHED", scheduledAt: opts.scheduledAt })];
    if (opts.project) {
      const proj = await wf.getProject(opts.project);
      steps.push(async (j) => { const cur = await wf.getProject(proj.slug); await wf.patchProject(proj.slug, { uploads: [...(cur.uploads || []), { platform: "facebook", file: path.basename(file), url: j.output, state: opts.videoState || "PUBLISHED", at: Date.now() }] }); });
    }
    job = runJob(kind, steps);
  } else if (kind === "yt-upload") {
    const file = within(OUTPUT, opts.file || "");
    if (!file || !fs.existsSync(file)) bad("Pick a render to upload");
    const title = String(opts.title || "").trim();
    if (!title) bad("Add a YouTube title first");
    if (!["public", "unlisted", "private"].includes(opts.privacy || "public")) bad("bad privacy");
    if (opts.scheduledAt && !(new Date(opts.scheduledAt) > new Date())) bad("Pick a time in the future");
    // the video's thumbnail: from the guided project, or <video-name>-thumb.jpg next to an editor render
    let thumbnail = null;
    if (opts.project) { const pj = await wf.getProject(opts.project); if (pj.thumb?.file) thumbnail = path.join(OUTPUT, pj.thumb.file); }
    if (opts.thumbnail === false) thumbnail = null;
    const steps = [yt.uploadStep({ file, name: path.basename(file), title, description: String(opts.description || ""), tags: (opts.tags || []).map(String), privacy: opts.privacy || "public", scheduledAt: opts.scheduledAt || null, thumbnail })];
    if (opts.project) {
      const proj = await wf.getProject(opts.project);
      steps.push(async (j) => { const cur = await wf.getProject(proj.slug); await wf.patchProject(proj.slug, { uploads: [...(cur.uploads || []), { platform: "youtube", file: path.basename(file), url: j.output, state: opts.scheduledAt ? "SCHEDULED" : String(j.privacy || opts.privacy || "public").toUpperCase(), at: Date.now() }] }); });
    }
    job = runJob(kind, steps);
  } else if (kind === "draft-voice") {
    const name = `draft_${stamp()}.mp3`;
    const aiff = path.join(AUDIO_SRC, name.replace(".mp3", ".aiff"));
    const text = (project.script || "").replace(/…/g, "...");
    const args = ["-o", aiff, ...(opts.voice ? ["-v", opts.voice] : []), "-r", "165", text];
    job = runJob(kind, [
      { cmd: "say", args },
      { cmd: "ffmpeg", args: ["-y", "-loglevel", "error", "-i", aiff, path.join(AUDIO_SRC, name)] },
      async (j) => { await fsp.rm(aiff, { force: true }); const cur = await readJSON(PROJECT, {}); cur.voFile = name; await writeJSON(PROJECT, cur); j.log += `Saved ${name} and set it as the voiceover.\n`; },
    ], undefined, { lockFrom: 0 });
  } else if (kind === "transcribe") {
    const vo = await voPath();
    const tmp = path.join(AUDIO_SRC, "_whisper");
    await fsp.mkdir(tmp, { recursive: true });
    job = runJob(kind, [
      whisperStep([vo, "--model", opts.model || "turbo", "--language", opts.language || "tl", "--word_timestamps", "True", "--output_format", "json", "--output_dir", tmp, "--initial_prompt", (project.script || "").slice(0, 800)], { label: "Timing the captions" }),
      (j) => postTranscribe(j, path.join(tmp, path.basename(vo).replace(/\.[^.]+$/, ".json"))),
    ], undefined, { lockFrom: 0 });
  } else if (kind === "mix") {
    job = runJob(kind, [{ cmd: "python3", args: ["-I", "build_audio.py", await voPath()] }], undefined, { lockFrom: 0 });
  } else if (kind === "render") {
    const out = path.join(OUTPUT, `${safeName(project.slug || "video")}-${stamp()}.mp4`);
    await fsp.mkdir(OUTPUT, { recursive: true });
    job = runJob(kind, [...(await renderSteps(out)), async (j) => { j.output = path.basename(out); await recordVideo(out); }], undefined, { lockFrom: 0 });
  } else if (kind === "podcast") {
    let link;
    try { link = new URL(String(opts.url || "").trim()).href; } catch { bad("Paste a full link that starts with https://"); }
    const ctx = {};
    job = runJob(kind, [
      async (j) => {
        const log = (s) => (j.log += s + "\n");
        log(`Looking up ${link}`);
        const src = await resolvePodcast(link, log);
        const title = src.title || "episode";
        ctx.slug = `${slugify(title)}-${stamp()}`;
        ctx.dir = path.join(PODCASTS, ctx.slug);
        await fsp.mkdir(ctx.dir, { recursive: true });
        ctx.meta = { title, show: src.show || "", url: link, createdAt: Date.now(), status: "transcribing" };
        j.slug = ctx.slug;
        await writeJSON(path.join(ctx.dir, "meta.json"), ctx.meta);
        if (src.kind === "audio") {
          log(`Downloading audio…`);
          await download(src.audio, path.join(ctx.dir, "episode.mp3"), j);
        } else {
          ctx.ytdlp = true;
        }
      },
      async (j) => {
        if (!ctx.ytdlp) return;
        await new Promise((resolve, reject) => {
          j.log += "Downloading with yt-dlp…\n";
          const p = spawn("yt-dlp", ["-x", "--audio-format", "mp3", "--no-playlist", "--print", "after_move:title", "-o", path.join(ctx.dir, "episode.%(ext)s"), link]);
          let title = "";
          p.stdout.on("data", (d) => (title += d));
          p.stderr.on("data", (d) => (j.log = (j.log + d).slice(-20000)));
          p.on("close", async (c) => {
            if (c !== 0) return reject(new Error("yt-dlp couldn't get audio from that link."));
            if (title.trim()) { ctx.meta.title = title.trim().split("\n").pop(); await writeJSON(path.join(ctx.dir, "meta.json"), ctx.meta); }
            resolve();
          });
        });
      },
      async (j) => {
        j.log += "Transcribing with Whisper (this takes a while for long episodes)…\n";
        const args = [path.join(ctx.dir, "episode.mp3"), "--model", opts.model || "turbo", "--output_format", "all", "--output_dir", ctx.dir];
        if (opts.language && opts.language !== "auto") args.push("--language", opts.language);
        await whisperStep(args, { from: 0.15, to: 1, label: "Transcribing", cwd: ctx.dir })(j);
      },
      async (j) => {
        const d = await readJSON(path.join(ctx.dir, "episode.json"));
        await fsp.writeFile(path.join(ctx.dir, "script.txt"), whisperToScript(d, ctx.meta));
        ctx.meta.status = "done"; ctx.meta.language = d.language;
        ctx.meta.words = d.segments.reduce((n, s) => n + s.text.trim().split(/\s+/).length, 0);
        await writeJSON(path.join(ctx.dir, "meta.json"), ctx.meta);
        j.log += `Saved podcasts/${ctx.slug}/script.txt (${ctx.meta.words} words)\n`;
      },
    ], async (e) => { if (ctx.dir) { ctx.meta.status = "error"; ctx.meta.error = e.message; await writeJSON(path.join(ctx.dir, "meta.json"), ctx.meta); } });
  } else if (kind === "shorten") {
    const proj = await wf.getProject(opts.project);
    if (!proj.source?.podcast) bad("Pick a podcast transcript first (step 2).");
    const transcript = await podcastTranscript(proj.source.podcast);
    job = runJob(kind, [wf.shortenStep(proj.slug, { hint: String(opts.hint || "").slice(0, 300), transcript })]);
    job.project = proj.slug; scriptJobs.set(proj.slug, job.id);
  } else if (kind === "voice") {
    const proj = await wf.getProject(opts.project);
    if (!proj.short?.script) bad("Make the short script first (step 3).");
    const voFile = `${proj.slug}.mp3`;
    const outFile = path.join(AUDIO_SRC, voFile);
    const tmp = path.join(AUDIO_SRC, "_whisper");
    await fsp.mkdir(tmp, { recursive: true });
    const ctx = {};
    job = runJob(kind, [
      // always the ElevenLabs connector (via Claude Code); useExisting = a voice.mp3 is already in the folder
      ...(opts.useExisting ? [] : [wf.connectorVoiceStep(proj.slug, { voiceId: opts.voiceId, modelId: opts.modelId })]),
      wf.voiceStep(proj.slug, { voiceId: opts.voiceId, modelId: opts.modelId, outFile, useExisting: true }),
      async (j) => {
        // Make this video the editor's active project, so captions, fine-tuning and rendering use it.
        const cur = await readJSON(PROJECT, {});
        const s = proj.short;
        await writeJSON(PROJECT, { ...cur, title: s.title, slug: proj.slug, voFile, script: s.script, highlights: s.highlights, outroText: s.outroText || cur.outroText });
        ctx.duration = await probeSeconds(outFile);
        j.log += `Length: ${ctx.duration.toFixed(1)}s. Timing the captions with Whisper…\n`;
      },
      whisperStep([outFile, "--model", "turbo", "--language", "tl", "--word_timestamps", "True", "--output_format", "json", "--output_dir", tmp, "--initial_prompt", proj.short.script.slice(0, 800)], { from: 0.45, to: 0.95, label: "Timing the captions" }),
      (j) => postTranscribe(j, path.join(tmp, `${proj.slug}.json`)),
      async (j) => {
        const vo = await readJSON(VO_JSON);
        const heard = vo.words.length;
        vo.words = wf.alignToScript(proj.short.script, vo.words); // captions = the script's exact words
        vo.anchors = wf.anchorsFromScript(proj.short.script, vo.words);
        j.log += `Captions matched to the script: ${vo.words.length} words (Whisper heard ${heard}).\n`;
        await writeJSON(VO_JSON, vo);
        await writeJSON(path.join(wf.dirOf(proj.slug), "vo.json"), vo);
        const cur = await readJSON(PROJECT, {}); cur.template = "story"; await writeJSON(PROJECT, cur);
        await wf.patchProject(proj.slug, { voice: { ...j.voice, duration: +ctx.duration.toFixed(2) }, video: null });
        j.log += "Voice-over and captions are ready.\n";
      },
    ], undefined, { lockFrom: opts.useExisting ? 0 : 1 });
    job.project = proj.slug;
  } else if (kind === "video") {
    const proj = await wf.getProject(opts.project);
    if (!proj.voice) bad("Make the voice-over first (step 4).");
    const replan = !!opts.replan || !fs.existsSync(path.join(wf.dirOf(proj.slug), "plan.json"));
    const style = opts.style === "painted" || opts.style === "cartoon" ? opts.style : proj.style || "cartoon";
    if (style === "painted" && !wf.paintReady()) bad("The painting tool (mflux) isn't installed on this Mac.");
    if (style !== proj.style) await wf.patchProject(proj.slug, { style });
    const out = path.join(OUTPUT, `${safeName(proj.slug)}-${stamp()}.mp4`);
    await fsp.mkdir(OUTPUT, { recursive: true });
    job = runJob(kind, [
      ...(replan ? [wf.planStep(proj.slug)] : []),
      ...(style === "painted" ? [wf.paintStep(proj.slug, { redo: !!opts.repaint }), async () => {
        const dst = path.join(STUDIO, "public", "paint", proj.slug);
        await fsp.mkdir(dst, { recursive: true });
        for (let i = 0; i < 6; i++) await fsp.copyFile(path.join(wf.paintDir(proj.slug), `scene-${i}.png`), path.join(dst, `scene-${i}.png`));
      }] : []),
      async (j) => { await activateProject(await wf.getProject(proj.slug)); j.log += "Building the sound mix and rendering (2–4 minutes)…\n"; },
      { cmd: "python3", args: ["-I", "build_audio_story.py", path.join(AUDIO_SRC, `${proj.slug}.mp3`)] },
      { cmd: "npx", args: ["remotion", "render", style === "painted" ? "PaintedReel" : "StoryReel", out, "--codec=h264", "--crf=18", "--audio-codec=aac"] },
      async (j) => { j.output = path.basename(out); await recordVideo(out); j.log += `Saved ${path.basename(out)}\n`; },
      ...thumbSteps(proj.slug),
    ], undefined, { lockFrom: replan ? 1 : 0 });
    job.project = proj.slug;
  } else if (kind === "posttext") {
    const proj = await wf.getProject(opts.project);
    // a fresh Claude caption replaces the thumbnail text, so the thumbnail is remade with it
    job = runJob(kind, [wf.postStep(proj.slug), ...(proj.video ? [async () => { const p = await wf.getProject(proj.slug); if (p.thumb) await wf.patchProject(proj.slug, { thumb: { ...p.thumb, text: p.post.thumbnailText || p.thumb.text, highlight: p.post.thumbnailHighlight || "" } }); }, ...thumbSteps(proj.slug)] : [])], undefined, { lockFrom: proj.video ? 1 : undefined });
    job.project = proj.slug;
  } else if (kind === "thumbnail") {
    const proj = await wf.getProject(opts.project);
    if (!proj.voice) bad("Make the voice-over first (step 4).");
    if (!fs.existsSync(path.join(wf.dirOf(proj.slug), "plan.json"))) bad("Make the video first (step 5).");
    job = runJob(kind, thumbSteps(proj.slug, { text: typeof opts.text === "string" ? opts.text : undefined, highlight: typeof opts.highlight === "string" ? opts.highlight : undefined, scene: Number.isInteger(opts.scene) ? opts.scene : undefined }), undefined, { lockFrom: 0 });
    job.project = proj.slug;
  } else if (kind === "activate") {
    const proj = await wf.getProject(opts.project);
    if (!proj.voice) bad("Make the voice-over first (step 4).");
    job = runJob(kind, [async () => activateProject(proj)], undefined, { lockFrom: 0 });
  } else throw new HttpError(404, "unknown job");
  return job;
}
// A job of this kind is already running (for this video, when it belongs to one). Batch jobs only block their own video.
const batches = createBatches({ root: ROOT, wf, jobs, startJob, listPodcasts, readJSON, writeJSON, paintReady: () => wf.paintReady(), fb, yt });
const busyWith = (kind, slug) => [...jobs.values()].some((j) => j.status === "running" && j.kind === kind && (slug ? j.project === slug : !j.batch));

/* ---------- http ---------- */
async function body(req, limit = 200 * 1024 * 1024) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new Error("too large"); chunks.push(c); }
  return Buffer.concat(chunks);
}
const send = (res, code, data, type = "application/json") => {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(type === "application/json" ? JSON.stringify(data) : data);
};

async function serveFile(req, res, file) {
  let st;
  try { st = await fsp.stat(file); } catch { return send(res, 404, { error: "not found" }); }
  const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
  const range = req.headers.range;
  if (range) {
    const [s, e] = range.replace("bytes=", "").split("-");
    const start = Number(s), end = e ? Number(e) : st.size - 1;
    res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${st.size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { "Content-Type": type, "Content-Length": st.size, "Accept-Ranges": "bytes", "Cache-Control": "no-store" });
  fs.createReadStream(file).pipe(res);
}

const within = (base, p) => { const r = path.resolve(base, p); return r.startsWith(base + path.sep) ? r : null; };

async function state() {
  const project = await readJSON(PROJECT, {});
  const vo = await readJSON(VO_JSON, { words: [], anchors: [] });
  const list = async (dir, re) => (await fsp.readdir(dir).catch(() => [])).filter((f) => re.test(f));
  const renders = await Promise.all((await list(OUTPUT, /\.mp4$/i)).map(async (f) => ({ file: f, mtime: (await fsp.stat(path.join(OUTPUT, f))).mtimeMs })));
  renders.sort((a, b) => b.mtime - a.mtime);
  const voFiles = await list(AUDIO_SRC, /\.(mp3|wav|m4a|aiff)$/i);
  const running = [...jobs.values()].filter((j) => j.status === "running").map((j) => ({ id: j.id, kind: j.kind }));
  let scenes = SCENES;
  if (project.template === "story") {
    const plan = await readJSON(PLAN_JSON, { scenes: [] });
    scenes = [...plan.scenes.slice(0, 6).map((s) => ({ name: s.name, desc: `${s.set.replace(/_/g, " ")}${s.entity?.kind && s.entity.kind !== "none" ? ` · ${s.entity.kind.replace(/_/g, " ")}` : ""}` })), { name: "Outro", desc: "End card" }];
  }
  return { project, words: vo.words, anchors: vo.anchors, scenes, renders, voFiles, running };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = decodeURIComponent(url.pathname);
  try {
    if (p === "/api/state" && req.method === "GET") return send(res, 200, await state());

    if (p === "/api/project" && req.method === "PUT") {
      const patch = JSON.parse((await body(req)).toString());
      const cur = await readJSON(PROJECT, {});
      for (const k of ["title", "script", "voFile", "highlights", "outroText", "channel"]) if (k in patch) cur[k] = patch[k];
      await writeJSON(PROJECT, cur);
      return send(res, 200, cur);
    }

    if (p === "/api/anchors" && req.method === "PUT") {
      const { anchors } = JSON.parse((await body(req)).toString());
      const vo = await readJSON(VO_JSON);
      const ok = Array.isArray(anchors) && anchors.length === 5 && anchors.every((a, i) => Number.isInteger(a) && a > 0 && a < vo.words.length && (i === 0 || a > anchors[i - 1]));
      if (!ok) return send(res, 400, { error: "Scene starts must be 5 words in order." });
      vo.anchors = anchors; await writeJSON(VO_JSON, vo);
      try { const slug = (await readJSON(PROJECT, {})).slug; await wf.getProject(slug); await writeJSON(path.join(wf.dirOf(slug), "vo.json"), vo); } catch {}
      return send(res, 200, { anchors });
    }

    if (p === "/api/word" && req.method === "PUT") {
      const { index, w } = JSON.parse((await body(req)).toString());
      const vo = await readJSON(VO_JSON);
      if (!vo.words[index] || typeof w !== "string" || !w.trim()) return send(res, 400, { error: "bad word edit" });
      vo.words[index].w = w.trim(); await writeJSON(VO_JSON, vo);
      return send(res, 200, vo.words[index]);
    }

    if (p === "/api/upload" && req.method === "POST") {
      const name = safeName(url.searchParams.get("name") || "upload.mp3");
      if (!/\.(mp3|wav|m4a|aiff)$/i.test(name)) return send(res, 400, { error: "Upload an mp3, wav, m4a or aiff file." });
      await fsp.writeFile(path.join(AUDIO_SRC, name), await body(req));
      return send(res, 200, { file: name });
    }

    if (p === "/api/say-voices" && req.method === "GET") {
      const out = await new Promise((r) => { let s = ""; const c = spawn("say", ["-v", "?"]); c.stdout.on("data", (d) => (s += d)); c.on("close", () => r(s)); });
      const voices = out.split("\n").filter(Boolean).map((l) => { const m = l.match(/^(.+?)\s{2,}(\S+)\s+#/); return m && { name: m[1].trim(), lang: m[2] }; }).filter(Boolean);
      return send(res, 200, { voices });
    }

    if (p.startsWith("/api/jobs/") && req.method === "POST") {
      const kind = p.split("/")[3];
      const opts = req.headers["content-length"] > 0 ? JSON.parse((await body(req)).toString()) : {};
      if (busyWith(kind, opts.project)) return send(res, 409, { error: `${kind} is already running${opts.project ? " for this video" : ""}` });
      try { return send(res, 200, { id: (await startJob(kind, opts)).id }); }
      catch (e) { if (e instanceof HttpError) return send(res, e.code, { error: e.message }); throw e; }
    }

    if (p.startsWith("/api/jobs/") && req.method === "GET") {
      const job = jobs.get(p.split("/")[3]);
      return job ? send(res, 200, job) : send(res, 404, { error: "no such job" });
    }

    /* ---------- batches: several videos at once ---------- */
    if (p === "/api/batches" && req.method === "GET") return send(res, 200, { batches: batches.list() });
    if (p === "/api/batches" && req.method === "POST") {
      try { return send(res, 200, await batches.view((await batches.create(JSON.parse((await body(req, 1e6)).toString() || "{}"))).id)); }
      catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p.startsWith("/api/batches/")) {
      const [, , , id, action] = p.split("/");
      try {
        if (req.method === "GET" && !action) return send(res, 200, await batches.view(id));
        if (req.method === "POST" && ["proceed", "cancel", "retry"].includes(action)) { batches[action](id); return send(res, 200, await batches.view(id)); }
      } catch (e) { return send(res, 400, { error: e.message }); }
      return send(res, 404, { error: "not found" });
    }

    /* ---------- Facebook Page ---------- */
    if (p === "/api/fb/status" && req.method === "GET") return send(res, 200, { ...(await fb.status()), history: (await fb.history()).filter((h) => h.platform === "facebook").slice(0, 20) });
    if (p === "/api/fb/connect" && req.method === "GET") {
      try { res.writeHead(302, { Location: fb.connectUrl() }); return res.end(); }
      catch (e) { res.writeHead(302, { Location: `/?fbError=${encodeURIComponent(e.message)}#exports` }); return res.end(); }
    }
    if (p === "/api/fb/callback" && req.method === "GET") {
      try { await fb.callback(url.searchParams); res.writeHead(302, { Location: "/?fb=connected#exports" }); }
      catch (e) { res.writeHead(302, { Location: `/?fbError=${encodeURIComponent(e.message)}#exports` }); }
      return res.end();
    }
    if (p === "/api/fb/token" && req.method === "POST") {
      const { token } = JSON.parse((await body(req, 1e5)).toString() || "{}");
      if (!token) return send(res, 400, { error: "Paste a user access token" });
      try { return send(res, 200, await fb.connectWithUserToken(String(token).trim())); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === "/api/fb/page" && req.method === "PUT") {
      const { pageId } = JSON.parse((await body(req, 1e5)).toString() || "{}");
      try { return send(res, 200, await fb.setPage(String(pageId))); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === "/api/fb/config" && req.method === "POST") {
      const c = JSON.parse((await body(req, 1e5)).toString() || "{}");
      const appId = String(c.appId || "").trim(), secret = String(c.appSecret || "").trim(), cfg = String(c.configId || "").trim();
      if (!/^\d{6,20}$/.test(appId)) return send(res, 400, { error: "App ID should be the number from App settings → Basic" });
      if (!/^[a-f0-9]{32}$/i.test(secret)) return send(res, 400, { error: "App Secret should be 32 letters/numbers (click Show next to it in App settings → Basic)" });
      if (cfg && !/^\d{6,20}$/.test(cfg)) return send(res, 400, { error: "Configuration ID should be a number" });
      const envFile = path.join(APP, ".env");
      const keep = (await fsp.readFile(envFile, "utf8").catch(() => "")).split("\n").filter((l) => l.trim() && !/^\s*(FB_APP_ID|FB_APP_SECRET|FB_LOGIN_CONFIG_ID)\s*=/.test(l));
      await fsp.writeFile(envFile, [...keep, `FB_APP_ID=${appId}`, `FB_APP_SECRET=${secret}`, ...(cfg ? [`FB_LOGIN_CONFIG_ID=${cfg}`] : [])].join("\n") + "\n", { mode: 0o600 });
      await fsp.chmod(envFile, 0o600);
      process.env.FB_APP_ID = appId; process.env.FB_APP_SECRET = secret;
      if (cfg) process.env.FB_LOGIN_CONFIG_ID = cfg; else delete process.env.FB_LOGIN_CONFIG_ID;
      return send(res, 200, await fb.status());
    }
    if (p === "/api/fb/disconnect" && req.method === "POST") return send(res, 200, await fb.disconnect());

    /* ---------- YouTube ---------- */
    if (p === "/api/yt/status" && req.method === "GET") return send(res, 200, { ...(await yt.status()), history: (await yt.history()).filter((h) => h.platform === "youtube").slice(0, 20) });
    if (p === "/api/yt/connect" && req.method === "GET") {
      try { res.writeHead(302, { Location: yt.connectUrl() }); return res.end(); }
      catch (e) { return sendPage(res, "YouTube not set up", e.message); }
    }
    if (p === "/api/yt/callback" && req.method === "GET") {
      try { const s = await yt.callback(url.searchParams); return sendPage(res, "YouTube connected", `Reel Studio can now upload to <b>${escHtml(s.channel?.title)}</b>. You can close this tab and go back to Reel Studio.`); }
      catch (e) { return sendPage(res, "YouTube didn't connect", escHtml(e.message)); }
    }
    if (p === "/api/yt/config" && req.method === "POST") {
      const c = JSON.parse((await body(req, 1e5)).toString() || "{}");
      const id = String(c.clientId || "").trim(), secret = String(c.clientSecret || "").trim();
      if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return send(res, 400, { error: "Client ID should end in .apps.googleusercontent.com" });
      if (!/^[\w-]{16,100}$/.test(secret)) return send(res, 400, { error: "Client secret looks wrong (it usually starts with GOCSPX-)" });
      const envFile = path.join(APP, ".env");
      const keep = (await fsp.readFile(envFile, "utf8").catch(() => "")).split("\n").filter((l) => l.trim() && !/^\s*(YT_CLIENT_ID|YT_CLIENT_SECRET)\s*=/.test(l));
      await fsp.writeFile(envFile, [...keep, `YT_CLIENT_ID=${id}`, `YT_CLIENT_SECRET=${secret}`].join("\n") + "\n", { mode: 0o600 });
      await fsp.chmod(envFile, 0o600);
      process.env.YT_CLIENT_ID = id; process.env.YT_CLIENT_SECRET = secret;
      return send(res, 200, await yt.status());
    }
    if (p === "/api/yt/disconnect" && req.method === "POST") return send(res, 200, await yt.disconnect());

    /* ---------- guided workflow ---------- */
    if (p === "/api/wf/keys" && req.method === "GET") return send(res, 200, wf.keyStatus());
    if (p === "/api/wf/keys" && req.method === "POST") {
      try { return send(res, 200, await wf.setKeys(JSON.parse((await body(req, 1e5)).toString() || "{}"))); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === "/api/wf/projects" && req.method === "GET") return send(res, 200, { projects: await wf.listProjects() });
    if (p === "/api/wf/projects" && req.method === "POST") return send(res, 200, await wf.createProject());
    if (p.startsWith("/api/wf/projects/")) {
      const slug = p.split("/")[4];
      try {
        if (req.method === "GET") {
          const proj = await wf.getProject(slug);
          const plan = await readJSON(path.join(wf.dirOf(slug), "plan.json"), null);
          const sj = jobs.get(scriptJobs.get(slug) || "");
          const scriptJob = sj ? { id: sj.id, status: sj.status, error: sj.status === "error" ? (sj.log.match(/ERROR: (.*)/) || [])[1] || "failed" : null } : null;
          return send(res, 200, { ...proj, plan, wordsPerSec: WORDS_PER_SEC, scriptJob });
        }
        if (req.method === "PUT") {
          const b = JSON.parse((await body(req, 1e6)).toString() || "{}");
          const cur = await wf.getProject(slug);
          const patch = {};
          if (b.source?.podcast) {
            const meta = (await listPodcasts()).find((x) => x.slug === b.source.podcast);
            if (!meta || meta.status !== "done") return send(res, 400, { error: "That transcript isn't finished." });
            patch.source = { podcast: meta.slug, title: meta.title, show: meta.show, url: meta.url, words: meta.words };
            patch.short = null; patch.voice = null;
            autoScript = { slug, podcast: meta.slug };
          }
          if (b.short && (cur.short || String(b.short.script || "").trim())) {
            // no short yet = the script was written by hand (no Claude key)
            const s = cur.short ? { ...cur.short } : { title: "", script: "", highlights: [], outroText: "", summary: "", model: "written by hand", createdAt: Date.now() };
            if (typeof b.short.title === "string") s.title = b.short.title.trim().slice(0, 120);
            if (typeof b.short.script === "string") { s.script = b.short.script.trim(); s.words = s.script.split(/\s+/).filter(Boolean).length; s.estSeconds = +(s.words / WORDS_PER_SEC).toFixed(1); }
            if (Array.isArray(b.short.highlights)) s.highlights = b.short.highlights.map(String).map((x) => x.trim()).filter(Boolean).slice(0, 12);
            if (typeof b.short.outroText === "string") s.outroText = b.short.outroText.trim().slice(0, 80);
            s.edited = true;
            patch.short = s; patch.title = s.title;
            if (cur.voice && s.script !== cur.short.script) patch.voice = null; // script changed → voice must be redone
          }
          if (b.post && (cur.post || cur.short)) {
            const post = cur.post ? { ...cur.post } : { hashtags: [], createdAt: Date.now() };
            for (const k of ["facebook", "youtubeTitle", "youtubeDescription", "tiktok"]) if (typeof b.post[k] === "string") post[k] = b.post[k].slice(0, k === "youtubeTitle" ? 100 : 5000);
            patch.post = post;
          }
          const saved = await wf.patchProject(slug, patch);
          // A podcast was just chosen: start writing the script right away.
          if (autoScript?.slug === slug) {
            autoScript = null;
            const transcript = await podcastTranscript(saved.source.podcast);
            const job = runJob("shorten", [wf.shortenStep(slug, { hint: "", transcript })]);
            job.project = slug; scriptJobs.set(slug, job.id);
          }
          return send(res, 200, saved);
        }
      } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === "/api/wf/voices" && req.method === "GET") {
      try { return send(res, 200, await wf.elevenVoices()); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p.startsWith("/media/projects/")) {
      const [slug, file] = p.slice(16).split("/");
      if (file !== "voice.mp3") return send(res, 403, {});
      try { return serveFile(req, res, path.join(wf.dirOf(slug), file)); } catch { return send(res, 403, {}); }
    }

    if (p === "/api/podcasts" && req.method === "GET") return send(res, 200, { podcasts: await listPodcasts() });
    if (p.startsWith("/api/podcasts/") && req.method === "GET") {
      const dir = within(PODCASTS, p.split("/")[3] || "");
      if (!dir) return send(res, 403, {});
      const meta = await readJSON(path.join(dir, "meta.json"), null);
      if (!meta) return send(res, 404, { error: "not found" });
      const script = await fsp.readFile(path.join(dir, "script.txt"), "utf8").catch(() => "");
      return send(res, 200, { ...meta, slug: path.basename(dir), script });
    }
    if (p.startsWith("/media/podcasts/")) { const f = within(PODCASTS, p.slice(16)); return f ? serveFile(req, res, f) : send(res, 403, {}); }
    if (p.startsWith("/media/output/")) { const f = within(OUTPUT, p.slice(14)); return f ? serveFile(req, res, f) : send(res, 403, {}); }
    if (p.startsWith("/media/audio/")) { const f = within(AUDIO_SRC, p.slice(13)); return f ? serveFile(req, res, f) : send(res, 403, {}); }
    if (p === "/media/mix.wav") return serveFile(req, res, path.join(STUDIO, "public", "mix.wav"));

    const f = within(path.join(APP, "public"), p === "/" ? "index.html" : p.slice(1));
    return f ? serveFile(req, res, f) : send(res, 403, {});
  } catch (e) {
    return send(res, 500, { error: e.message });
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`AI Video App editor → http://localhost:${PORT}`));
