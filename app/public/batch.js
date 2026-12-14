// Reel Studio — batches: make several videos at once (server side: app/batch.mjs).
(() => {
  const q = (s, el = document) => el.querySelector(s);
  const call = async (method, url, body) => {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  };
  const html = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const say = (m, err) => (typeof toast === "function" ? toast(m, err) : alert(m));

  const B = { id: localStorage.getItem("batchId") || null, data: null, podcasts: [], timer: null, dirty: new Set() };

  const STAGE = { queued: "In line", podcast: "Transcribing the podcast", shorten: "Writing the script", review: "Ready for you to read", posttext: "Writing title & post text", voice: "Making the voice-over", video: "Painting & rendering the video", "fb-upload": "Saving the Facebook draft", "yt-upload": "Uploading to YouTube", done: "Done" };
  const STATUS = { running: "Working…", review: "Scripts are ready. Read and edit them, then continue.", done: "All done", "finished with errors": "Finished, but some videos failed", cancelled: "Cancelled" };

  /* ---------- open / close ---------- */
  async function open() {
    document.querySelectorAll(".wz-step").forEach((s) => (s.hidden = true));
    q("#wzKeys").hidden = true; q("#stepper").hidden = true; q("#wzBatch").hidden = false;
    q("#editorApp").hidden = true; q("#wizard").hidden = false;
    const { voiceId, modelId } = window.wzVoicePick?.() || {};
    q("#bVoiceNote").textContent = `Voice-overs use ${voiceId ? "the voice picked in step 4" : "the channel voice"}${modelId ? ` (${modelId})` : ""}. To change it, pick a voice in step 4 of any video first.`;
    await loadPodcasts();
    if (!q("#bRows").children.length) addRow();
    loadExisting(); loadPast();
    if (B.id) await poll(); else showForm();
  }
  q("#wzBatchBtn").onclick = open;
  q("#wzBatchStart").onclick = open;
  q("#bClose").onclick = () => { clearTimeout(B.timer); window.wzBack?.(); };

  function showForm() { q("#bForm").hidden = false; q("#bRun").hidden = true; }
  q("#bNew").onclick = () => { B.id = null; B.data = null; localStorage.removeItem("batchId"); clearTimeout(B.timer); q("#bRows").innerHTML = ""; addRow(); loadExisting(); showForm(); };

  /* ---------- the form ---------- */
  async function loadPodcasts() {
    const { podcasts } = await call("GET", "/api/podcasts").catch(() => ({ podcasts: [] }));
    B.podcasts = podcasts.filter((p) => p.status === "done");
  }
  function addRow(prev) {
    const row = document.createElement("div");
    row.className = "b-row";
    row.innerHTML = `<span class="b-n"></span>
      <select class="b-src"><option value="">Paste a podcast link…</option>${B.podcasts.map((p) => `<option value="${html(p.slug)}">${html(p.title)}${p.show ? ` — ${html(p.show)}` : ""}</option>`).join("")}</select>
      <input class="b-url" placeholder="https://open.spotify.com/episode/…" spellcheck="false" />
      <input class="b-hint" placeholder="Which story? (optional)" spellcheck="false" />
      <button class="btn ghost b-del" title="Remove">✕</button>`;
    const src = q(".b-src", row), url = q(".b-url", row);
    src.onchange = () => (url.hidden = !!src.value);
    if (prev) src.value = q(".b-src", prev).value;
    else if (B.podcasts.length) src.value = B.podcasts[0].slug;
    url.hidden = !!src.value;
    q(".b-del", row).onclick = () => { row.remove(); number(); };
    q("#bRows").append(row); number();
  }
  const number = () => [...q("#bRows").children].forEach((r, i) => (q(".b-n", r).textContent = i + 1));
  // a new row starts on the same episode as the last one: handy for several stories from one episode
  q("#bAdd").onclick = () => addRow(q("#bRows").lastElementChild);

  async function loadExisting() {
    const { projects } = await call("GET", "/api/wf/projects").catch(() => ({ projects: [] }));
    const open = projects.filter((p) => !p.hasVideo && p.title !== "Untitled");
    q("#bExistingBox").hidden = !open.length;
    q("#bExisting").innerHTML = open.map((p) => `<label class="item"><input type="checkbox" value="${html(p.slug)}" /><div class="grow"><div class="name">${html(p.title)}</div><div class="sub">${new Date(p.createdAt).toLocaleString()}${p.hasVoice ? " · voice-over ready" : ""}</div></div></label>`).join("");
  }

  q("#bStartBtn").onclick = async () => {
    const items = [];
    for (const r of q("#bRows").children) {
      const src = q(".b-src", r).value, url = q(".b-url", r).value.trim(), hint = q(".b-hint", r).value.trim();
      if (src) items.push({ podcast: src, hint });
      else if (url) items.push({ url, hint });
    }
    for (const c of q("#bExisting").querySelectorAll("input:checked")) items.push({ project: c.value });
    if (!items.length) return say("Add at least one video: pick an episode or paste a link.", true);
    const steps = Object.fromEntries([...document.querySelectorAll(".b-steps input")].map((c) => [c.dataset.step, c.checked]));
    const btn = q("#bStartBtn"); btn.disabled = true;
    try {
      const b = await call("POST", "/api/batches", { items, steps, review: false, style: "painted", language: q("#bLang").value, ...(window.wzVoicePick?.() || {}) });
      B.id = b.id; localStorage.setItem("batchId", b.id); B.dirty.clear(); q("#bItems").innerHTML = "";
      show(b); schedule();
      say(`Batch started: ${b.items.length} video${b.items.length > 1 ? "s" : ""}`);
    } catch (e) { say(e.message, true); }
    finally { btn.disabled = false; }
  };

  /* ---------- a running batch ---------- */
  async function poll() {
    clearTimeout(B.timer);
    try { show(await call("GET", `/api/batches/${B.id}`)); }
    catch { B.id = null; localStorage.removeItem("batchId"); return showForm(); }
    schedule();
  }
  function schedule() {
    clearTimeout(B.timer);
    if (!q("#wzBatch").hidden && ["running", "review"].includes(B.data?.status)) B.timer = setTimeout(poll, 2000);
  }

  function show(b) {
    const was = B.data?.status;
    B.data = b;
    q("#bForm").hidden = true; q("#bRun").hidden = false;
    const done = b.items.filter((i) => i.status === "done").length;
    q("#bRunStatus").textContent = `${STATUS[b.status] || b.status} · ${done} of ${b.items.length} done`;
    q("#bProceed").hidden = b.status !== "review" && !(b.status === "running" && b.items.some((i) => i.status === "review"));
    q("#bCancel").hidden = !["running", "review"].includes(b.status);
    q("#bRetry").hidden = !b.items.some((i) => i.status === "error") || b.status === "running";
    const s = b.options.steps;
    q("#bRunHint").textContent = `Steps: ${[s.script && "script", s.post && "post text", s.voice && "voice-over", s.video && `${b.options.style} video`, s.facebook && "Facebook draft", s.youtube && "YouTube (public)"].filter(Boolean).join(" → ")}. While a batch is working, leave the editor alone: each video takes it over while it's being made.`;
    for (const it of b.items) item(it);
    if (was && was !== b.status && !["running", "review"].includes(b.status)) { say(STATUS[b.status] || b.status, b.status !== "done"); loadPast(); }
  }

  function item(it) {
    let el = q(`#bItems [data-n="${it.n}"]`);
    if (!el) {
      el = document.createElement("div");
      el.className = "b-item"; el.dataset.n = it.n;
      el.innerHTML = `<div class="b-top"><span class="b-n">${it.n + 1}</span><div class="grow"><div class="name"></div><div class="sub"></div></div><span class="b-chip"></span><button class="btn ghost b-open">Open</button></div>
        <div class="wz-progress"><div class="bar"><i></i></div></div>
        <div class="b-note warn small"></div>
        <div class="b-err bad small"></div>
        <div class="b-edit" hidden>
          <label class="field">Title<input class="b-title" spellcheck="false" /></label>
          <label class="field">Script <span class="muted b-wc"></span><textarea class="b-script" rows="8" spellcheck="false"></textarea></label>
          <div class="row"><button class="btn b-save">Save edits</button><span class="muted small b-saved"></span></div>
        </div>
        <div class="b-done small"></div>`;
      q(".b-open", el).onclick = () => window.wzOpen?.(el.dataset.slug);
      const mark = () => { B.dirty.add(it.n); q(".b-saved", el).textContent = "Unsaved edits"; count(el); };
      q(".b-title", el).oninput = mark; q(".b-script", el).oninput = mark;
      q(".b-save", el).onclick = () => saveScript(el, it.n).catch((e) => say(e.message, true));
      q("#bItems").append(el);
    }
    el.dataset.slug = it.slug;
    el.classList.toggle("is-error", it.status === "error");
    el.classList.toggle("is-done", it.status === "done");
    q(".name", el).textContent = it.title;
    q(".sub", el).textContent = [it.source !== it.title && it.source, it.hint && `story: ${it.hint}`, it.short && `${it.short.words} words · about ${Math.round(it.short.estSeconds)}s`].filter(Boolean).join(" · ");
    const stage = STAGE[it.stage] || it.stage;
    q(".b-chip", el).textContent = it.status === "error" ? "Failed" : it.status === "waiting" || it.queued ? `Waiting: ${stage.toLowerCase()}` : stage;
    q(".b-chip", el).className = `b-chip ${it.status}`;
    const working = it.status === "working" || it.status === "waiting";
    const prog = q(".wz-progress", el);
    prog.hidden = !working;
    const bar = q(".bar", prog);
    bar.classList.toggle("indeterminate", it.progress == null || it.queued);
    q("i", bar).style.setProperty("--p", `${Math.round((it.progress || 0) * 100)}%`);
    q(".b-err", el).textContent = it.status === "error" ? it.error || "Failed" : "";
    q(".b-note", el).textContent = it.status === "error" || it.status === "done" ? "" : it.note || "";
    // scripts can be edited while the batch waits for review
    const edit = q(".b-edit", el);
    edit.hidden = !(it.status === "review" && it.short);
    if (!edit.hidden && !B.dirty.has(it.n)) { q(".b-title", el).value = it.short.title; q(".b-script", el).value = it.short.script; q(".b-saved", el).textContent = ""; count(el); }
    const ups = (it.uploads || []).map((u) => { const name = u.platform === "facebook" ? "Facebook" : "YouTube", state = String(u.state || "").toLowerCase(); return u.url ? `<a href="${html(u.url)}" target="_blank" rel="noopener">${name} (${html(state)})</a>` : `${name} (${html(state)})`; });
    q(".b-done", el).innerHTML = it.video ? [`<a href="/media/output/${encodeURIComponent(it.video)}" target="_blank" rel="noopener">${html(it.video)}</a>`, ...ups].join(" · ") : "";
  }
  function count(el) {
    const n = q(".b-script", el).value.split(/\s+/).filter(Boolean).length, sec = n / 2.05;
    q(".b-wc", el).innerHTML = `· ${n} words · <span class="${sec > 61 ? "bad" : sec < 52 ? "warn" : "ok"}">about ${sec.toFixed(0)} seconds</span>`;
  }
  async function saveScript(el, n) {
    await call("PUT", `/api/wf/projects/${el.dataset.slug}`, { short: { title: q(".b-title", el).value, script: q(".b-script", el).value } });
    B.dirty.delete(n); q(".b-saved", el).textContent = "Saved";
  }

  q("#bProceed").onclick = async () => {
    try {
      // save any unsaved script edits first, so the voice-overs read the edited scripts
      for (const n of [...B.dirty]) await saveScript(q(`#bItems [data-n="${n}"]`), n);
      show(await call("POST", `/api/batches/${B.id}/proceed`)); schedule();
    } catch (e) { say(e.message, true); }
  };
  q("#bCancel").onclick = async () => {
    if (!confirm("Cancel the batch? Steps already running finish first; nothing else starts.")) return;
    try { show(await call("POST", `/api/batches/${B.id}/cancel`)); } catch (e) { say(e.message, true); }
  };
  q("#bRetry").onclick = async () => {
    try { show(await call("POST", `/api/batches/${B.id}/retry`)); schedule(); } catch (e) { say(e.message, true); }
  };

  /* ---------- earlier batches ---------- */
  async function loadPast() {
    const { batches } = await call("GET", "/api/batches").catch(() => ({ batches: [] }));
    q("#bPastBox").hidden = !batches.length;
    q("#bPast").innerHTML = batches.map((b) => `<div class="item" data-id="${html(b.id)}"><div class="grow"><div class="name">${new Date(b.createdAt).toLocaleString()} · ${b.count} video${b.count > 1 ? "s" : ""}</div><div class="sub">${html(STATUS[b.status] || b.status)} · ${b.done} done${b.errors ? ` · ${b.errors} failed` : ""}</div></div></div>`).join("");
    q("#bPast").querySelectorAll(".item").forEach((el) => (el.onclick = () => {
      B.id = el.dataset.id; localStorage.setItem("batchId", B.id); B.dirty.clear(); q("#bItems").innerHTML = ""; poll();
    }));
  }
})();
