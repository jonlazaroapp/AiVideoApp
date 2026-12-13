// Facebook Page publishing for Reel Studio: connect a Page once, then post renders as Reels.
// Uses Meta's official Graph API (Reels publishing: start → upload bytes → finish → poll status).
// Secrets: app/.env holds FB_APP_ID / FB_APP_SECRET; Page tokens are saved to app/.secrets/facebook.json (chmod 600).
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import https from "node:https";
import http from "node:http";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

export const SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts"];

export function createFacebook({ appDir, outputDir, port }) {
  // FB_STATE_DIR is only for testing against a mock Graph server; normally tokens and history live in the app.
  const SECRETS = process.env.FB_STATE_DIR || path.join(appDir, ".secrets");
  const STORE = path.join(SECRETS, "facebook.json");
  const HISTORY = process.env.FB_STATE_DIR ? path.join(SECRETS, "uploads.json") : path.join(outputDir, "uploads.json");
  const env = () => ({
    appId: process.env.FB_APP_ID || "",
    appSecret: process.env.FB_APP_SECRET || "",
    version: process.env.FB_GRAPH_VERSION || "v23.0",
    graph: (process.env.FB_GRAPH_BASE || "https://graph.facebook.com").replace(/\/$/, ""),
    rupload: (process.env.FB_RUPLOAD_BASE || "https://rupload.facebook.com").replace(/\/$/, ""),
    dialog: (process.env.FB_DIALOG_BASE || "https://www.facebook.com").replace(/\/$/, ""),
  });
  const redirectUri = () => `http://localhost:${port}/api/fb/callback`;
  const pendingStates = new Set();

  const load = async () => { try { return JSON.parse(await fsp.readFile(STORE, "utf8")); } catch { return null; } };
  const save = async (v) => {
    await fsp.mkdir(SECRETS, { recursive: true, mode: 0o700 });
    await fsp.writeFile(STORE, JSON.stringify(v, null, 1), { mode: 0o600 });
    await fsp.chmod(STORE, 0o600);
  };

  async function graph(method, pathname, params = {}) {
    const e = env();
    const u = new URL(`${e.graph}/${e.version}/${pathname.replace(/^\//, "")}`);
    let body;
    if (method === "GET") for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    else body = new URLSearchParams(params);
    const r = await fetch(u, { method, body });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) {
      const m = j.error ? `${j.error.message}${j.error.code ? ` (code ${j.error.code})` : ""}` : `HTTP ${r.status}`;
      throw new Error(`Facebook: ${m}`);
    }
    return j;
  }

  // Turns any user token into long-lived Page tokens (these don't expire) and saves them.
  async function connectWithUserToken(userToken) {
    const e = env();
    if (!e.appId || !e.appSecret) throw new Error("Add FB_APP_ID and FB_APP_SECRET to app/.env first (see docs/facebook-setup.md).");
    const ll = await graph("GET", "oauth/access_token", { grant_type: "fb_exchange_token", client_id: e.appId, client_secret: e.appSecret, fb_exchange_token: userToken });
    const me = await graph("GET", "me", { fields: "id,name", access_token: ll.access_token });
    const acc = await graph("GET", "me/accounts", { fields: "id,name,access_token,tasks", limit: "100", access_token: ll.access_token });
    const pages = (acc.data || []).filter((p) => p.access_token).map((p) => ({ id: p.id, name: p.name, token: p.access_token, tasks: p.tasks || [] }));
    if (!pages.length) throw new Error("Facebook: no Pages found. Make sure you picked your Page and allowed all permissions when connecting.");
    const prev = await load();
    const pageId = pages.find((p) => p.id === prev?.pageId)?.id
      || pages.find((p) => /midnight prompt/i.test(p.name))?.id || pages[0].id;
    await save({ user: { id: me.id, name: me.name }, pages, pageId, connectedAt: Date.now() });
    return status();
  }

  async function status() {
    const e = env(); const s = await load();
    return {
      configured: Boolean(e.appId && e.appSecret),
      connected: Boolean(s?.pages?.length),
      user: s?.user?.name || null,
      pages: (s?.pages || []).map((p) => ({ id: p.id, name: p.name })),
      pageId: s?.pageId || null,
      redirectUri: redirectUri(),
      scopes: SCOPES,
    };
  }

  function connectUrl() {
    const e = env();
    if (!e.appId) throw new Error("Add FB_APP_ID and FB_APP_SECRET to app/.env first.");
    const state = crypto.randomBytes(16).toString("hex"); pendingStates.add(state);
    const u = new URL(`${e.dialog}/${e.version}/dialog/oauth`);
    u.searchParams.set("client_id", e.appId);
    u.searchParams.set("redirect_uri", redirectUri());
    u.searchParams.set("state", state);
    // Apps that use "Facebook Login for Business" pass a configuration ID instead of a scope list.
    if (process.env.FB_LOGIN_CONFIG_ID) u.searchParams.set("config_id", process.env.FB_LOGIN_CONFIG_ID);
    else u.searchParams.set("scope", SCOPES.join(","));
    u.searchParams.set("response_type", "code");
    return u.toString();
  }

  async function callback(params) {
    if (params.get("error")) throw new Error(`Facebook: ${params.get("error_description") || params.get("error")}`);
    const state = params.get("state");
    if (!state || !pendingStates.delete(state)) throw new Error("Facebook: sign-in expired or didn't start from Reel Studio. Click Connect again.");
    const e = env();
    const t = await graph("GET", "oauth/access_token", { client_id: e.appId, client_secret: e.appSecret, redirect_uri: redirectUri(), code: params.get("code") || "" });
    return connectWithUserToken(t.access_token);
  }

  async function setPage(pageId) {
    const s = await load(); if (!s) throw new Error("Not connected");
    if (!s.pages.some((p) => p.id === pageId)) throw new Error("Unknown Page");
    s.pageId = pageId; await save(s); return status();
  }
  const disconnect = () => fsp.rm(STORE, { force: true }).then(status);

  const history = async () => { try { return JSON.parse(await fsp.readFile(HISTORY, "utf8")); } catch { return []; } };
  const addHistory = async (rec) => { const h = await history(); h.unshift(rec); await fsp.writeFile(HISTORY, JSON.stringify(h.slice(0, 200), null, 1) + "\n"); };

  function probe(file) {
    const r = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", file], { encoding: "utf8" });
    try { const j = JSON.parse(r.stdout); return { w: j.streams?.[0]?.width, h: j.streams?.[0]?.height, dur: Number(j.format?.duration) }; } catch { return {}; }
  }

  // Streams the file to rupload with byte-level progress.
  function uploadBytes(url, token, file, size, onProgress) {
    return new Promise((resolve, reject) => {
      const u = new URL(url);
      const lib = u.protocol === "http:" ? http : https;
      const req = lib.request(u, { method: "POST", headers: { Authorization: `OAuth ${token}`, offset: "0", file_size: String(size), "Content-Length": size, "Content-Type": "application/octet-stream" } }, (res) => {
        let d = ""; res.on("data", (c) => (d += c));
        res.on("end", () => {
          let j = {}; try { j = JSON.parse(d); } catch {}
          if (res.statusCode >= 300 || j.error || j.success === false) return reject(new Error(`Facebook upload: ${j.error?.message || j.debug_info?.message || `HTTP ${res.statusCode}`}`));
          resolve(j);
        });
      });
      req.on("error", reject);
      let sent = 0;
      const rs = fs.createReadStream(file);
      rs.on("data", (c) => { sent += c.length; onProgress(sent / size); });
      rs.on("error", reject);
      rs.pipe(req);
    });
  }

  // Returns a runJob step: posts `file` as a Reel on the selected Page.
  function uploadStep({ file, name, description, videoState = "PUBLISHED", scheduledAt }) {
    return async (job) => {
      const s = await load();
      const page = s?.pages?.find((p) => p.id === s.pageId);
      if (!page) throw new Error("Connect a Facebook Page first.");
      const st = await fsp.stat(file);
      const info = probe(file);
      job.log += `Page: ${page.name}\nFile: ${name} (${(st.size / 1e6).toFixed(1)} MB${info.dur ? `, ${info.dur.toFixed(1)}s, ${info.w}×${info.h}` : ""})\n`;
      if (info.dur && (info.dur < 3 || info.dur > 90)) throw new Error(`Facebook Reels must be 3–90 seconds; this video is ${info.dur.toFixed(1)}s.`);
      if (info.w && info.h && Math.abs(info.w / info.h - 9 / 16) > 0.02) job.log += "Note: Reels look best at 9:16 (1080×1920).\n";
      const fin = { video_state: videoState, description: description || "" };
      if (videoState === "SCHEDULED") {
        const t = Math.floor(new Date(scheduledAt).getTime() / 1000);
        const now = Date.now() / 1000;
        if (!t || t < now + 600 || t > now + 29 * 86400) throw new Error("Schedule time must be between 10 minutes and 29 days from now.");
        fin.scheduled_publish_time = String(t);
      }

      job.log += "1/4 Starting upload session…\n";
      const start = await graph("POST", `${page.id}/video_reels`, { upload_phase: "start", access_token: page.token });
      const videoId = start.video_id;
      const e = env();
      const upUrl = start.upload_url || `${e.rupload}/video-upload/${e.version}/${videoId}`;
      job.log += `2/4 Uploading video (id ${videoId})…\n`;
      await uploadBytes(upUrl, page.token, file, st.size, (f) => (job.progress = f * 0.8));
      job.log += "3/4 Publishing…\n";
      await graph("POST", `${page.id}/video_reels`, { upload_phase: "finish", video_id: videoId, access_token: page.token, ...fin });
      job.progress = 0.85;

      job.log += "4/4 Waiting for Facebook to process it…\n";
      let last = "", ok = false;
      for (let i = 0; i < 120; i++) {
        const v = await graph("GET", videoId, { fields: "status", access_token: page.token }).catch((err) => ({ err }));
        const status = v.status || {};
        const phases = ["uploading_phase", "processing_phase", "publishing_phase"].map((k) => `${k.split("_")[0]}: ${status[k]?.status || "–"}`).join(", ");
        if (phases !== last) { job.log += `   ${status.video_status || "…"} (${phases})\n`; last = phases; }
        const err = ["uploading_phase", "processing_phase", "publishing_phase"].map((k) => status[k]?.errors?.[0]?.message).find(Boolean);
        if (status.video_status === "error" || err) throw new Error(`Facebook processing failed: ${err || "unknown error"}`);
        const pub = status.publishing_phase?.status;
        if (status.video_status === "ready" || pub === "complete" || (videoState !== "PUBLISHED" && status.processing_phase?.status === "complete")) { ok = true; break; }
        job.progress = Math.min(0.99, 0.85 + i * 0.005);
        await new Promise((r) => setTimeout(r, 3000));
      }
      if (!ok) job.log += "Still processing on Facebook's side; it will appear on the Page when done.\n";
      const link = await graph("GET", videoId, { fields: "permalink_url", access_token: page.token }).then((x) => x.permalink_url).catch(() => null);
      const url = link ? (link.startsWith("http") ? link : `https://www.facebook.com${link}`) : `https://www.facebook.com/reel/${videoId}`;
      job.output = url; job.videoId = videoId;
      await addHistory({ platform: "facebook", file: name, page: page.name, videoId, url, state: videoState, scheduledAt: fin.scheduled_publish_time ? new Date(fin.scheduled_publish_time * 1000).toISOString() : null, at: new Date().toISOString() });
      job.log += `Done: ${url}\n`;
    };
  }

  return { status, connectUrl, callback, connectWithUserToken, setPage, disconnect, history, uploadStep };
}

// Minimal .env loader (KEY=VALUE lines, # comments). Existing env vars win.
export function loadEnv(file) {
  let text = ""; try { text = fs.readFileSync(file, "utf8"); } catch { return; }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (!m) continue;
    const v = m[2].replace(/^(['"])(.*)\1$/, "$2");
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  }
}
