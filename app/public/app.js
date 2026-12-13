// Reel Studio — editor UI. Talks to app/server.mjs.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const FPS = 30;
const SCENE_COLORS = ["--s1", "--s2", "--s3", "--s4", "--s5", "--s6", "--s7"].map((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim());

const S = {
  data: null,          // /api/state
  selScene: null,      // scene index
  selWord: null,       // word index
  picking: false,      // choosing a start word for selScene
  pxPerSec: 22,
  preview: null,       // render file name
  dirty: localStorage.getItem("dirty") === "1",
  waveKey: null,
};

/* ---------- helpers ---------- */
const api = async (method, url, body, raw) => {
  const r = await fetch(url, { method, headers: raw ? {} : { "Content-Type": "application/json" }, body: raw ? body : body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};
const fmt = (t) => { t = Math.max(0, t || 0); const m = Math.floor(t / 60); return `${m}:${(t % 60).toFixed(1).padStart(4, "0")}`; };
const clean = (w) => w.replace(/[^\p{L}-]/gu, "").toLowerCase();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let toastT;
function toast(msg, isErr) {
  const t = $("#toast"); t.textContent = msg; t.className = "toast" + (isErr ? " error" : ""); t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3200);
}
function setDirty(v) { S.dirty = v; localStorage.setItem("dirty", v ? "1" : "0"); $("#dirty").hidden = !v; }

// Mirrors the composition's timing so the timeline matches the video.
function timing() {
  const { words, anchors } = S.data;
  if (!words?.length || anchors?.length !== 5) return null;
  const sec = (s) => Math.round(s * FPS);
  const starts = [0, ...anchors.map((i) => sec(Math.max(0, words[i].start - 0.25))), sec(words[words.length - 1].end + 0.8)];
  const total = starts[6] + sec(5.5);
  const bounds = [...starts, total].map((f) => f / FPS);
  return { bounds, total: total / FPS };
}
const highlights = () => new Set((S.data.project.highlights || []).map((h) => h.toLowerCase()));

/* ---------- load + render ---------- */
async function load() {
  S.data = await api("GET", "/api/state");
  const p = S.data.project;
  $("#title").value = p.title || "";
  $("#script").value = p.script || "";
  $("#highlights").value = (p.highlights || []).join(", ");
  $("#outroText").value = p.outroText || "";
  $("#chName").value = p.channel?.name || "";
  $("#brandName").textContent = p.channel?.name || "Reel Studio";
  $("#chCta").value = p.channel?.cta || "";
  $("#chBug").checked = p.channel?.showBug !== false;
  if (!S.preview || !S.data.renders.some((r) => r.file === S.preview)) setPreview(S.data.renders[0]?.file);
  renderAll();
}

function renderAll() {
  renderVoices(); renderWords(); renderScenes(); renderRenders(); renderTimeline(); renderInspector(); renderStats();
  $("#dirty").hidden = !S.dirty;
}

function renderVoices() {
  const { voFiles, project } = S.data;
  $("#voList").innerHTML = voFiles.length ? voFiles.map((f) => `
    <div class="item ${f === project.voFile ? "selected" : ""}" data-vo="${esc(f)}">
      <div class="grow">
        <div class="name">${esc(f)} ${f === project.voFile ? '<span class="badge">in use</span>' : ""}</div>
        <audio controls preload="none" src="/media/audio/${encodeURIComponent(f)}"></audio>
      </div>
    </div>`).join("") : `<p class="hint">No voiceover files yet.</p>`;
}

function renderWords() {
  const { words, anchors } = S.data; const hl = highlights(); const anc = new Set(anchors);
  $("#wordList").innerHTML = words.map((w, i) => `<span data-i="${i}" class="${hl.has(clean(w.w)) ? "hl" : ""} ${anc.has(i) ? "anchor" : ""} ${S.selWord === i ? "now" : ""}" title="${fmt(w.start)}">${esc(w.w)}</span>`).join("");
}

function renderScenes() {
  const tm = timing();
  $("#sceneList").innerHTML = S.data.scenes.map((s, i) => `
    <div class="item ${S.selScene === i ? "selected" : ""}" data-scene="${i}">
      <span class="swatch" style="background:${SCENE_COLORS[i]}"></span>
      <div class="grow"><div class="name">${i + 1}. ${esc(s.name)}</div><div class="sub">${esc(s.desc)}</div></div>
      <span class="mono muted">${tm ? fmt(tm.bounds[i]) : "–"}</span>
    </div>`).join("");
}

function renderRenders() {
  const r = S.data.renders;
  $("#renderList").innerHTML = r.length ? r.map((x) => `
    <div class="item ${x.file === S.preview ? "selected" : ""}" data-render="${esc(x.file)}">
      <div class="grow"><div class="name">${esc(x.file)}</div><div class="sub">${new Date(x.mtime).toLocaleString()}</div></div>
      <a class="btn ghost" href="/media/output/${encodeURIComponent(x.file)}" download title="Download">↓</a>
    </div>`).join("") : `<p class="hint">No renders yet.</p>`;
}

function renderTimeline() {
  const tm = timing(); if (!tm) return;
  const W = Math.ceil(tm.total * S.pxPerSec);
  $("#tlInner").style.width = W + 84 + 40 + "px";
  // ruler
  const step = S.pxPerSec < 18 ? 10 : S.pxPerSec < 40 ? 5 : 2;
  let r = ""; for (let t = 0; t <= tm.total; t += step) r += `<div class="tick" style="left:${t * S.pxPerSec}px">${fmt(t).replace(/\.\d$/, "")}</div>`;
  $("#ruler").innerHTML = r;
  // scenes
  $("#sceneLane").innerHTML = S.data.scenes.map((s, i) => {
    const a = tm.bounds[i], b = tm.bounds[i + 1];
    return `<div class="scene-block ${S.selScene === i ? "selected" : ""}" data-scene="${i}" style="left:${a * S.pxPerSec}px;width:${Math.max(2, (b - a) * S.pxPerSec - 2)}px;background:${SCENE_COLORS[i]}">${i + 1}. ${esc(s.name)}<small>${fmt(a)} – ${fmt(b)}</small></div>`;
  }).join("");
  // words
  const hl = highlights(); const anc = new Set(S.data.anchors);
  $("#wordLane").innerHTML = S.data.words.map((w, i) => `<div class="word-chip ${hl.has(clean(w.w)) ? "hl" : ""} ${anc.has(i) ? "anchor" : ""} ${S.selWord === i ? "selected" : ""}" data-i="${i}" title="${esc(w.w)} · ${fmt(w.start)}" style="left:${w.start * S.pxPerSec}px;width:${Math.max(6, (w.end - w.start) * S.pxPerSec)}px">${esc(w.w)}</div>`).join("");
  $("#timeline").classList.toggle("picking", S.picking);
  $("#pickHint").hidden = !S.picking;
  drawWave(W);
  movePlayhead();
}

async function drawWave(W) {
  const cv = $("#wave");
  const key = `${W}|${S.waveKey}`;
  if (cv.width !== W) { cv.width = W; cv.style.width = W + "px"; cv.dataset.key = ""; }
  if (!S.peaks || S.peaksFor !== S.waveKey) {
    try {
      const buf = await (await fetch(`/media/mix.wav?v=${S.waveKey}`)).arrayBuffer();
      const ab = await new AudioContext().decodeAudioData(buf);
      S.peaks = { data: ab.getChannelData(0), dur: ab.duration }; S.peaksFor = S.waveKey;
    } catch { return; }
  }
  if (cv.dataset.key === key) return; cv.dataset.key = key;
  const ctx = cv.getContext("2d"); const h = cv.height; ctx.clearRect(0, 0, W, h);
  const { data, dur } = S.peaks; const pxW = Math.min(W, dur * S.pxPerSec);
  const per = Math.floor(data.length / pxW);
  ctx.fillStyle = "#3b6b58";
  for (let x = 0; x < pxW; x++) {
    let m = 0; for (let j = x * per, e = j + per; j < e; j += 8) { const v = Math.abs(data[j]); if (v > m) m = v; }
    const bh = Math.max(1, m * h * 0.95); ctx.fillRect(x, (h - bh) / 2, 1, bh);
  }
}

function renderInspector() {
  const el = $("#inspector"); const tm = timing();
  if (S.selScene != null && tm) {
    const i = S.selScene, s = S.data.scenes[i];
    const fixed = i === 0;
    const ai = fixed ? null : i <= 5 ? S.data.anchors[i - 1] : null;
    el.innerHTML = `
      <div class="item selected" style="cursor:default"><span class="swatch" style="background:${SCENE_COLORS[i]}"></span><div class="grow"><div class="name">${i + 1}. ${esc(s.name)}</div><div class="sub">${esc(s.desc)}</div></div></div>
      <dl class="kv"><dt>Starts</dt><dd class="mono">${fmt(tm.bounds[i])}</dd><dt>Length</dt><dd class="mono">${(tm.bounds[i + 1] - tm.bounds[i]).toFixed(1)}s</dd></dl>
      ${ai != null ? `
        <h3>Starts on word</h3>
        <div class="stepper">
          <button class="btn" data-shift="-1" title="Earlier word">‹</button>
          <div class="word-pill">${esc(S.data.words[ai].w)}</div>
          <button class="btn" data-shift="1" title="Later word">›</button>
        </div>
        <button class="btn wide" id="pickWord">${S.picking ? "Cancel picking" : "Pick word on timeline"}</button>`
      : `<p class="hint">${fixed ? "The hook always starts at 0:00." : "The outro starts 0.8s after the last spoken word and runs 5.5s."}</p>`}
      <button class="btn ghost wide" id="jumpScene">Jump preview here</button>`;
  } else if (S.selWord != null) {
    const w = S.data.words[S.selWord];
    const hl = highlights().has(clean(w.w));
    el.innerHTML = `
      <h3>Caption word</h3>
      <input id="wordEdit" value="${esc(w.w)}" spellcheck="false" />
      <dl class="kv"><dt>Starts</dt><dd class="mono">${fmt(w.start)}</dd><dt>Ends</dt><dd class="mono">${fmt(w.end)}</dd></dl>
      <div class="row"><button class="btn" id="saveWord">Save spelling</button><button class="btn ghost" id="toggleHl">${hl ? "Remove highlight" : "Highlight in mint"}</button></div>`;
  } else {
    el.innerHTML = `<p class="hint">Select a scene or a caption word on the timeline.</p>`;
  }
}

function renderStats() {
  const tm = timing(); const { words, project } = S.data;
  $("#stats").innerHTML = `
    <div><b>${tm ? fmt(tm.total) : "–"}</b> total · <b>${words.length}</b> caption words</div>
    <div>Voice: <b>${esc(project.voFile || "none")}</b></div>
    <div>Format: <b>1080×1920</b> · 30 fps · −14 LUFS</div>`;
}

/* ---------- preview ---------- */
function setPreview(file) {
  S.preview = file || null; const v = $("#video");
  $("#emptyPreview").hidden = !!file;
  if (file) { v.src = `/media/output/${encodeURIComponent(file)}`; $("#previewName").textContent = file; }
  else { v.removeAttribute("src"); $("#previewName").textContent = ""; }
}
function movePlayhead() {
  const t = $("#video").currentTime || 0;
  $("#playhead").style.left = 84 + t * S.pxPerSec + "px";
  $("#timecode").textContent = `${fmt(t)} / ${fmt($("#video").duration || timing()?.total)}`;
  const idx = S.data?.words.findIndex((w) => t >= w.start && t < w.end + 0.05);
  $$("#wordList span.now").forEach((e) => e.dataset.i != S.selWord && e.classList.remove("now"));
  if (idx >= 0 && !$("#video").paused) $(`#wordList span[data-i="${idx}"]`)?.classList.add("now");
}
function seek(t) { const v = $("#video"); if (v.src) v.currentTime = t; movePlayhead(); }

/* ---------- jobs ---------- */
async function startJob(kind, opts = {}) {
  try {
    const { id } = await api("POST", `/api/jobs/${kind}`, opts);
    trackJob(id, kind);
  } catch (e) { toast(e.message, true); }
}
const JOB_LABEL = { "fb-upload": "Uploading to Facebook", "yt-upload": "Uploading to YouTube", render: "Rendering", transcribe: "Transcribing", mix: "Mixing audio", "draft-voice": "Generating draft voice", podcast: "Podcast → script" };
function trackJob(id, kind) {
  const chip = $("#jobChip"); chip.hidden = false; chip.classList.remove("error");
  if (kind === "render") $("#renderBtn").disabled = true;
  const tick = async () => {
    const j = await api("GET", `/api/jobs/${id}`).catch(() => null);
    if (!j) return setTimeout(tick, 1500);
    const pct = j.progress != null ? ` ${Math.round(j.progress * 100)}%` : "";
    $("#jobText").textContent = `${JOB_LABEL[kind] || kind}${pct}`;
    $("#log").textContent = j.log.slice(-6000); $("#log").scrollTop = 1e9;
    if (kind === "podcast") podcastProgress(j);
    if (j.status === "running") return setTimeout(tick, 1000);
    if (kind === "podcast") {
      $("#podGo").disabled = false;
      if (j.status === "error") { chip.classList.add("error"); $("#jobText").textContent = "Podcast failed"; toast(j.log.split("ERROR: ").pop().trim(), true); await refreshPodcasts(); return; }
      chip.hidden = true; await refreshPodcasts(); toast("Transcript ready"); if (j.slug) openTranscript(j.slug); return;
    }
    if (kind === "fb-upload") {
      $("#fbUpload").disabled = false;
      if (j.status === "error") { chip.classList.add("error"); $("#jobText").textContent = "Facebook upload failed"; toast(j.log.split("ERROR: ").pop().trim(), true); return; }
      chip.hidden = true; toast({ DRAFT: "Saved as a draft on Facebook", SCHEDULED: "Scheduled on Facebook" }[document.querySelector("input[name=fbState]:checked")?.value] || "Posted to Facebook"); await refreshFb(); return;
    }
    if (kind === "yt-upload") {
      $("#ytUpload").disabled = false;
      if (j.status === "error") { chip.classList.add("error"); $("#jobText").textContent = "YouTube upload failed"; toast(j.log.split("ERROR: ").pop().trim(), true); return; }
      chip.hidden = true;
      toast(/kept this video private/.test(j.log) ? "Uploaded, but YouTube kept it private. Make it public in YouTube Studio." : "Uploaded to YouTube", /kept this video private/.test(j.log));
      await refreshYt(); return;
    }
    if (kind === "render") $("#renderBtn").disabled = false;
    if (j.status === "error") { chip.classList.add("error"); $("#jobText").textContent = `${JOB_LABEL[kind]} failed`; toast(`${JOB_LABEL[kind]} failed — see Exports → Job log`, true); return; }
    chip.hidden = true;
    S.waveKey = Date.now();
    await load();
    if (kind === "render") { setDirty(false); setPreview(j.output); renderRenders(); toast("Render finished"); }
    else { if (kind !== "draft-voice") setDirty(true); toast(`${JOB_LABEL[kind]} done`); }
  };
  tick();
}

/* ---------- podcast → script ---------- */
function podcastProgress(j) {
  const box = $("#podProgress"); box.hidden = j.status !== "running";
  if (j.slug && S.podListed !== j.slug) { S.podListed = j.slug; refreshPodcasts(); }
  const pct = Math.round((j.progress || 0) * 100);
  box.style.setProperty("--p", pct + "%");
  const lines = j.log.trim().split("\n").filter((l) => !/^\s*\d+%\|/.test(l) && !/frames\/s|iB\/s/.test(l));
  const step = j.progress > 0.15 ? `Transcribing… ${pct}%` : (lines[lines.length - 1] || "Starting…");
  $("#podStep").textContent = step.slice(0, 120);
}
async function refreshPodcasts() {
  const { podcasts } = await api("GET", "/api/podcasts").catch(() => ({ podcasts: [] }));
  $("#podList").innerHTML = podcasts.length ? podcasts.map((p) => `
    <div class="item" data-pod="${esc(p.slug)}">
      <div class="grow">
        <div class="name" title="${esc(p.title)}">${esc(p.title)}</div>
        <div class="sub">${esc(p.show || "")}${p.words ? ` · ${p.words.toLocaleString()} words` : ""}${p.language ? ` · ${esc(p.language)}` : ""}</div>
      </div>
      ${p.status === "done" ? '<span class="badge">ready</span>' : p.status === "error" ? `<span class="badge" style="color:var(--danger);background:rgba(255,122,122,.12)" title="${esc(p.error || "")}">failed</span>` : '<span class="badge" style="color:var(--warn);background:rgba(255,207,107,.12)">working</span>'}
    </div>`).join("") : `<p class="hint">No transcripts yet.</p>`;
}
async function openTranscript(slug) {
  try {
    const p = await api("GET", `/api/podcasts/${encodeURIComponent(slug)}`);
    if (!p.script) return toast(p.status === "error" ? `Failed: ${p.error || "unknown error"}` : "Still transcribing…", p.status === "error");
    $("#readerTitle").textContent = p.title;
    $("#readerSub").textContent = [p.show, p.words && `${p.words.toLocaleString()} words`, p.url].filter(Boolean).join(" · ");
    $("#readerText").textContent = p.script;
    $("#readerTxt").href = `/media/podcasts/${encodeURIComponent(slug)}/script.txt`;
    $("#readerSrt").href = `/media/podcasts/${encodeURIComponent(slug)}/episode.srt`;
    $("#reader").hidden = false;
  } catch (e) { toast(e.message, true); }
}
$("#podGo").addEventListener("click", async () => {
  const url = $("#podUrl").value.trim();
  if (!url) return toast("Paste a podcast link first.", true);
  try {
    const { id } = await api("POST", "/api/jobs/podcast", { url, language: $("#podLang").value, model: $("#podModel").value });
    $("#podGo").disabled = true; $("#podProgress").hidden = false; $("#podStep").textContent = "Looking up the episode…";
    trackJob(id, "podcast");
  } catch (e) { toast(e.message, true); }
});
$("#podUrl").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#podGo").click(); });
$("#podList").addEventListener("click", (e) => { const it = e.target.closest("[data-pod]"); if (it) openTranscript(it.dataset.pod); });
$("#readerClose").addEventListener("click", () => ($("#reader").hidden = true));
$("#readerCopy").addEventListener("click", async () => { await navigator.clipboard.writeText($("#readerText").textContent); toast("Transcript copied"); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#reader").hidden) $("#reader").hidden = true; });

/* ---------- actions ---------- */
async function saveProject(patch, msg = "Saved") {
  try { S.data.project = await api("PUT", "/api/project", patch); setDirty(true); renderAll(); toast(msg); } catch (e) { toast(e.message, true); }
}
async function setAnchor(scene, wordIdx) {
  const a = [...S.data.anchors]; a[scene - 1] = wordIdx;
  try { await api("PUT", "/api/anchors", { anchors: a }); S.data.anchors = a; S.picking = false; setDirty(true); renderAll(); }
  catch (e) { toast(e.message, true); }
}
function selectScene(i) { S.selScene = i; S.selWord = null; S.picking = false; const tm = timing(); if (tm) seek(tm.bounds[i] + 0.01); renderAll(); }
function selectWord(i) {
  if (S.picking && S.selScene != null) return setAnchor(S.selScene, i);
  S.selWord = i; S.selScene = null; seek(S.data.words[i].start); renderAll();
}

/* ---------- events ---------- */
$$(".rail button").forEach((b) => b.addEventListener("click", () => {
  $$(".rail button").forEach((x) => x.classList.toggle("active", x === b));
  $$(".pane").forEach((p) => p.classList.toggle("active", p.dataset.pane === b.dataset.tab));
}));

$("#title").addEventListener("change", (e) => saveProject({ title: e.target.value }, "Title saved"));
$("#saveScript").addEventListener("click", () => saveProject({
  script: $("#script").value,
  highlights: $("#highlights").value.split(",").map((s) => s.trim()).filter(Boolean),
  outroText: $("#outroText").value,
  channel: { name: $("#chName").value.trim(), cta: $("#chCta").value.trim(), showBug: $("#chBug").checked },
}, "Script saved"));
$("#copyScript").addEventListener("click", async () => { await navigator.clipboard.writeText($("#script").value); toast("Script copied"); });

$("#voList").addEventListener("click", (e) => {
  const it = e.target.closest("[data-vo]"); if (!it || e.target.tagName === "AUDIO") return;
  if (it.dataset.vo !== S.data.project.voFile) saveProject({ voFile: it.dataset.vo }, "Voiceover switched — run Transcribe next");
});
$("#upload").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { await api("POST", `/api/upload?name=${encodeURIComponent(f.name)}`, f, true); toast(`Uploaded ${f.name}`); await load(); } catch (err) { toast(err.message, true); }
  e.target.value = "";
});
$("#draftVoice").addEventListener("click", () => startJob("draft-voice", { voice: $("#sayVoice").value }));
$("#transcribe").addEventListener("click", () => startJob("transcribe", { model: $("#whModel").value, language: $("#whLang").value }));
$("#renderBtn").addEventListener("click", () => startJob("render"));

$("#wordList").addEventListener("click", (e) => { const s = e.target.closest("[data-i]"); if (s) selectWord(+s.dataset.i); });
$("#wordList").addEventListener("dblclick", (e) => { const s = e.target.closest("[data-i]"); if (s) { selectWord(+s.dataset.i); setTimeout(() => $("#wordEdit")?.select(), 0); } });
$("#sceneList").addEventListener("click", (e) => { const s = e.target.closest("[data-scene]"); if (s) selectScene(+s.dataset.scene); });
$("#renderList").addEventListener("click", (e) => { if (e.target.closest("a")) return; const s = e.target.closest("[data-render]"); if (s) { setPreview(s.dataset.render); renderRenders(); } });

$("#sceneLane").addEventListener("click", (e) => { const s = e.target.closest("[data-scene]"); if (s) selectScene(+s.dataset.scene); });
$("#wordLane").addEventListener("click", (e) => { const s = e.target.closest("[data-i]"); if (s) selectWord(+s.dataset.i); });
$("#ruler").addEventListener("click", (e) => { const r = $("#ruler").getBoundingClientRect(); seek((e.clientX - r.left) / S.pxPerSec); });
$("#zoom").addEventListener("input", (e) => { S.pxPerSec = +e.target.value; renderTimeline(); });

$("#inspector").addEventListener("click", async (e) => {
  const t = e.target;
  if (t.dataset.shift) {
    const i = S.selScene, cur = S.data.anchors[i - 1], next = cur + Number(t.dataset.shift);
    const lo = (S.data.anchors[i - 2] ?? 0) + 1, hi = (S.data.anchors[i] ?? S.data.words.length) - 1;
    if (next < lo || next > hi) return toast("A scene can't start before the previous one or after the next one.", true);
    await setAnchor(i, next); const tm = timing(); seek(tm.bounds[i] + 0.01);
  }
  if (t.id === "pickWord") { S.picking = !S.picking; renderTimeline(); renderInspector(); }
  if (t.id === "jumpScene") { const tm = timing(); seek(tm.bounds[S.selScene] + 0.01); }
  if (t.id === "saveWord") {
    try { const w = await api("PUT", "/api/word", { index: S.selWord, w: $("#wordEdit").value }); S.data.words[S.selWord] = w; setDirty(true); renderAll(); toast("Caption fixed"); } catch (err) { toast(err.message, true); }
  }
  if (t.id === "toggleHl") {
    const word = clean(S.data.words[S.selWord].w); const set = new Set((S.data.project.highlights || []));
    const has = [...set].find((h) => h.toLowerCase() === word);
    has ? set.delete(has) : set.add(S.data.words[S.selWord].w.replace(/[^\p{L}-]/gu, ""));
    $("#highlights").value = [...set].join(", ");
    saveProject({ highlights: [...set] }, has ? "Highlight removed" : "Word highlighted");
  }
});

const v = $("#video");
v.addEventListener("timeupdate", movePlayhead);
v.addEventListener("seeked", movePlayhead);
v.addEventListener("loadedmetadata", movePlayhead);
v.addEventListener("play", () => ($("#playBtn").textContent = "❚❚"));
v.addEventListener("pause", () => ($("#playBtn").textContent = "▶"));
$("#playBtn").addEventListener("click", () => (v.paused ? v.play() : v.pause()));
(function raf() { if (!v.paused) movePlayhead(); requestAnimationFrame(raf); })();

document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, textarea, select")) return;
  if (e.key === "Escape" && S.picking) { S.picking = false; renderTimeline(); renderInspector(); }
  if (e.key === " ") { e.preventDefault(); v.paused ? v.play() : v.pause(); }
});

/* ---------- boot ---------- */
(async () => {
  S.waveKey = Date.now();
  await load();
  const { voices } = await api("GET", "/api/say-voices").catch(() => ({ voices: [] }));
  $("#sayVoice").innerHTML = `<option value="">Default Mac voice</option>` + voices.map((x) => `<option value="${esc(x.name)}">${esc(x.name)} (${esc(x.lang)})</option>`).join("");
  refreshPodcasts();
  for (const j of S.data.running) { if (j.kind === "podcast") $("#podGo").disabled = true; trackJob(j.id, j.kind); }
})();

/* ---------- Facebook Page publishing ---------- */
S.fb = null;
const fbDefaultCaption = () => {
  const p = S.data?.project || {};
  return `${p.title || ""} 🌙\n\n${p.outroText || "Nakita mo rin ba siya?"} Sabihin mo sa comments.\n\n#TaglishHorror #KwentongKatatakutan #PinoyHorror #HorrorStories #MidnightPromptDiaries`.trim();
};
async function refreshFb() {
  const s = S.fb = await api("GET", "/api/fb/status").catch(() => null);
  if (!s) return;
  $("#fbSetup").hidden = s.configured;
  $("#fbConnect").hidden = !s.configured || s.connected;
  $("#fbForm").hidden = !s.connected;
  $("#fbDisconnect").hidden = !s.connected;
  $("#fbScopes").textContent = s.scopes.join(", ");
  if (s.connected) {
    $("#fbPage").innerHTML = s.pages.map((p) => `<option value="${esc(p.id)}" ${p.id === s.pageId ? "selected" : ""}>${esc(p.name)}</option>`).join("");
    const cur = $("#fbFile").value;
    $("#fbFile").innerHTML = (S.data?.renders || []).map((r) => `<option value="${esc(r.file)}">${esc(r.file)}</option>`).join("") || `<option value="">No renders yet</option>`;
    if (cur && [...$("#fbFile").options].some((o) => o.value === cur)) $("#fbFile").value = cur;
    if (!$("#fbDesc").value) $("#fbDesc").value = localStorage.getItem("fbCaption") || fbDefaultCaption();
    fbCount();
  }
  $("#fbHistory").innerHTML = (s.history || []).map((h) => `
    <div class="item"><div class="grow"><div class="name">${esc(h.file)}</div>
    <div class="sub">${h.state === "DRAFT" ? "Draft" : h.state === "SCHEDULED" ? "Scheduled " + new Date(h.scheduledAt).toLocaleString() : "Posted"} · ${esc(h.page)} · ${new Date(h.at).toLocaleString()}</div></div>
    <a class="btn ghost" href="${esc(h.url)}" target="_blank" rel="noopener">Open ↗</a></div>`).join("");
}
const fbCount = () => ($("#fbDescCount").textContent = `${$("#fbDesc").value.length} / 2200`);
$("#fbDesc").addEventListener("input", () => { fbCount(); localStorage.setItem("fbCaption", $("#fbDesc").value); });
$$("input[name=fbState]").forEach((r) => r.addEventListener("change", () => {
  const v = $("input[name=fbState]:checked").value;
  $("#fbWhen").hidden = v !== "SCHEDULED";
  $("#fbUpload").textContent = v === "DRAFT" ? "Save Reel as draft" : v === "SCHEDULED" ? "Schedule Reel" : "Upload Reel to Facebook";
}));
$("#fbPage").addEventListener("change", async () => { try { await api("PUT", "/api/fb/page", { pageId: $("#fbPage").value }); toast("Page selected"); } catch (e) { toast(e.message, true); } });
$("#fbDisconnect").addEventListener("click", async () => { if (!confirm("Disconnect Facebook? You can connect again any time.")) return; await api("POST", "/api/fb/disconnect"); refreshFb(); });
$("#fbTokenBtn").addEventListener("click", async () => {
  try { await api("POST", "/api/fb/token", { token: $("#fbToken").value }); $("#fbToken").value = ""; toast("Facebook connected"); refreshFb(); }
  catch (e) { toast(e.message, true); }
});
$("#fbUpload").addEventListener("click", async () => {
  const videoState = $("input[name=fbState]:checked").value;
  const file = $("#fbFile").value;
  if (!file) return toast("Render a video first", true);
  if (videoState === "SCHEDULED" && !$("#fbWhen").value) return toast("Pick a date and time", true);
  const page = $("#fbPage").selectedOptions[0]?.textContent;
  const verb = videoState === "DRAFT" ? "Save as a draft on" : videoState === "SCHEDULED" ? "Schedule on" : "Post publicly to";
  if (!confirm(`${verb} "${page}"?\n\n${file}`)) return;
  $("#fbUpload").disabled = true;
  try {
    const { id } = await api("POST", "/api/jobs/fb-upload", { file, description: $("#fbDesc").value, videoState, scheduledAt: $("#fbWhen").value ? new Date($("#fbWhen").value).toISOString() : null });
    trackJob(id, "fb-upload");
  } catch (e) { $("#fbUpload").disabled = false; toast(e.message, true); }
});
{
  const q = new URLSearchParams(location.search);
  if (q.get("fb") === "connected") toast("Facebook connected");
  if (q.get("fbError")) toast(q.get("fbError"), true);
  if (q.has("fb") || q.has("fbError")) history.replaceState(null, "", "/" + location.hash);
  if (location.hash === "#exports") document.querySelector('.rail button[data-tab="exports"]')?.click();
}
(async function waitData() { if (!S.data) return setTimeout(waitData, 200); refreshFb(); })();
$("#fbSaveKeys").addEventListener("click", async () => {
  try {
    await api("POST", "/api/fb/config", { appId: $("#fbAppId").value, appSecret: $("#fbAppSecret").value, configId: $("#fbCfgId").value });
    $("#fbAppSecret").value = ""; toast("Keys saved. Now connect your Page."); refreshFb();
  } catch (e) { toast(e.message, true); }
});

/* ---------- YouTube ---------- */
async function refreshYt() {
  const s = await api("GET", "/api/yt/status").catch(() => null);
  if (!s) return;
  $("#ytSetup").hidden = s.configured;
  $("#ytConnect").hidden = !s.configured || s.connected;
  $("#ytForm").hidden = !s.connected;
  $("#ytDisconnect").hidden = !s.connected;
  if (s.connected) {
    $("#ytChannel").textContent = s.channel?.title || "";
    const cur = $("#ytFile").value;
    $("#ytFile").innerHTML = (S.data?.renders || []).map((r) => `<option value="${esc(r.file)}">${esc(r.file)}</option>`).join("") || `<option value="">No renders yet</option>`;
    if (cur && [...$("#ytFile").options].some((o) => o.value === cur)) $("#ytFile").value = cur;
    if (!$("#ytTitle").value) $("#ytTitle").value = `${S.data?.project?.title || ""} #shorts`.trim();
    if (!$("#ytDesc").value) $("#ytDesc").value = fbDefaultCaption();
  }
  $("#ytHistory").innerHTML = (s.history || []).map((h) => `
    <div class="item"><div class="grow"><div class="name">${esc(h.file)}</div>
    <div class="sub">${h.state === "SCHEDULED" ? "Scheduled " + new Date(h.scheduledAt).toLocaleString() : h.state === "PUBLIC" ? "Public" : esc(h.state.toLowerCase())} · ${esc(h.channel || "")} · ${new Date(h.at).toLocaleString()}</div></div>
    <a class="btn ghost" href="${esc(h.url)}" target="_blank" rel="noopener">Open ↗</a></div>`).join("");
}
$$("input[name=ytState]").forEach((r) => r.addEventListener("change", () => {
  const v = $("input[name=ytState]:checked").value;
  $("#ytWhen").hidden = v !== "schedule";
  $("#ytUpload").textContent = v === "schedule" ? "Schedule Short" : "Upload Short to YouTube";
}));
$("#ytSaveKeys").addEventListener("click", async () => {
  try { await api("POST", "/api/yt/config", { clientId: $("#ytClientId").value, clientSecret: $("#ytClientSecret").value }); $("#ytClientSecret").value = ""; toast("Saved. Now connect your channel."); refreshYt(); }
  catch (e) { toast(e.message, true); }
});
$("#ytDisconnect").addEventListener("click", async () => { if (!confirm("Disconnect YouTube? You can connect again any time.")) return; await api("POST", "/api/yt/disconnect"); refreshYt(); });
$("#ytUpload").addEventListener("click", async () => {
  const v = $("input[name=ytState]:checked").value, file = $("#ytFile").value, title = $("#ytTitle").value.trim(), when = $("#ytWhen").value;
  if (!file) return toast("Render a video first", true);
  if (!title) return toast("Add a title", true);
  if (v === "schedule" && !when) return toast("Pick a date and time", true);
  const verb = v === "schedule" ? `Schedule for ${new Date(when).toLocaleString()} on` : v === "public" ? "Upload publicly to" : `Upload as ${v} to`;
  if (!confirm(`${verb} "${$("#ytChannel").textContent}"?\n\n${file}\n\n${title}`)) return;
  $("#ytUpload").disabled = true;
  try {
    const { id } = await api("POST", "/api/jobs/yt-upload", { file, title, description: $("#ytDesc").value, privacy: v === "schedule" ? "private" : v, scheduledAt: v === "schedule" ? new Date(when).toISOString() : null });
    trackJob(id, "yt-upload");
  } catch (e) { $("#ytUpload").disabled = false; toast(e.message, true); }
});
(async function waitYt() { if (!S.data) return setTimeout(waitYt, 200); refreshYt(); })();
