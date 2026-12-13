// YouTube publishing for Reel Studio: connect a channel once, then upload renders as Shorts.
// Uses Google's official OAuth 2.0 (desktop-app client, loopback redirect, PKCE) and the
// YouTube Data API v3 resumable upload (videos.insert).
// Secrets: app/.env holds YT_CLIENT_ID / YT_CLIENT_SECRET; tokens go to app/.secrets/youtube.json (chmod 600).
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import https from "node:https";
import http from "node:http";
import crypto from "node:crypto";

export const YT_SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];

export function createYouTube({ appDir, outputDir, port }) {
  // YT_STATE_DIR and the *_BASE variables are only for testing against a mock Google server.
  const SECRETS = process.env.YT_STATE_DIR || path.join(appDir, ".secrets");
  const STORE = path.join(SECRETS, "youtube.json");
  const HISTORY = process.env.YT_STATE_DIR ? path.join(SECRETS, "uploads.json") : path.join(outputDir, "uploads.json");
  const env = () => ({
    clientId: process.env.YT_CLIENT_ID || "",
    clientSecret: process.env.YT_CLIENT_SECRET || "",
    auth: process.env.YT_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth",
    token: process.env.YT_TOKEN_URL || "https://oauth2.googleapis.com/token",
    api: (process.env.YT_API_BASE || "https://www.googleapis.com").replace(/\/$/, ""),
  });
  const redirectUri = () => `http://127.0.0.1:${port}/api/yt/callback`;
  const pending = new Map(); // state → PKCE verifier

  const load = async () => { try { return JSON.parse(await fsp.readFile(STORE, "utf8")); } catch { return null; } };
  const save = async (v) => {
    await fsp.mkdir(SECRETS, { recursive: true, mode: 0o700 });
    await fsp.writeFile(STORE, JSON.stringify(v, null, 1), { mode: 0o600 });
    await fsp.chmod(STORE, 0o600);
  };

  async function tokenRequest(params) {
    const e = env();
    const r = await fetch(e.token, { method: "POST", body: new URLSearchParams({ client_id: e.clientId, client_secret: e.clientSecret, ...params }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) {
      if (j.error === "invalid_grant") throw new Error("YouTube: the connection expired or was removed. Click Connect YouTube again.");
      throw new Error(`YouTube sign-in: ${j.error_description || j.error || `HTTP ${r.status}`}`);
    }
    return j;
  }

  // Returns a fresh access token, refreshing it with the saved refresh token when needed.
  async function accessToken() {
    const s = await load();
    if (!s?.refreshToken) throw new Error("YouTube isn't connected. Click Connect YouTube first.");
    if (s.accessToken && s.expiresAt > Date.now() + 60_000) return s.accessToken;
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: s.refreshToken });
    s.accessToken = t.access_token; s.expiresAt = Date.now() + (t.expires_in || 3600) * 1000;
    await save(s);
    return s.accessToken;
  }

  async function api(method, pathname, { params = {}, token } = {}) {
    const u = new URL(`${env().api}${pathname}`);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    const r = await fetch(u, { method, headers: { Authorization: `Bearer ${token || (await accessToken())}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(`YouTube: ${explain(j.error) || `HTTP ${r.status}`}`);
    return j;
  }
  const explain = (err) => {
    if (!err) return "";
    const reason = err.errors?.[0]?.reason || err.status || "";
    if (/quotaExceeded|uploadLimitExceeded/.test(reason)) return "today's upload limit for your Google project is used up. Try again tomorrow.";
    if (/youtubeSignupRequired/.test(reason)) return "this Google account has no YouTube channel yet. Create one on youtube.com first.";
    return `${err.message || reason}${reason && !String(err.message).includes(reason) ? ` (${reason})` : ""}`;
  };

  function connectUrl() {
    const e = env();
    if (!e.clientId || !e.clientSecret) throw new Error("Add your Google OAuth client ID and secret first (see docs/youtube-setup.md).");
    const state = crypto.randomBytes(16).toString("hex");
    const verifier = crypto.randomBytes(32).toString("base64url");
    pending.set(state, verifier);
    const u = new URL(e.auth);
    u.searchParams.set("client_id", e.clientId);
    u.searchParams.set("redirect_uri", redirectUri());
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", YT_SCOPES.join(" "));
    u.searchParams.set("access_type", "offline");
    u.searchParams.set("prompt", "consent");
    u.searchParams.set("state", state);
    u.searchParams.set("code_challenge", crypto.createHash("sha256").update(verifier).digest("base64url"));
    u.searchParams.set("code_challenge_method", "S256");
    return u.toString();
  }

  async function callback(params) {
    if (params.get("error")) throw new Error(params.get("error") === "access_denied" ? "YouTube: access wasn't allowed. Click Connect YouTube to try again." : `YouTube: ${params.get("error")}`);
    const state = params.get("state");
    const verifier = state && pending.get(state);
    if (!verifier) throw new Error("YouTube: sign-in expired or didn't start from Reel Studio. Click Connect YouTube again.");
    pending.delete(state);
    const t = await tokenRequest({ grant_type: "authorization_code", code: params.get("code") || "", code_verifier: verifier, redirect_uri: redirectUri() });
    if (!t.refresh_token) throw new Error("YouTube: Google didn't return a lasting connection. Remove Reel Studio at myaccount.google.com → Security → Third-party connections, then connect again.");
    const granted = String(t.scope || "").split(" ");
    if (!granted.includes(YT_SCOPES[0])) throw new Error("YouTube: upload permission wasn't allowed. Connect again and tick \"Manage your YouTube videos\".");
    const ch = await api("GET", "/youtube/v3/channels", { params: { part: "snippet", mine: "true" }, token: t.access_token });
    const c = ch.items?.[0];
    if (!c) throw new Error("YouTube: this Google account has no YouTube channel. Pick the account that owns your channel.");
    await save({ refreshToken: t.refresh_token, accessToken: t.access_token, expiresAt: Date.now() + (t.expires_in || 3600) * 1000,
      channel: { id: c.id, title: c.snippet?.title || "Your channel" }, connectedAt: Date.now() });
    return status();
  }

  async function status() {
    const e = env(); const s = await load();
    return { configured: Boolean(e.clientId && e.clientSecret), connected: Boolean(s?.refreshToken), channel: s?.channel || null, redirectUri: redirectUri() };
  }
  async function disconnect() {
    const s = await load();
    if (s?.refreshToken) await fetch(`${process.env.YT_REVOKE_URL || "https://oauth2.googleapis.com/revoke"}?token=${encodeURIComponent(s.refreshToken)}`, { method: "POST" }).catch(() => {});
    await fsp.rm(STORE, { force: true });
    return status();
  }

  const history = async () => { try { return JSON.parse(await fsp.readFile(HISTORY, "utf8")); } catch { return []; } };
  const addHistory = async (rec) => { const h = await history(); h.unshift(rec); await fsp.writeFile(HISTORY, JSON.stringify(h.slice(0, 200), null, 1) + "\n"); };

  // Sends the bytes to the resumable session URL with progress.
  function putBytes(url, token, file, size, onProgress) {
    return new Promise((resolve, reject) => {
      const u = new URL(url);
      const lib = u.protocol === "http:" ? http : https;
      const req = lib.request(u, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Length": size, "Content-Type": "video/mp4" } }, (res) => {
        let d = ""; res.on("data", (c) => (d += c));
        res.on("end", () => {
          let j = {}; try { j = JSON.parse(d); } catch {}
          if (res.statusCode >= 300 || j.error) return reject(new Error(`YouTube upload: ${explain(j.error) || `HTTP ${res.statusCode}`}`));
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

  // privacy: public | unlisted | private; scheduledAt (ISO) makes it private until that time.
  // Sets a custom thumbnail (JPEG/PNG, max 2 MB). YouTube only allows this on channels that are
  // verified (phone) or have custom thumbnails enabled; otherwise it says so and the upload still counts.
  async function setThumbnail(videoId, image, job) {
    const token = await accessToken();
    const buf = await fsp.readFile(image);
    if (buf.length > 2e6) { job.log += "Thumbnail skipped: the image is over 2 MB.\n"; return false; }
    const r = await fetch(`${env().api}/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/jpeg", "Content-Length": String(buf.length) }, body: buf,
    });
    if (r.ok) { job.log += "Thumbnail set.\n"; return true; }
    const j = await r.json().catch(() => ({}));
    const reason = j.error?.errors?.[0]?.reason || "";
    job.log += /forbidden|insufficientPermissions/i.test(reason) || r.status === 403
      ? "Thumbnail not set: YouTube allows custom thumbnails only on verified channels. Verify at youtube.com/verify, then add it in YouTube Studio.\n"
      : `Thumbnail not set: ${explain(j.error) || `HTTP ${r.status}`}\n`;
    return false;
  }

  function uploadStep({ file, name, title, description, tags = [], privacy = "public", scheduledAt = null, thumbnail = null }) {
    return async (job) => {
      const s = await load();
      const token = await accessToken();
      const st = await fsp.stat(file);
      const status = { privacyStatus: scheduledAt ? "private" : privacy, selfDeclaredMadeForKids: false };
      if (scheduledAt) status.publishAt = new Date(scheduledAt).toISOString();
      const meta = {
        snippet: { title: title.slice(0, 100), description: description.slice(0, 5000), tags: tags.slice(0, 15), categoryId: "24", defaultLanguage: "tl", defaultAudioLanguage: "tl" },
        status,
      };
      job.log += `Channel: ${s.channel?.title}\nFile: ${name} (${(st.size / 1e6).toFixed(1)} MB)\n1/3 Starting upload…\n`;
      const r = await fetch(`${env().api}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Length": String(st.size), "X-Upload-Content-Type": "video/mp4" },
        body: JSON.stringify(meta),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(`YouTube: ${explain(j.error) || `HTTP ${r.status}`}`); }
      const session = r.headers.get("location");
      if (!session) throw new Error("YouTube didn't start the upload. Try again.");
      job.log += "2/3 Uploading video…\n";
      const v = await putBytes(session, token, file, st.size, (f) => (job.progress = f * 0.95));
      const url = `https://www.youtube.com/shorts/${v.id}`;
      job.log += `3/3 Uploaded. YouTube is processing it now.\n`;
      const got = v.status?.privacyStatus;
      if (!scheduledAt && privacy !== "private" && got === "private") {
        job.log += "Note: YouTube kept this video private. Google does this for API projects that haven't passed its audit; you can make it public in YouTube Studio.\n";
      }
      if (thumbnail && fs.existsSync(thumbnail)) await setThumbnail(v.id, thumbnail, job).catch((e) => (job.log += `Thumbnail not set: ${e.message}\n`));
      job.output = url; job.videoId = v.id; job.privacy = got || status.privacyStatus;
      await addHistory({ platform: "youtube", file: name, channel: s.channel?.title, videoId: v.id, url, state: scheduledAt ? "SCHEDULED" : (got || privacy).toUpperCase(), scheduledAt, at: new Date().toISOString() });
      job.progress = 1;
      job.log += `Done: ${url}\n`;
    };
  }

  return { status, connectUrl, callback, disconnect, history, uploadStep };
}
