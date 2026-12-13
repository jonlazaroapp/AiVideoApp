// Reel Studio — guided steps. Every launch starts here with nothing loaded.
// The current video lives only in this page's memory (W.slug); its files are in projects/<slug>/.
(() => {
  const q = (s) => document.querySelector(s);
  const call = async (method, url, body) => {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  };
  const html = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const say = (m, err) => (typeof toast === "function" ? toast(m, err) : alert(m));

  const W = { slug: null, proj: null, step: 1, keys: {}, voicesLoaded: false, busy: {} };

  /* ---------- view switching ---------- */
  function showWizard() { q("#editorApp").hidden = true; q("#wizard").hidden = false; }
  async function showEditor() {
    q("#wizard").hidden = true; q("#editorApp").hidden = false;
    if (typeof load === "function") await load();
    if (typeof refreshFb === "function") refreshFb();
    if (typeof refreshYt === "function") refreshYt();
  }
  q("#toSteps").onclick = showWizard;
  q("#wzEditorBtn").onclick = showEditor;
  q("#wzToEditor").onclick = showEditor;

  /* ---------- steps ---------- */
  const reached = () => {
    const p = W.proj;
    if (!p) return 1;
    if (p.video && p.post) return 7;
    if (p.video) return 6;
    if (p.voice) return 5;
    if (p.short) return 4;
    if (p.source) return 3;
    return 2;
  };
  function go(n) {
    if (n > reached()) return;
    W.step = n;
    document.querySelectorAll(".wz-step").forEach((s) => (s.hidden = Number(s.dataset.step) !== n));
    q("#wzKeys").hidden = true;
    q("#wzBatch").hidden = true; q("#stepper").hidden = false;
    paint();
    q(`#stepper li[data-step="${n}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
    if (n === 2) loadPodcastList();
    if (n === 4) loadVoices();
    if (n === 7) { loadFb(); loadYt(); }
  }
  function paint() {
    const r = reached(), p = W.proj;
    document.querySelectorAll("#stepper li").forEach((li) => {
      const n = Number(li.dataset.step);
      const done = (n === 1 && p) || (n === 2 && p?.source) || (n === 3 && p?.short) || (n === 4 && p?.voice) || (n === 5 && p?.video) || (n === 6 && p?.post) || (n === 7 && p?.uploads?.length);
      li.classList.toggle("current", n === W.step);
      li.classList.toggle("done", !!done && n !== W.step);
      li.classList.toggle("open", n <= r);
    });
    q("#wzTitle").textContent = p ? (p.short?.title || p.source?.title || "New video") : "New video";
    q("#wzEditorBtn").disabled = !p?.voice;
    // step 2
    q("#wzSrc").hidden = !p?.source;
    if (p?.source) q("#wzSrc").innerHTML = `<b class="ok">✓</b> <b>${html(p.source.title)}</b><div class="small muted">${html(p.source.show || "")}${p.source.words ? ` · ${p.source.words.toLocaleString()} words transcribed` : ""}</div>`;
    q("#wzTo3").disabled = !p?.source;
    // step 3
    // The script is written by Claude Code in chat (or by Claude in the app when the API has credits); no typing here.
    q("#wzShortBox").hidden = !p?.short;
    const canWrite = !!(W.keys.anthropic || W.keys.claudeCode);
    const sj = p?.scriptJob, writing = W.busy.short || sj?.status === "running";
    q("#wzShorten").hidden = !canWrite || writing;
    q("#wzHintField").hidden = !canWrite;
    q("#wzShortProg").hidden = !writing;
    q("#wzSelf3").hidden = !!p?.short || writing;
    q("#wzSelf3Text").innerHTML = sj?.status === "error" ? `<b>The script couldn't be written.</b> ${html(sj.error)}` : canWrite ? "<b>No script yet.</b> Click <b>Write short script</b>, or ask Claude Code in chat." : "<b>No script yet.</b> Ask Claude Code in chat to write it; it will appear here.";
    // the script is being written in the background (started when the podcast was picked): check again shortly
    clearTimeout(W.scriptPoll);
    if (sj?.status === "running" && !W.busy.short) W.scriptPoll = setTimeout(() => refresh().catch(() => {}), 3000);
    q("#wzShortSaveRow").hidden = true;
    ["#wzShortTitle", "#wzScript", "#wzHighlights", "#wzOutro"].forEach((s) => (q(s).readOnly = true));
    if (p?.short && !W.editingShort) {
      q("#wzSummary").textContent = p.short.summary || "";
      q("#wzShortTitle").value = p.short.title || "";
      q("#wzScript").value = p.short.script || "";
      q("#wzHighlights").value = (p.short.highlights || []).join(", ");
      q("#wzOutro").value = p.short.outroText || "";
      q("#wzHint").value = p.short.hint || q("#wzHint").value;
      countWords();
    }
    q("#wzShorten").textContent = p?.short ? "Rewrite script" : "Write short script";
    q("#wzTo4").disabled = !p?.short;
    // step 4
    q("#wzVoiceBox").hidden = !p?.voice;
    q("#wzTo5").disabled = !p?.voice;
    q("#wzToEditor").disabled = !p?.voice;
    q("#wzVoiceGo").textContent = p?.voice ? "Make voice-over again" : "Make voice-over";
    if (p?.voice) {
      const a = q("#wzAudio"), src = `/media/projects/${p.slug}/voice.mp3?v=${p.voice.createdAt}`;
      if (!a.src.endsWith(src)) a.src = src;
      const d = p.voice.duration || 0;
      const fit = d > 61 ? `<span class="bad">Too long for 60 seconds. Trim the script in step 3 and make it again.</span>`
        : d < 55 ? `<span class="warn">Shorter than the 59–60 second target. You can add a line in step 3.</span>` : `<span class="ok">Fits the 59–60 second target.</span>`;
      q("#wzVoiceInfo").innerHTML = `<b class="ok">✓</b> ${d.toFixed(1)} seconds · captions timed · ${fit}`;
    }
    paintLater(p);
    // missing-key notices
    const k = W.keys || {};
    q("#wzNeed4").hidden = !!k.elevenlabs;
  }
  function paintLater(p) {
    // step 5
    const plan = p?.plan?.scenes || [];
    q("#wzPlan").hidden = !plan.length;
    q("#wzPlan").innerHTML = plan.map((s) => `<li><b>${html(s.name)}</b> <span class="muted">${html(s.set.replace(/_/g, " "))}${s.characters?.length ? " · " + s.characters.map((c) => html(c.look)).join(" + ") : ""}${s.entity?.kind && s.entity.kind !== "none" ? " · " + html(s.entity.kind.replace(/_/g, " ")) + " at " + html(s.entity.place.replace(/_/g, " ")) : ""} · ${html(s.camera.replace(/_/g, " "))}</span></li>`).join("");
    q("#wzVideoGo").textContent = p?.video ? "Render again (same scenes)" : "Make video";
    if (!W.busy.video && p) { const st = p.style || "cartoon"; document.querySelectorAll('input[name="wzStyle"]').forEach((r) => (r.checked = r.value === st)); }
    q("#wzReplan").hidden = !plan.length;
    q("#wzVideoBox").hidden = !p?.video;
    q("#wzTo6").disabled = !p?.video;
    if (p?.video) {
      const v = q("#wzVideo"), src = `/media/output/${encodeURIComponent(p.video.file)}`;
      if (!v.src.endsWith(src)) v.src = src;
      q("#wzVideoInfo").innerHTML = `<b class="ok">✓</b> ${html(p.video.file)} · ${(p.video.duration || 0).toFixed(1)} seconds`;
    }
    // step 6
    q("#wzPostBox").hidden = !p?.post;
    q("#wzPostGo").textContent = p?.post ? "Write again" : "Write post text";
    if (p?.post && !W.editingPost) {
      q("#wzPostFb").value = p.post.facebook || "";
      q("#wzPostYtTitle").value = p.post.youtubeTitle || "";
      q("#wzPostYtDesc").value = p.post.youtubeDescription || "";
      q("#wzPostTt").value = p.post.tiktok || "";
      postCounts();
    }
    q("#wzTo7").disabled = !p?.post;
    // thumbnail
    q("#wzThumbCard").hidden = !p?.video;
    const t = p?.thumb;
    q("#wzThumbV").hidden = q("#wzThumbW").hidden = q("#wzThumbDlV").hidden = q("#wzThumbDlW").hidden = !t;
    if (t) {
      const v = `?v=${t.createdAt}`, fv = `/media/output/${encodeURIComponent(t.file)}`, fw = `/media/output/${encodeURIComponent(t.wideFile)}`;
      q("#wzThumbV img").src = fv + v; q("#wzThumbV").href = fv + v; q("#wzThumbDlV").href = fv;
      q("#wzThumbW img").src = fw + v; q("#wzThumbW").href = fw + v; q("#wzThumbDlW").href = fw;
    }
    if (!W.editingThumb) {
      q("#wzThumbText").value = t?.text || p?.post?.thumbnailText || "";
      q("#wzThumbHl").value = t?.highlight ?? p?.post?.thumbnailHighlight ?? "";
      const scenes = p?.plan?.scenes || [];
      q("#wzThumbScene").innerHTML = `<option value="-1">Auto (scariest scene with a ghost)</option>` + scenes.map((s, i) => `<option value="${i}">${i + 1}. ${html(s.name)}</option>`).join("");
      q("#wzThumbScene").value = String(t?.scene ?? -1);
    }
    q("#wzThumbGo").textContent = t ? "Remake thumbnail" : "Make thumbnail";
    // step 7
    q("#wzUpFile").innerHTML = p?.video ? `Video: <b>${html(p.video.file)}</b> · ${(p.video.duration || 0).toFixed(1)} s` : `<span class="warn">Make the video first (step 5).</span>`;
    q("#wzDownload").href = p?.video ? `/media/output/${encodeURIComponent(p.video.file)}` : "#";
    const where = { facebook: "Facebook", youtube: "YouTube" };
    const how = (u) => u.state === "DRAFT" ? "Saved as draft" : u.state === "SCHEDULED" ? "Scheduled" : u.state === "PRIVATE" ? "Uploaded (private)" : u.state === "UNLISTED" ? "Uploaded (unlisted)" : "Posted";
    q("#wzUploads").innerHTML = !(p?.uploads || []).length ? `<p class="muted small">Nothing posted yet.</p>` : p.uploads.map((u) => `<div class="item"><div class="grow"><div class="name">${how(u)} on ${where[u.platform] || html(u.platform)}</div><div class="sub">${html(u.file)} · ${new Date(u.at).toLocaleString()}</div></div>${u.url ? `<a class="btn ghost" href="${html(u.url)}" target="_blank" rel="noopener">Open ↗</a>` : ""}</div>`).join("");
  }
  document.querySelectorAll("#stepper li").forEach((li) => (li.onclick = () => li.classList.contains("open") && go(Number(li.dataset.step))));
  document.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => go(Number(b.dataset.go))));
  q("#wzTo3").onclick = () => go(3);
  q("#wzTo4").onclick = () => go(4);
  q("#wzTo5").onclick = () => go(5);
  q("#wzTo6").onclick = () => go(6);
  q("#wzTo7").onclick = async () => { if (W.editingPost) { try { await savePost(); } catch (e) { return say(e.message, true); } } go(7); };

  async function refresh() { if (W.slug) W.proj = await call("GET", `/api/wf/projects/${W.slug}`); paint(); }

  /* ---------- jobs ---------- */
  async function runJob(kind, opts, onTick) {
    const { id } = await call("POST", `/api/jobs/${kind}`, opts);
    for (;;) {
      await new Promise((r) => setTimeout(r, 1000));
      const j = await call("GET", `/api/jobs/${id}`).catch(() => null);
      if (!j) continue;
      onTick?.(j);
      if (j.status === "done") return j;
      if (j.status === "error") throw new Error((j.log.split("ERROR: ").pop() || "failed").trim());
    }
  }

  /* ---------- 1: start ---------- */
  q("#wzStart").onclick = q("#wzNewBtn").onclick = async () => {
    if (Object.values(W.busy).some(Boolean)) return say("Wait for the current step to finish.", true);
    W.proj = await call("POST", "/api/wf/projects"); W.slug = W.proj.slug;
    q("#wzPodUrl").value = ""; q("#wzHint").value = ""; W.editingShort = false; W.editingPost = false; W.editingThumb = false;
    showWizard(); go(2);
  };
  async function loadRecent() {
    const { projects } = await call("GET", "/api/wf/projects").catch(() => ({ projects: [] }));
    const list = projects.filter((p) => p.title !== "Untitled" || p.hasVoice);
    q("#wzRecentBox").hidden = !list.length;
    q("#wzRecent").innerHTML = list.map((p) => `<div class="item" data-slug="${html(p.slug)}"><div class="grow"><div class="name">${html(p.title)}</div><div class="sub">${new Date(p.createdAt).toLocaleString()}${p.hasVideo ? " · video ready" : p.hasVoice ? " · voice-over ready" : ""}</div></div></div>`).join("");
    q("#wzRecent").querySelectorAll(".item").forEach((el) => (el.onclick = async () => {
      W.slug = el.dataset.slug; W.editingShort = false; W.editingPost = false; W.editingThumb = false; await refresh(); go(reached());
    }));
  }

  /* ---------- 2: podcast ---------- */
  async function loadPodcastList() {
    const { podcasts } = await call("GET", "/api/podcasts").catch(() => ({ podcasts: [] }));
    const done = podcasts.filter((p) => p.status === "done");
    q("#wzPodPick").hidden = !done.length;
    q("#wzPodList").innerHTML = done.map((p) => `<option value="${html(p.slug)}">${html(p.title)}${p.show ? ` — ${html(p.show)}` : ""}</option>`).join("");
  }
  async function useSource(podSlug) {
    W.proj = await call("PUT", `/api/wf/projects/${W.slug}`, { source: { podcast: podSlug } });
    W.editingShort = false; paint();
  }
  q("#wzPodUse").onclick = () => useSource(q("#wzPodList").value).catch((e) => say(e.message, true));
  q("#wzPodGo").onclick = async () => {
    const url = q("#wzPodUrl").value.trim();
    if (!url) return say("Paste a podcast episode link first.", true);
    const btn = q("#wzPodGo"); btn.disabled = true; W.busy.pod = true;
    const prog = q("#wzPodProg"); prog.hidden = false;
    try {
      const j = await runJob("podcast", { url, language: q("#wzPodLang").value, model: "turbo" }, (j) => {
        const pct = Math.round((j.progress || 0) * 100);
        prog.querySelector("i").style.setProperty("--p", pct + "%");
        const lines = j.log.trim().split("\n").filter((l) => !/^\s*\d+%\|/.test(l) && !/frames\/s|iB\/s/.test(l));
        const t = j.log.match(/Transcribing… \d+%/g);
        q("#wzPodStep").textContent = (t ? t[t.length - 1] : lines[lines.length - 1] || "Starting…").slice(0, 120);
      });
      await useSource(j.slug);
      say("Transcript ready");
    } catch (e) { say(e.message, true); }
    finally { btn.disabled = false; prog.hidden = true; W.busy.pod = false; }
  };

  /* ---------- 3: short script ---------- */
  const words = () => q("#wzScript").value.split(/\s+/).filter(Boolean).length;
  function countWords() {
    const n = words(), sec = n / (W.proj?.wordsPerSec || 2.05);
    const cls = sec > 61 ? "bad" : sec < 52 ? "warn" : "ok";
    q("#wzWordCount").innerHTML = `· ${n} words · <span class="${cls}">about ${sec.toFixed(0)} seconds</span>`;
  }
  q("#wzScript").oninput = () => { W.editingShort = true; countWords(); q("#wzTo4").disabled = !W.proj?.short && !q("#wzScript").value.trim(); q("#wzShortSaved").textContent = "Unsaved edits"; };
  ["#wzShortTitle", "#wzHighlights", "#wzOutro"].forEach((s) => (q(s).oninput = () => { W.editingShort = true; q("#wzShortSaved").textContent = "Unsaved edits"; }));
  async function saveShort() {
    W.proj = await call("PUT", `/api/wf/projects/${W.slug}`, { short: {
      title: q("#wzShortTitle").value, script: q("#wzScript").value, outroText: q("#wzOutro").value,
      highlights: q("#wzHighlights").value.split(",").map((s) => s.trim()).filter(Boolean),
    } });
    W.editingShort = false; q("#wzShortSaved").textContent = "Saved"; paint();
  }
  q("#wzShortSave").onclick = () => saveShort().catch((e) => say(e.message, true));
  q("#wzShorten").onclick = async () => {
    if (W.proj?.short && W.editingShort && !confirm("Rewrite the script? Your unsaved edits will be replaced.")) return;
    const btn = q("#wzShorten"); btn.disabled = true; W.busy.short = true; q("#wzShortProg").hidden = false;
    try {
      await runJob("shorten", { project: W.slug, hint: q("#wzHint").value });
      W.editingShort = false; await refresh(); say("Short script ready");
    } catch (e) { say(e.message, true); await loadKeys(); }
    finally { btn.disabled = false; q("#wzShortProg").hidden = true; W.busy.short = false; }
  };
  q("#wzTo4").onclick = async () => { if (W.editingShort) { try { await saveShort(); } catch (e) { return say(e.message, true); } } go(4); };

  /* ---------- 4: voice-over ---------- */
  async function loadVoices() {
    if (W.voicesLoaded || !W.keys.elevenlabs) {
      if (!W.keys.elevenlabs) q("#wzVoice").innerHTML = `<option value="">Add your ElevenLabs key (Keys button)</option>`;
      return;
    }
    try {
      const v = await call("GET", "/api/wf/voices");
      const saved = localStorage.getItem("wzVoice") || v.defaultVoice;
      const has = v.voices.some((x) => x.id === saved);
      q("#wzVoice").innerHTML = (has ? "" : `<option value="${html(saved)}">Channel voice (${html(saved.slice(0, 6))}…)</option>`) +
        v.voices.map((x) => `<option value="${html(x.id)}">${html(x.name)}${x.labels ? ` — ${html(x.labels)}` : ""}</option>`).join("");
      q("#wzVoice").value = saved;
      q("#wzModel").innerHTML = v.models.map((m) => `<option>${html(m)}</option>`).join("");
      q("#wzModel").value = localStorage.getItem("wzModel") || v.models[0];
      W.voicesLoaded = true;
    } catch (e) { q("#wzVoice").innerHTML = `<option value="">${html(e.message)}</option>`; }
  }
  q("#wzVoice").onchange = () => localStorage.setItem("wzVoice", q("#wzVoice").value);
  q("#wzModel").onchange = () => localStorage.setItem("wzModel", q("#wzModel").value);
  q("#wzVoiceGo").onclick = async () => {
    if (!W.keys.elevenlabs) { openKeys(); return say("Add your ElevenLabs API key first.", true); }
    if (W.proj?.voice && !confirm("Make the voice-over again? This uses ElevenLabs credits again.")) return;
    const btn = q("#wzVoiceGo"); btn.disabled = true; W.busy.voice = true;
    const prog = q("#wzVoiceProg"); prog.hidden = false;
    try {
      await runJob("voice", { project: W.slug, voiceId: q("#wzVoice").value, modelId: q("#wzModel").value }, (j) => {
        const pct = Math.round((j.progress || 0) * 100);
        prog.querySelector("i").style.setProperty("--p", pct + "%");
        const t = j.log.match(/Timing the captions… \d+%/g);
        q("#wzVoiceStep").textContent = j.waiting ? "Waiting for another video to finish…" : t ? t[t.length - 1] : "ElevenLabs is reading the script…";
      });
      await refresh(); say("Voice-over ready");
    } catch (e) { say(e.message, true); }
    finally { btn.disabled = false; prog.hidden = true; W.busy.voice = false; }
  };

  /* ---------- 5: video ---------- */
  async function makeVideo(replan) {
    if (Object.values(W.busy).some(Boolean)) return say("Wait for the current step to finish.", true);
    const btns = [q("#wzVideoGo"), q("#wzReplan")]; btns.forEach((b) => (b.disabled = true)); W.busy.video = true;
    const prog = q("#wzVideoProg"); prog.hidden = false;
    let planShown = false;
    try {
      const style = document.querySelector('input[name="wzStyle"]:checked')?.value || "cartoon";
      await runJob("video", { project: W.slug, replan, style }, (j) => {
        const m = j.log.match(/Rendered \d+\/\d+/g);
        let pct = 5, label = "Claude is planning the scenes…";
        if (/describing the 6 paintings/.test(j.log)) { pct = 6; label = "Claude is describing the paintings…"; }
        const pm = j.log.match(/Painting scene (\d) of 6/g);
        if (pm) { const n = +pm[pm.length - 1].match(/\d/)[0]; pct = 6 + n * 5; label = `Painting scene ${n} of 6… (about 50 seconds each)`; }
        if (/Building the sound mix/.test(j.log)) { pct = 12; label = "Mixing sound…"; }
        if (/Bundl/.test(j.log)) { pct = 15; label = "Preparing the renderer…"; }
        if (m) { const [, a, b] = m[m.length - 1].match(/(\d+)\/(\d+)/); pct = 15 + Math.round((a / b) * 83); label = `Rendering frames… ${a} / ${b}`; }
        if (/Encoded|Stitch/.test(j.log)) label = "Finishing the file…";
        if (/Making thumbnails/.test(j.log)) { pct = 99; label = "Making the thumbnail…"; }
        if (j.waiting) label = "Waiting for another video to finish…";
        prog.querySelector("i").style.setProperty("--p", pct + "%");
        q("#wzVideoStep").textContent = label;
        if (!planShown && /Building the sound mix/.test(j.log)) { planShown = true; refresh().catch(() => {}); }
      });
      await refresh(); say("Video ready");
    } catch (e) { say(e.message, true); await refresh().catch(() => {}); }
    finally { btns.forEach((b) => (b.disabled = false)); prog.hidden = true; W.busy.video = false; }
  }
  q("#wzVideoGo").onclick = () => makeVideo(false);
  q("#wzReplan").onclick = () => confirm("Ask Claude for a new scene plan and render again?") && makeVideo(true);

  /* ---------- 6: post text ---------- */
  function postCounts() {
    q("#wzFbCount").textContent = `· ${q("#wzPostFb").value.length} / 2200`;
    q("#wzYtCount").textContent = `· ${q("#wzPostYtTitle").value.length} / 100`;
  }
  ["#wzPostFb", "#wzPostYtTitle", "#wzPostYtDesc", "#wzPostTt"].forEach((s) => (q(s).oninput = () => { W.editingPost = true; postCounts(); q("#wzPostSaved").textContent = "Unsaved edits"; }));
  async function savePost() {
    W.proj = await call("PUT", `/api/wf/projects/${W.slug}`, { post: {
      facebook: q("#wzPostFb").value, youtubeTitle: q("#wzPostYtTitle").value, youtubeDescription: q("#wzPostYtDesc").value, tiktok: q("#wzPostTt").value,
    } });
    W.editingPost = false; q("#wzPostSaved").textContent = "Saved"; paint();
  }
  q("#wzPostSave").onclick = () => savePost().catch((e) => say(e.message, true));
  q("#wzPostGo").onclick = async () => {
    if (W.proj?.post && W.editingPost && !confirm("Write again? Your unsaved edits will be replaced.")) return;
    const btn = q("#wzPostGo"); btn.disabled = true; W.busy.post = true; q("#wzPostProg").hidden = false;
    try { await runJob("posttext", { project: W.slug }); W.editingPost = false; W.editingThumb = false; await refresh(); say(W.proj?.thumb ? "Post text and thumbnail ready" : "Post text ready"); }
    catch (e) { say(e.message, true); }
    finally { btn.disabled = false; q("#wzPostProg").hidden = true; W.busy.post = false; }
  };
  document.querySelectorAll(".copy").forEach((b) => (b.onclick = async (ev) => {
    ev.preventDefault();
    const el = q(b.dataset.copy);
    try { await navigator.clipboard.writeText(el.value); } catch { el.select(); document.execCommand("copy"); }
    say("Copied");
  }));

  /* ---------- 6b: thumbnail ---------- */
  ["#wzThumbText", "#wzThumbHl", "#wzThumbScene"].forEach((s) => (q(s).oninput = () => (W.editingThumb = true)));
  q("#wzThumbGo").onclick = async () => {
    if (Object.values(W.busy).some(Boolean)) return say("Wait for the current step to finish.", true);
    const btn = q("#wzThumbGo"); btn.disabled = true; W.busy.thumb = true; q("#wzThumbProg").hidden = false;
    try {
      await runJob("thumbnail", { project: W.slug, text: q("#wzThumbText").value, highlight: q("#wzThumbHl").value, scene: Number(q("#wzThumbScene").value) });
      W.editingThumb = false; await refresh(); say("Thumbnail ready");
    } catch (e) { say(e.message, true); }
    finally { btn.disabled = false; q("#wzThumbProg").hidden = true; W.busy.thumb = false; }
  };

  /* ---------- 7: upload ---------- */
  async function loadFb() {
    const s = await call("GET", "/api/fb/status").catch(() => null);
    const on = !!s?.connected;
    q("#wzFbOff").hidden = on; q("#wzFbOn").hidden = !on;
    if (on) q("#wzFbPage").textContent = ((s.pages || []).find((x) => x.id === s.pageId) || s.pages?.[0] || {}).name || "—";
    q("#wzFbGo").disabled = !W.proj?.video;
  }
  q("#wzFbSetup").onclick = async () => { await showEditor(); document.querySelector('.rail button[data-tab="exports"]')?.click(); };
  document.querySelectorAll("input[name=wzFbState]").forEach((r) => (r.onchange = () => {
    const v = q("input[name=wzFbState]:checked").value;
    q("#wzFbWhen").hidden = v !== "SCHEDULED";
    q("#wzFbGo").textContent = v === "DRAFT" ? "Save Reel as draft" : v === "SCHEDULED" ? "Schedule Reel" : "Post Reel to Facebook";
  }));
  q("#wzFbGo").onclick = async () => {
    const p = W.proj; if (!p?.video) return say("Make the video first.", true);
    if (W.editingPost) { try { await savePost(); } catch (e) { return say(e.message, true); } }
    const videoState = q("input[name=wzFbState]:checked").value;
    const when = q("#wzFbWhen").value;
    if (videoState === "SCHEDULED" && !when) return say("Pick a date and time.", true);
    const verb = videoState === "DRAFT" ? "Save as a draft on" : videoState === "SCHEDULED" ? `Schedule for ${new Date(when).toLocaleString()} on` : "Post publicly to";
    if (!confirm(`${verb} "${q("#wzFbPage").textContent}"?\n\n${p.video.file}\n\n${(W.proj.post?.facebook || "").slice(0, 300)}`)) return;
    const btn = q("#wzFbGo"); btn.disabled = true; W.busy.fb = true;
    const prog = q("#wzFbProg"); prog.hidden = false;
    try {
      await runJob("fb-upload", { project: W.slug, file: p.video.file, description: W.proj.post?.facebook || "", videoState, scheduledAt: when ? new Date(when).toISOString() : null }, (j) => {
        prog.querySelector("i").style.setProperty("--p", Math.round((j.progress || 0) * 100) + "%");
        const lines = j.log.trim().split("\n"); q("#wzFbStep").textContent = lines[lines.length - 1].trim().slice(0, 100);
      });
      await refresh(); say(videoState === "DRAFT" ? "Saved as draft on Facebook" : videoState === "SCHEDULED" ? "Scheduled on Facebook" : "Posted to Facebook");
    } catch (e) { say(e.message, true); }
    finally { btn.disabled = false; prog.hidden = true; W.busy.fb = false; }
  };
  /* ---------- 7b: YouTube ---------- */
  async function loadYt() {
    const s = await call("GET", "/api/yt/status").catch(() => null);
    q("#wzYtSetup").hidden = !s || s.configured;
    q("#wzYtConnect").hidden = !s?.configured || s.connected;
    q("#wzYtOn").hidden = !s?.connected;
    if (s?.connected) q("#wzYtChannel").textContent = s.channel?.title || "—";
    q("#wzYtGo").disabled = !W.proj?.video;
  }
  window.wzRefreshUpload = () => { if (W.step === 7) { loadFb(); loadYt(); } };
  q("#wzYtSaveKeys").onclick = async () => {
    try {
      await call("POST", "/api/yt/config", { clientId: q("#wzYtClientId").value, clientSecret: q("#wzYtClientSecret").value });
      q("#wzYtClientSecret").value = ""; say("Saved. Now connect your channel."); loadYt();
    } catch (e) { say(e.message, true); }
  };
  q("#wzYtDisconnect").onclick = async () => {
    if (!confirm("Disconnect YouTube? You can connect again any time.")) return;
    await call("POST", "/api/yt/disconnect").catch(() => {}); loadYt();
  };
  document.querySelectorAll("input[name=wzYtState]").forEach((r) => (r.onchange = () => {
    const v = q("input[name=wzYtState]:checked").value;
    q("#wzYtWhen").hidden = v !== "schedule";
    q("#wzYtGo").textContent = v === "schedule" ? "Schedule Short" : "Upload Short to YouTube";
  }));
  q("#wzYtGo").onclick = async () => {
    const p = W.proj; if (!p?.video) return say("Make the video first.", true);
    if (W.editingPost) { try { await savePost(); } catch (e) { return say(e.message, true); } }
    const title = (W.proj.post?.youtubeTitle || "").trim();
    if (!title) return say("Add a YouTube title in step 6 first.", true);
    const v = q("input[name=wzYtState]:checked").value;
    const when = q("#wzYtWhen").value;
    if (v === "schedule" && !when) return say("Pick a date and time.", true);
    const verb = v === "schedule" ? `Schedule for ${new Date(when).toLocaleString()} on` : v === "public" ? "Upload publicly to" : `Upload as ${v} to`;
    if (!confirm(`${verb} "${q("#wzYtChannel").textContent}"?\n\n${p.video.file}\n\n${title}`)) return;
    const btn = q("#wzYtGo"); btn.disabled = true; W.busy.yt = true;
    const prog = q("#wzYtProg"); prog.hidden = false;
    try {
      const j = await runJob("yt-upload", { project: W.slug, file: p.video.file, title, description: W.proj.post?.youtubeDescription || "", tags: W.proj.post?.hashtags || [],
        privacy: v === "schedule" ? "private" : v, scheduledAt: v === "schedule" ? new Date(when).toISOString() : null }, (j) => {
        prog.querySelector("i").style.setProperty("--p", Math.round((j.progress || 0) * 100) + "%");
        const lines = j.log.trim().split("\n"); q("#wzYtStep").textContent = lines[lines.length - 1].trim().slice(0, 100);
      });
      await refresh();
      const kept = /kept this video private/.test(j.log);
      say(kept ? "Uploaded, but YouTube kept it private. Make it public in YouTube Studio." : v === "schedule" ? "Scheduled on YouTube" : "Uploaded to YouTube", kept);
    } catch (e) { say(e.message, true); }
    finally { btn.disabled = false; prog.hidden = true; W.busy.yt = false; }
  };

  q("#wzDone").onclick = () => q("#wzStart").click();

  /* ---------- keys ---------- */
  async function loadKeys() {
    W.keys = await call("GET", "/api/wf/keys").catch(() => ({}));
    q("#keyAnthropicState").textContent = W.keys.anthropicNoCredits ? "· saved, but the account has no API credits" : W.keys.anthropic ? "· saved" : "· not set";
    q("#keyElevenState").textContent = W.keys.elevenlabs ? "· saved" : "· not set";
    paint();
  }
  function openKeys() { q("#wzKeys").hidden = false; q("#wzKeys").scrollIntoView({ behavior: "smooth" }); }
  q("#wzKeysBtn").onclick = () => (q("#wzKeys").hidden ? openKeys() : (q("#wzKeys").hidden = true));
  document.querySelectorAll("[data-keys]").forEach((b) => (b.onclick = openKeys));
  q("#keysClose").onclick = () => (q("#wzKeys").hidden = true);
  q("#keysSave").onclick = async () => {
    try {
      await call("POST", "/api/wf/keys", { anthropic: q("#keyAnthropic").value, elevenlabs: q("#keyEleven").value });
      q("#keyAnthropic").value = ""; q("#keyEleven").value = "";
      W.voicesLoaded = false; await loadKeys(); q("#wzKeys").hidden = true; say("Keys saved");
      if (W.step === 4) loadVoices();
    } catch (e) { say(e.message, true); }
  };

  /* ---------- for batch.js ---------- */
  window.wzOpen = async (slug) => {
    if (Object.values(W.busy).some(Boolean)) return say("Wait for the current step to finish.", true);
    W.slug = slug; W.editingShort = false; W.editingPost = false; W.editingThumb = false;
    showWizard(); await refresh(); go(reached());
  };
  window.wzBack = () => { showWizard(); go(W.step); };
  window.wzVoicePick = () => ({ voiceId: localStorage.getItem("wzVoice") || undefined, modelId: localStorage.getItem("wzModel") || undefined });

  /* ---------- boot: always a fresh start ---------- */
  showWizard(); go(1); loadKeys(); loadRecent();
  if (new URLSearchParams(location.search).has("fb") || new URLSearchParams(location.search).has("fbError")) showEditor();
})();
