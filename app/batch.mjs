// Batches: make several videos at once.
// Each video in a batch runs its own steps (transcribe → script → post text → voice-over → painted video
// → Facebook draft → public YouTube Short), with no stops for approval.
// Claude script writing runs a few at a time; transcription one at a time (Whisper uses the whole CPU);
// voice-over and video wait for the studio in server.mjs, so renders never overwrite each other.
// Every step is skipped when the video already has it, so "Retry" and "finish existing videos" just run the batch again.
import fsp from "node:fs/promises";
import path from "node:path";

const MAX_ITEMS = 20;
const STEPS = ["script", "post", "voice", "video", "facebook", "youtube"];

function limiter(n) {
  let active = 0;
  const waiting = [];
  const next = () => { if (active < n && waiting.length) { active++; waiting.shift()(); } };
  return async (fn) => {
    await new Promise((r) => { waiting.push(r); next(); });
    try { return await fn(); } finally { active--; next(); }
  };
}

export function createBatches({ root, wf, jobs, startJob, listPodcasts, readJSON, writeJSON, paintReady, fb, yt }) {
  const DIR = path.join(root, "batches");
  const batches = new Map();
  const lim = { transcribe: limiter(1), claude: limiter(3), voice: limiter(2), facebook: limiter(1), youtube: limiter(1) };
  const gates = new Map(); // batch id → { promise, open }

  const save = (b) => fsp.mkdir(DIR, { recursive: true }).then(() => writeJSON(path.join(DIR, `${b.id}.json`), b)).catch(() => {});

  // Batches from earlier runs of the app: anything unfinished was stopped when the app closed.
  (async () => {
    for (const f of await fsp.readdir(DIR).catch(() => [])) {
      const b = await readJSON(path.join(DIR, f), null);
      if (!b?.id) continue;
      let stopped = false;
      for (const it of b.items) if (["waiting", "working"].includes(it.status)) { it.status = "error"; it.error = "Reel Studio was closed before this finished. Click Retry."; it.jobId = null; stopped = true; }
      if (stopped) { refreshStatus(b); await save(b); }
      batches.set(b.id, b);
    }
  })();

  function gate(b) {
    if (!gates.has(b.id)) {
      let open; const promise = new Promise((r) => (open = r));
      gates.set(b.id, { promise, open });
    }
    return gates.get(b.id).promise;
  }

  function refreshStatus(b) {
    if (b.status === "cancelled") return;
    const st = b.items.map((i) => i.status);
    if (st.some((s) => s === "working" || s === "waiting")) b.status = "running";
    else if (st.includes("review")) b.status = "review";
    else b.status = st.includes("error") ? "finished with errors" : "done";
    if (b.status !== "running" && b.status !== "review") b.endedAt = Date.now();
  }

  async function runJob(b, it, kind, opts, limit) {
    const go = async () => {
      if (b.cancelled) throw new Error("Cancelled");
      const job = await startJob(kind, opts);
      job.batch = b.id; it.jobId = job.id; it.stage = kind; it.status = "working"; save(b);
      await job.done;
      if (job.status === "error") throw new Error((job.log.split("ERROR: ").pop() || "failed").trim());
      return job;
    };
    it.stage = kind; it.status = "waiting"; save(b);
    return limit ? limit(go) : go();
  }

  // A failed script is written again; if that fails too, the podcast is transcribed again and the script
  // written from the new transcript. Videos from the same episode share one new transcription.
  const retranscribed = new Map(); // `${batch}:${podcast}` → promise of the new podcast slug
  async function writeScript(b, it) {
    const write = () => runJob(b, it, "shorten", { project: it.slug, hint: it.hint || "" }, lim.claude);
    try { return await write(); }
    catch (e) { if (b.cancelled) throw e; it.note = `The script failed (${e.message}). Writing it again…`; save(b); }
    try { return await write(); }
    catch (e) { if (b.cancelled) throw e; it.note = `The script failed again (${e.message}). Transcribing the podcast again…`; save(b); }
    const old = (await wf.getProject(it.slug)).source;
    const meta = (await listPodcasts()).find((x) => x.slug === old?.podcast);
    if (!meta?.url) throw new Error("The script couldn't be written, and this podcast has no link to transcribe it again.");
    const key = `${b.id}:${meta.slug}`;
    if (!retranscribed.has(key)) {
      retranscribed.set(key, runJob(b, it, "podcast", { url: meta.url, language: b.options.language || "tl", model: "turbo" }, lim.transcribe).then((j) => j.slug));
    } else { it.stage = "podcast"; it.status = "waiting"; save(b); }
    let fresh;
    try { fresh = await retranscribed.get(key); }
    catch (e) { retranscribed.delete(key); throw new Error(`Transcribing the podcast again failed: ${e.message}`); }
    const m = (await listPodcasts()).find((x) => x.slug === fresh);
    if (!m || m.status !== "done") throw new Error("The new transcript isn't ready.");
    await wf.patchProject(it.slug, { source: { podcast: m.slug, title: m.title, show: m.show, url: m.url, words: m.words } });
    it.podcast = m.slug; it.note = "Transcribed again. Writing the script from the new transcript…"; save(b);
    try { return await write(); }
    catch (e) { throw new Error(`The script failed three times, even after transcribing again: ${e.message}`); }
  }

  async function runItem(b, it) {
    const o = b.options;
    try {
      let proj = await wf.getProject(it.slug);
      if (!proj.source && !proj.short) {
        if (it.url && !it.podcast) {
          const j = await runJob(b, it, "podcast", { url: it.url, language: o.language || "tl", model: "turbo" }, lim.transcribe);
          it.podcast = j.slug;
        }
        if (!it.podcast) throw new Error("This video has no podcast yet. Open it and pick one.");
        const meta = (await listPodcasts()).find((x) => x.slug === it.podcast);
        if (!meta || meta.status !== "done") throw new Error("The podcast transcript isn't ready.");
        proj = await wf.patchProject(it.slug, { source: { podcast: meta.slug, title: meta.title, show: meta.show, url: meta.url, words: meta.words } });
      }
      if (o.steps.script && !proj.short) {
        await writeScript(b, it);
        proj = await wf.getProject(it.slug);
      }
      // Pause so the scripts can be read and edited before any credits are spent on voice-overs.
      if (o.review && !b.reviewed && (o.steps.voice || o.steps.video || o.steps.post)) {
        it.stage = "review"; it.status = "review"; refreshStatus(b); save(b);
        await gate(b);
        if (b.cancelled) throw new Error("Cancelled");
        proj = await wf.getProject(it.slug);
      }
      if (o.steps.post && !proj.post) { await runJob(b, it, "posttext", { project: it.slug }, lim.claude); proj = await wf.getProject(it.slug); }
      if (o.steps.voice && !proj.voice) { await runJob(b, it, "voice", { project: it.slug, voiceId: o.voiceId, modelId: o.modelId }, lim.voice); proj = await wf.getProject(it.slug); }
      if (o.steps.video && !proj.video) { await runJob(b, it, "video", { project: it.slug, style: o.style }); proj = await wf.getProject(it.slug); }
      const posted = (platform) => (proj.uploads || []).some((u) => u.platform === platform);
      if ((o.steps.facebook || o.steps.youtube) && !proj.video) throw new Error("Make the video first.");
      if (o.steps.facebook && !posted("facebook")) {
        await runJob(b, it, "fb-upload", { project: it.slug, file: proj.video.file, description: proj.post?.facebook || proj.short?.title || "", videoState: "DRAFT" }, lim.facebook);
        proj = await wf.getProject(it.slug);
      }
      if (o.steps.youtube && !posted("youtube")) {
        const title = (proj.post?.youtubeTitle || `${proj.short?.title || "Midnight Prompt Diaries"} #shorts`).trim().slice(0, 100);
        await runJob(b, it, "yt-upload", { project: it.slug, file: proj.video.file, title, description: proj.post?.youtubeDescription || "", tags: proj.post?.hashtags || [], privacy: "public" }, lim.youtube);
      }
      it.status = "done"; it.stage = "done"; it.error = null; it.note = null;
    } catch (e) {
      it.status = "error"; it.error = e.message;
    }
    it.jobId = null;
    refreshStatus(b); save(b);
  }

  function start(b, items) {
    b.status = "running"; b.endedAt = null;
    for (const it of items) { it.status = "waiting"; it.error = null; it.stage = "queued"; }
    save(b);
    for (const it of items) runItem(b, it);
  }

  async function create(body) {
    const raw = Array.isArray(body.items) ? body.items : [];
    if (!raw.length) throw new Error("Add at least one video.");
    if (raw.length > MAX_ITEMS) throw new Error(`A batch can have up to ${MAX_ITEMS} videos.`);
    const steps = Object.fromEntries(STEPS.map((s) => [s, body.steps?.[s] !== false]));
    if (!STEPS.some((s) => steps[s])) throw new Error("Pick at least one step.");
    const style = body.style === "cartoon" ? "cartoon" : "painted";
    if (style === "painted" && steps.video && !paintReady()) throw new Error("The painting tool (mflux) isn't installed on this Mac.");
    // uploads run unattended, so the accounts must be connected before anything starts
    if (steps.facebook) { const s = await fb.status(); if (!s.connected || !s.pageId) throw new Error("Connect your Facebook Page first (step 7 of any video), or untick Facebook."); }
    if (steps.youtube) { const s = await yt.status(); if (!s.connected) throw new Error("Connect YouTube first (step 7 of any video), or untick YouTube."); }
    const podcasts = await listPodcasts();

    // check everything before creating any project folders
    const items = raw.map((r, n) => {
      const hint = String(r.hint || "").trim().slice(0, 300);
      if (r.project) return { n, slug: String(r.project), hint };
      if (r.podcast) {
        const meta = podcasts.find((x) => x.slug === r.podcast);
        if (!meta || meta.status !== "done") throw new Error(`Video ${n + 1}: that transcript isn't finished.`);
        return { n, podcast: meta.slug, hint, label: meta.title };
      }
      let url;
      try { url = new URL(String(r.url || "").trim()); } catch { throw new Error(`Video ${n + 1}: paste a full link that starts with https://, or pick an episode.`); }
      if (!/^https?:$/.test(url.protocol)) throw new Error(`Video ${n + 1}: the link should start with https://`);
      return { n, url: url.href, hint, label: url.href };
    });
    for (const it of items) {
      if (it.slug) { const p = await wf.getProject(it.slug); it.label = p.short?.title || p.source?.title || it.slug; continue; }
      const p = await wf.createProject();
      it.slug = p.slug;
      if (it.podcast) {
        const meta = podcasts.find((x) => x.slug === it.podcast);
        await wf.patchProject(p.slug, { source: { podcast: meta.slug, title: meta.title, show: meta.show, url: meta.url, words: meta.words } });
      }
    }
    const id = `batch-${Date.now().toString(36)}`;
    const b = {
      id, createdAt: Date.now(), status: "running", items,
      options: {
        steps, style, review: body.review === true, language: ["tl", "en", "auto"].includes(body.language) ? body.language : "tl",
        voiceId: /^[A-Za-z0-9]{10,40}$/.test(body.voiceId || "") ? body.voiceId : undefined,
        modelId: typeof body.modelId === "string" ? body.modelId.slice(0, 40) : undefined,
      },
    };
    batches.set(id, b);
    start(b, items);
    return b;
  }

  const get = (id) => { const b = batches.get(id); if (!b) throw new Error("That batch wasn't found."); return b; };

  // The batch with each video's current title, script, progress and results, for the page.
  async function view(id) {
    const b = get(id);
    const items = await Promise.all(b.items.map(async (it) => {
      const p = await wf.getProject(it.slug).catch(() => null);
      const job = it.jobId ? jobs.get(it.jobId) : null;
      return {
        ...it,
        title: p?.short?.title || p?.source?.title || it.label || "Untitled",
        source: p?.source?.title || it.label || "",
        short: p?.short ? { title: p.short.title, script: p.short.script, words: p.short.words, estSeconds: p.short.estSeconds, summary: p.short.summary } : null,
        has: { script: !!p?.short, post: !!p?.post, voice: !!p?.voice, video: !!p?.video },
        video: p?.video?.file || null,
        thumb: p?.thumb?.file || null,
        uploads: (p?.uploads || []).map((u) => ({ platform: u.platform, state: u.state, url: u.url })),
        progress: job ? job.progress : null,
        queued: !!job?.waiting,
      };
    }));
    return { ...b, items };
  }

  const list = () => [...batches.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 30)
    .map((b) => ({ id: b.id, createdAt: b.createdAt, status: b.status, count: b.items.length, done: b.items.filter((i) => i.status === "done").length, errors: b.items.filter((i) => i.status === "error").length }));

  function proceed(id) {
    const b = get(id);
    b.reviewed = true;
    gates.get(b.id)?.open();
    // after an app restart nothing is waiting at the gate: start the reviewed videos again
    if (gates.has(b.id)) gates.delete(b.id);
    else start(b, b.items.filter((i) => i.status === "review"));
    refreshStatus(b); save(b);
    return b;
  }

  function cancel(id) {
    const b = get(id);
    b.cancelled = true;
    for (const it of b.items) if (it.jobId) jobs.get(it.jobId)?.cancel();
    gates.get(b.id)?.open(); gates.delete(b.id);
    b.status = "cancelled"; save(b);
    return b;
  }

  function retry(id) {
    const b = get(id);
    const again = b.items.filter((i) => i.status === "error");
    if (!again.length) throw new Error("Nothing to retry.");
    b.cancelled = false;
    for (const k of [...retranscribed.keys()]) if (k.startsWith(`${b.id}:`)) retranscribed.delete(k);
    start(b, again);
    return b;
  }

  return { create, view, list, proceed, cancel, retry };
}
