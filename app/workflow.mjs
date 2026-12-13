// Guided workflow: one folder per video under projects/, plus the two AI steps
// (Claude short script, ElevenLabs voice-over). Keys live in app/.env (mode 600).
import fsp from "node:fs/promises";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";

const readJSON = async (p, fallback) => { try { return JSON.parse(await fsp.readFile(p, "utf8")); } catch { return fallback; } };
const writeJSON = (p, v) => fsp.writeFile(p, JSON.stringify(v, null, 1) + "\n");

export const CLAUDE_MODEL = "claude-opus-5-5";
export const DEFAULT_VOICE = "BeHDt5BaqoX4jcnUGeDF"; // the voice used for "The Man Behind the Screen"
export const ELEVEN_MODELS = ["eleven_v4", "eleven_multilingual_v2"];
// Measured on vo_take1: 120 words in 58.8 s of narrated Taglish with pauses.
export const WORDS_PER_SEC = 2.05;
const ELEVEN = () => (process.env.ELEVEN_BASE || "https://api.elevenlabs.io").replace(/\/$/, "");

export function createWorkflow({ root, appDir }) {
  const PROJECTS = path.join(root, "projects");
  const envFile = path.join(appDir, ".env");
  const dirOf = (slug) => {
    const d = path.resolve(PROJECTS, String(slug || ""));
    if (!d.startsWith(PROJECTS + path.sep) || !/^[\w-]+$/.test(path.basename(d))) throw new Error("bad project id");
    return d;
  };

  /* ---------- keys ---------- */
  // Claude is usable when a key is saved and Anthropic hasn't refused it for having no credits.
  // The no-credits mark is kept per key (a hash, never the key itself) and cleared when a key is saved again.
  const noCreditsFile = path.join(appDir, ".secrets", "claude-no-credits.json");
  const keyHash = () => crypto.createHash("sha256").update(process.env.ANTHROPIC_API_KEY || "").digest("hex").slice(0, 16);
  let noCredits = null;
  try { noCredits = JSON.parse(fs.readFileSync(noCreditsFile, "utf8")).key || null; } catch {}
  const claudeOK = () => !!process.env.ANTHROPIC_API_KEY && noCredits !== keyHash();
  const keyStatus = () => ({ anthropic: claudeOK(), claudeCode: claudeCodeReady(), anthropicSaved: !!process.env.ANTHROPIC_API_KEY, anthropicNoCredits: !!process.env.ANTHROPIC_API_KEY && noCredits === keyHash(), elevenlabs: !!process.env.ELEVENLABS_API_KEY });
  const isNoCredits = (e) => /credit balance|purchase credits|billing|plans? & billing|insufficient|quota/i.test(String(e?.message || e?.error?.error?.message || ""));
  async function askClaude(params) {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, authToken: null });
    try { return await client.beta.messages.create(params); }
    catch (e) {
      if (isNoCredits(e)) {
        noCredits = keyHash();
        await fsp.mkdir(path.dirname(noCreditsFile), { recursive: true });
        await fsp.writeFile(noCreditsFile, JSON.stringify({ key: noCredits, at: Date.now() }), { mode: 0o600 });
        const err = new Error("NO_CREDITS"); err.noCredits = true; throw err;
      }
      throw e;
    }
  }
  async function setKeys({ anthropic, elevenlabs }) {
    const set = {};
    if (anthropic != null && String(anthropic).trim()) {
      const k = String(anthropic).trim();
      if (!/^sk-ant-[\w-]{20,}$/.test(k)) throw new Error("The Anthropic key should start with sk-ant- (console.anthropic.com → API keys).");
      set.ANTHROPIC_API_KEY = k;
    }
    if (elevenlabs != null && String(elevenlabs).trim()) {
      const k = String(elevenlabs).trim();
      if (!/^[\w-]{20,100}$/.test(k)) throw new Error("The ElevenLabs key looks wrong (elevenlabs.io → Developers → API keys).");
      set.ELEVENLABS_API_KEY = k;
    }
    if (!Object.keys(set).length) throw new Error("Paste at least one key.");
    const names = Object.keys(set);
    const keep = (await fsp.readFile(envFile, "utf8").catch(() => "")).split("\n")
      .filter((l) => l.trim() && !names.some((n) => new RegExp(`^\\s*${n}\\s*=`).test(l)));
    await fsp.writeFile(envFile, [...keep, ...names.map((n) => `${n}=${set[n]}`)].join("\n") + "\n", { mode: 0o600 });
    await fsp.chmod(envFile, 0o600);
    Object.assign(process.env, set);
    if (set.ANTHROPIC_API_KEY) { noCredits = null; await fsp.rm(noCreditsFile, { force: true }); }
    return keyStatus();
  }

  /* ---------- projects ---------- */
  async function createProject() {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    let slug = `video-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    await fsp.mkdir(PROJECTS, { recursive: true });
    while (await fsp.stat(path.join(PROJECTS, slug)).catch(() => null)) slug += "x";
    await fsp.mkdir(path.join(PROJECTS, slug));
    const proj = { slug, createdAt: Date.now(), title: "", source: null, short: null, voice: null };
    await writeJSON(path.join(PROJECTS, slug, "project.json"), proj);
    return proj;
  }
  const getProject = async (slug) => {
    const p = await readJSON(path.join(dirOf(slug), "project.json"), null);
    if (!p) throw new Error("That video project wasn't found.");
    return p;
  };
  async function patchProject(slug, patch) {
    const cur = await getProject(slug);
    Object.assign(cur, patch, { updatedAt: Date.now() });
    await writeJSON(path.join(dirOf(slug), "project.json"), cur);
    return cur;
  }
  async function listProjects() {
    const dirs = await fsp.readdir(PROJECTS).catch(() => []);
    const out = [];
    for (const d of dirs) { const p = await readJSON(path.join(PROJECTS, d, "project.json"), null); if (p) out.push(p); }
    return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map((p) => ({ slug: p.slug, title: p.short?.title || p.source?.title || "Untitled", createdAt: p.createdAt, hasVoice: !!p.voice, hasVideo: !!p.video }));
  }

  /* ---------- step 3: Claude writes the 59–60 s script ---------- */
  const SCRIPT_SCHEMA = {
    type: "object",
    additionalProperties: false,
    required: ["title", "script", "highlights", "outro_text", "story_summary"],
    properties: {
      title: { type: "string", description: "Short English title for the video, 2–6 words" },
      script: { type: "string", description: "The narration, one beat per line" },
      highlights: { type: "array", items: { type: "string" }, description: "4–8 single words from the script to show in mint" },
      outro_text: { type: "string", description: "End card line, a short Taglish question to the viewer" },
      story_summary: { type: "string", description: "One English sentence: which story from the episode you used" },
    },
  };

  const SYSTEM = `You write narration for "Midnight Prompt Diaries", a channel of animated Taglish horror shorts (TikTok, Reels, Shorts).

You get a podcast transcript (often several listener stories in one episode). Pick ONE story (the one the user names, otherwise the scariest and clearest), and retell it as a first-person narration for a vertical video that runs 59–60 seconds.

Rules for the script:
- Taglish, the way young Filipinos talk: mostly Tagalog with natural English words. First person ("ako"), past tense, simple words.
- Retell in your own words. Keep the events, setting and the creepy details, but do not copy sentences from the transcript.
- Length: 115–125 words. This is read at about 2 words per second with pauses, so the word count decides whether the video fits in 60 seconds.
- 7 lines, one beat per line, in this order: 1 hook (the creepiest fact, stated plainly), 2 setting, 3 first strange sign, 4 escalation, 5 the scariest moment, 6 the realization or aftermath, 7 a quiet closing line.
- Use "…" for dramatic pauses (2–5 in the whole script). Short sentences. No hashtags, emojis, stage directions, speaker labels or quotation marks around the whole thing.
- Don't add gore or anything the story doesn't have.

Example of the voice and length (a different story):
Noong bata ako, may lalaking laging nanonood sa akin… mula sa likod ng TV.
Tuwing gabi, ako ang bantay ng tindahan ni Lola. Ako, ang TV, at ang mga lamok.
Isang gabi, may dumaan sa may pinto sa likod. Matangkad. Naka-green na amerikana. Pero… walang pintuan doon palabas.`;

  // Claude Code on this Mac (signed in with the user's Claude plan) writes the script when the API can't.
  const CLAUDE_BIN = [path.join(os.homedir(), ".local/bin/claude"), "/opt/homebrew/bin/claude", "/usr/local/bin/claude"].find((p) => fs.existsSync(p));
  const claudeCodeReady = () => !!CLAUDE_BIN;
  function runClaudeCode(prompt, { system, schema, timeoutMs = 300000, mcpTools, model = "opus" }) {
    return new Promise((resolve, reject) => {
      if (!CLAUDE_BIN) return reject(new Error("Claude Code isn't installed on this Mac."));
      const env = { ...process.env }; delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN; // use the Claude plan sign-in, not the API key
      // mcpTools: let Claude use only these claude.ai connector tools (e.g. ElevenLabs); otherwise no tools at all
      const toolArgs = mcpTools ? ["--allowedTools", mcpTools.join(","), "--disallowedTools", "Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,NotebookEdit,Task,Agent"] : ["--tools", "", "--strict-mcp-config"];
      if (mcpTools) env.MCP_CONNECTION_NONBLOCKING = "false"; // wait for the connectors to connect before starting
      const args = ["-p", "--model", model, "--output-format", "json", "--json-schema", JSON.stringify(schema), "--system-prompt", system, ...toolArgs, "--no-session-persistence"];
      const p = spawn(CLAUDE_BIN, args, { cwd: os.tmpdir(), env });
      let out = "", err = "";
      const t = setTimeout(() => { p.kill("SIGTERM"); reject(new Error("Claude Code took too long. Try again.")); }, timeoutMs);
      p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
      p.on("error", (e) => { clearTimeout(t); reject(e); });
      p.on("close", () => {
        clearTimeout(t);
        let d; try { d = JSON.parse(out); } catch { return reject(new Error(`Claude Code answered oddly: ${(err || out).slice(-300)}`)); }
        if (d.is_error) {
          const msg = String(d.result || "");
          if (/authenticat|log ?in|401|bearer/i.test(msg)) return reject(new Error("Claude Code isn't signed in on this Mac. Open Terminal, type claude, press Return, then type /login and sign in with your Claude account. Then click Write short script."));
          return reject(new Error(`Claude Code: ${msg.slice(0, 300)}`));
        }
        let o = d.structured_output;
        if (!o) { const m = String(d.result || "").match(/\{[\s\S]*\}/); try { o = JSON.parse(m ? m[0] : ""); } catch {} }
        if (!o) return reject(new Error("Claude Code's answer wasn't in the expected format. Try again."));
        resolve(o);
      });
      p.stdin.end(prompt);
    });
  }
  async function saveShort(slug, out, { hint, model }) {
    const script = String(out.script || "").trim().replace(/\n{2,}/g, "\n");
    const words = script.split(/\s+/).filter(Boolean).length;
    const short = {
      title: String(out.title || "").trim(), script, words, estSeconds: +(words / WORDS_PER_SEC).toFixed(1),
      highlights: (out.highlights || []).map((h) => String(h).trim()).filter(Boolean).slice(0, 8),
      outroText: String(out.outro_text || "").trim(), summary: String(out.story_summary || "").trim(),
      hint, model, createdAt: Date.now(),
    };
    await patchProject(slug, { short, title: short.title, voice: null });
    return short;
  }
  function shortenViaClaudeCode(slug, { hint = "", transcript }) {
    return async (job) => {
      if (!transcript || transcript.split(/\s+/).length < 80) throw new Error("The transcript is too short to make a story from.");
      job.log += "Claude Code is writing the script (about 1–2 minutes)…\n"; job.progress = 0.1;
      const out = await runClaudeCode(`<transcript>\n${transcript}\n</transcript>\n\n${hint.trim() ? `Use this story: ${hint.trim()}` : "Pick the best single story."}\n\nReply with the JSON only.`, { system: SYSTEM, schema: SCRIPT_SCHEMA });
      const short = await saveShort(slug, out, { hint, model: "Claude Code" });
      job.log += `Done: "${short.title}", ${short.words} words (about ${short.estSeconds}s)\n${short.summary}\n`;
    };
  }
  function shortenStep(slug, opts) {
    const inner = shortenStepInner(slug, opts);
    const viaCode = shortenViaClaudeCode(slug, opts);
    return async (job) => {
      if (!claudeOK()) {
        if (claudeCodeReady()) return viaCode(job);
        throw new Error("No way to write the script here. Ask Claude Code in chat to write it; it will appear here.");
      }
      try { return await inner(job); }
      catch (e) {
        if (!e.noCredits) throw e;
        if (claudeCodeReady()) { job.log += "The Anthropic API account has no credits; using Claude Code instead.\n"; return viaCode(job); }
        throw new Error("Your Anthropic account has no API credits. Ask Claude Code in chat to write the script; it will appear here.");
      }
    };
  }
  function shortenStepInner(slug, { hint = "", transcript }) {
    return async (job) => {
      if (!claudeOK()) throw new Error("Claude can't write the script (no API credits). Write or paste it in the box below, or ask Claude Code in chat to write it.");
      if (!transcript || transcript.split(/\s+/).length < 80) throw new Error("The transcript is too short to make a story from.");
      job.log += `Asking Claude (${CLAUDE_MODEL}) for a 59–60 second script…\n`;
      job.progress = 0.1;
      // Use only the key saved in Reel Studio, never a token inherited from the shell.
      const res = await askClaude({
        model: CLAUDE_MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "high", format: { type: "json_schema", schema: SCRIPT_SCHEMA } },
        system: SYSTEM,
        messages: [{
          role: "user",
          content: `<transcript>\n${transcript}\n</transcript>\n\n${hint.trim() ? `Use this story: ${hint.trim()}` : "Pick the best single story."}`,
        }],
      });
      if (res.stop_reason === "refusal") throw new Error("Claude declined this transcript. Try naming a different story in the hint box.");
      if (res.stop_reason === "max_tokens") throw new Error("Claude's answer was cut off. Try again.");
      const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
      let out;
      try { out = JSON.parse(text); } catch { throw new Error("Claude's answer wasn't in the expected format. Try again."); }
      const script = String(out.script || "").trim().replace(/\n{2,}/g, "\n");
      const words = script.split(/\s+/).filter(Boolean).length;
      const short = {
        title: String(out.title || "").trim(), script, words, estSeconds: +(words / WORDS_PER_SEC).toFixed(1),
        highlights: (out.highlights || []).map((h) => String(h).trim()).filter(Boolean).slice(0, 8),
        outroText: String(out.outro_text || "").trim(), summary: String(out.story_summary || "").trim(),
        hint, model: res.model, createdAt: Date.now(),
      };
      await patchProject(slug, { short, title: short.title, voice: null });
      job.log += `Done: "${short.title}", ${words} words (about ${short.estSeconds}s)\n${short.summary}\n`;
      job.log += `Tokens: ${res.usage.input_tokens} in, ${res.usage.output_tokens} out\n`;
    };
  }

  /* ---------- step 5: Claude plans the scenes for the StoryReel template ---------- */
  // Keep these lists in sync with studio/src/StoryReel.tsx.
  const LIB = {
    set: ["bedroom", "living_room", "sari_sari_store", "office", "hallway", "kitchen", "bathroom", "street_night", "forest_road",
      "ancestral_house", "stone_dungeon", "fort_grounds", "construction_site", "abandoned_building", "church", "hospital_ward", "classroom", "cemetery", "bahay_kubo"],
    look: ["kid", "woman", "lola", "man"],
    action: ["stand", "sit", "doze", "walk_in", "walk_away", "run_away", "turn_around", "scared", "freeze", "look_up", "peer", "reach", "sit_scared"],
    expr: ["neutral", "bored", "worried", "scared", "shocked", "sleepy"],
    entity: ["none", "tall_shadow", "white_lady", "headless_suit", "child_ghost", "glowing_eyes", "hands_from_above", "old_woman", "many_hands", "silhouettes"],
    place: ["doorway", "window", "mirror", "ceiling", "corner", "behind_character", "far", "on_prop"],
    reveal: ["fade_in", "flash", "walk_past", "peek", "vanish"],
    camera: ["wide", "slow_push", "close_on_character", "pan_to_entity", "tilt_up", "shake", "dolly_out"],
    lighting: ["bulb", "flicker", "dark", "tv_glow", "moonlight", "daylight", "blackout", "flashlight"],
    sfx: ["none", "footsteps", "knock", "door_creak", "whisper", "sting", "static", "thunder", "phone_buzz", "heartbeat"],
    prop: ["canopy_chair", "rocking_chair", "white_cross", "cctv_monitor", "candles", "coffin", "cement_pile", "aparador", "santo", "cradle", "wheelbarrow"],
  };
  const en = (k) => ({ type: "string", enum: LIB[k] });
  const CHAR = { type: "object", additionalProperties: false, required: ["look", "position", "action", "expr", "exprLater", "facing"], properties: {
    look: en("look"), position: { type: "string", enum: ["left", "center", "right"] }, action: en("action"), expr: en("expr"), exprLater: en("expr"), facing: { type: "string", enum: ["left", "right"] } } };
  const PROP = { type: "object", additionalProperties: false, required: ["kind", "position"], properties: { kind: en("prop"), position: { type: "string", enum: ["left", "center", "right", "back_left", "back_right"] } } };
  const SCENE = { type: "object", additionalProperties: false, required: ["name", "label", "set", "props", "time", "lighting", "camera", "characters", "entity", "sfx"], properties: {
    name: { type: "string" }, label: { type: "string" }, props: { type: "array", items: PROP }, set: en("set"), time: { type: "string", enum: ["night", "day"] }, lighting: en("lighting"), camera: en("camera"),
    characters: { type: "array", items: CHAR },
    entity: { type: "object", additionalProperties: false, required: ["kind", "place", "reveal"], properties: { kind: en("entity"), place: en("place"), reveal: en("reveal") } },
    sfx: en("sfx") } };
  const PLAN_SCHEMA = { type: "object", additionalProperties: false, required: ["setting", "location", "era", "scenes"], properties: {
    setting: { type: "string" }, location: { type: "string" }, era: { type: "string" }, scenes: { type: "array", items: SCENE } } };

  const PLAN_SYSTEM = `You direct short animated horror videos for "Midnight Prompt Diaries". The art is simple cartoon toons (big round white heads, hoodies, white gloves) in flat drawn rooms. You turn a narration into exactly 6 scenes, choosing only from the library in the schema.

FIRST, work out the setting carefully, before any scene. Read the narration for every clue: the real place name (e.g. Fort Santiago, Intramuros; Manila Film Center), the kind of building or room, the province or city, the year or era, the time of day, the light sources (flashlight, candle, floodlight, oil lamp, moon), and the objects that matter to the story (a chair, a mirror, a door, a cross, a CCTV monitor). Write this in "setting" (2–4 sentences, English). Then:
- location: a short on-screen place card for scene 1, as a viewer would read it, e.g. "Fort Santiago, Intramuros" or "Santo Domingo, ancestral house". Use the real place name when the story gives one; otherwise a short description like "Lumang bahay sa probinsya".
- era: the year or period if the story gives one (e.g. "1981", "1990s"), otherwise "".
- label (per scene): a short time/place card shown when that scene starts, ONLY when the time or place changes (e.g. "Madaling-araw, Nov 17", "Kinabukasan", "Ngayon", "Sa labas"). Otherwise "". Scene 1 should be "" (it shows location/era).
- Every scene must look like where its lines happen. If a line moves to a new place (outside, the CCTV room, years later at the ruins), change the set for that scene. Never use a generic room when the story names a specific kind of place.

How the library behaves:
- set: pick the set that is truly the place:
  bedroom; living_room (house sala with TV); sari_sari_store; office (modern workplace); hallway (long corridor: school, hospital, dorm); kitchen; bathroom (with a mirror); street_night (town street, houses); forest_road (province road, trees);
  ancestral_house (old Spanish-era bahay na bato: narra wood panels, capiz windows, a wall of old mirror tiles; place "mirror" = the mirror tiles);
  stone_dungeon (old fort dungeon or prison cell: stone blocks, iron-barred cell door = doorway, an oil lamp; also good for any old stone basement or bodega);
  fort_grounds (old stone fort or Intramuros walls outdoors at night: crenellated wall, arched gate = doorway, old lamp post);
  construction_site (building under construction, night shift: concrete columns and floors, scaffolding, floodlight, cement mixer);
  abandoned_building (big abandoned building today: columns, cracks, broken high window, debris);
  church (altar, crucifix, candles, pews); hospital_ward (beds, curtain, IV stand); classroom (blackboard, wooden armchairs, jalousie windows);
  cemetery (apartment-type niches, crosses, candles, mausoleum door, balete tree); bahay_kubo (nipa hut in the province, open window, oil lamp).
- props: 0–3 story objects on the floor, only ones the narration mentions or clearly implies: canopy_chair (antique hooded chair), rocking_chair (tumba-tumba), white_cross, cctv_monitor (guard desk with an old CCTV screen), candles, coffin, cement_pile, aparador (old wardrobe, door ajar), santo (statue in a glass case), cradle, wheelbarrow. position left/center/right/back_left/back_right; don't put a prop where a character stands. Keep the same props in scenes that share a place.
- characters: 0–2 toons. The first one is the narrator or main person and the camera follows them. look: kid (child), woman, man, lola (grandmother). position left/center/right; facing is the direction they look. Two characters should not share a position.
- action: what the character does during the scene. walk_in enters from the side; walk_away/run_away leave after the event; turn_around flips to look behind at the event; scared/freeze/sit_scared react when the event happens; look_up tilts the head up; doze is half-asleep sitting; sit/stand are calm.
- expr is the face before the event, exprLater after it.
- entity: the ghost or creepy thing, or "none". Match the story's description: white_lady (long black hair, white dress), old_woman (hunched old woman, long white hair), tall_shadow, headless_suit, child_ghost, glowing_eyes, hands_from_above, many_hands (many arms reaching through bars or a door), silhouettes (a row of faint figures, for many spirits or people who died). Use "none" when the story has no visible ghost in that moment; for true tragedies with real victims, be respectful: prefer none or faint silhouettes, never anything gory. place says where it shows up: doorway, window, mirror, ceiling (use with hands_from_above or glowing_eyes), corner, behind_character, far (end of a hallway, road or gate), on_prop (sitting at or on the first prop, e.g. the old woman on the chair). reveal: fade_in, flash (sudden, with a white flash), walk_past (crosses the doorway/window), peek (slides in from the edge), vanish (there, then gone).
- The event (reveal, reactions, sfx) happens about 40% into each scene.
- camera: wide, slow_push (toward the main character), close_on_character, pan_to_entity (from the character to the ghost; needs an entity), tilt_up (to the ceiling), shake (after the event), dolly_out.
- lighting: bulb (one warm ceiling bulb, indoor only), flicker, dark, tv_glow (living_room or sari_sari_store), moonlight, daylight, blackout (lights die at the event), flashlight (all dark except a flashlight beam from the main character; use it whenever the narrator is using a flashlight). Pick the light the story describes.
- sfx: one sound effect at the event, or none.

Direct it like a horror short: calm setup first, build tension, the scariest scene gets the strongest reveal, the last scene is quieter or a final unsettling image. Keep each scene faithful to its narration lines: who is there, where, and what they do. Use "day" only if the lines clearly happen in daytime. name is a 1–3 word English label.`;

  // Groups the script's lines into 6 scenes (the last scene takes any extra lines).
  function sceneGroups(script) {
    const lines = script.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length >= 6) return [...lines.slice(0, 5).map((l) => [l]), lines.slice(5)];
    const per = Math.ceil(lines.length / 6) || 1;
    const g = Array.from({ length: 6 }, (_, i) => lines.slice(i * per, (i + 1) * per));
    return g.map((x, i) => (x.length ? x : [lines[Math.min(i, lines.length - 1)] || ""]));
  }

  // Captions use the script's exact words: Whisper only supplies the timing. Words are matched in order
  // (longest common subsequence); script words Whisper misheard, split or skipped get times spread
  // over the gap between their matched neighbours.
  function alignToScript(script, voWords) {
    const sw = script.split(/\s+/).filter(Boolean), ww = voWords || [];
    const key = (w) => String(w || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
    const a = sw.map(key), b = ww.map((w) => key(w.w)), n = a.length, m = b.length;
    if (!n || !m) return ww;
    const L = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] && a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const match = new Array(n).fill(-1);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[i] && a[i] === b[j]) { match[i] = j; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
    }
    const out = sw.map((w, i) => (match[i] >= 0 ? { w, start: ww[match[i]].start, end: ww[match[i]].end } : null));
    const audioEnd = ww[m - 1].end;
    for (let i = 0; i < n;) {
      if (out[i]) { i++; continue; }
      let k = i; while (k < n && !out[k]) k++;
      // the gap runs from the previous matched word's end to the next matched word's start
      const pj = i > 0 ? match[i - 1] : -1, nj = k < n ? match[k] : m;
      const t0 = i > 0 ? out[i - 1].end : (ww[0]?.start ?? 0);
      let t1 = k < n ? out[k].start : audioEnd;
      // use Whisper's own words in that gap for the span when there are any
      if (nj - pj > 1) t1 = Math.max(t1, ww[nj - 1]?.end ?? t1);
      if (k < n) t1 = Math.min(t1, out[k].start);
      const span = Math.max(0.12 * (k - i), t1 - t0), lens = sw.slice(i, k).map((w) => w.length + 1), tot = lens.reduce((x, y) => x + y, 0);
      let t = t0;
      for (let q = i; q < k; q++) { const d = (span * lens[q - i]) / tot; out[q] = { w: sw[q], start: +t.toFixed(2), end: +(t + d * 0.92).toFixed(2) }; t += d; }
      i = k;
    }
    // every word gets a visible length, without running into the next word
    for (let i = 0; i < n; i++) {
      const next = out[i + 1]?.start ?? audioEnd;
      if (i && out[i].start < out[i - 1].start) out[i].start = out[i - 1].start;
      if (out[i].end <= out[i].start) out[i].end = +Math.min(out[i].start + 0.12, Math.max(next, out[i].start + 0.04)).toFixed(2);
    }
    return out;
  }

  // Scene start anchors (5 word indices into the Whisper words) from the script's line breaks.
  function anchorsFromScript(script, voWords) {
    const groups = sceneGroups(script);
    const counts = groups.map((g) => g.join(" ").split(/\s+/).filter(Boolean).length);
    const total = counts.reduce((a, b) => a + b, 0) || 1;
    const n = voWords.length;
    const out = [];
    let cum = 0;
    for (let k = 0; k < 5; k++) {
      cum += counts[k];
      let i = Math.round((cum / total) * n);
      // prefer the next scene's first word if it is within ±8 words; else snap to sentence punctuation within ±3
      const norm = (w) => String(w || "").toLowerCase().replace(/[^a-z0-9'-]/g, "");
      const first = norm((groups[k + 1]?.[0] || "").split(/\s+/)[0]);
      const hit = first ? [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8].map((d) => i + d).find((j) => j > 0 && j < n && norm(voWords[j].w) === first) : undefined;
      if (hit !== undefined) i = hit;
      else for (const dlt of [0, 1, -1, 2, -2, 3, -3]) {
        const j = i + dlt;
        if (j > 0 && j < n && /[.?!…]$/.test(voWords[j - 1].w)) { i = j; break; }
      }
      const min = (out[k - 1] ?? 0) + 1, max = n - (5 - k);
      out.push(Math.min(Math.max(i, min), max));
    }
    return out;
  }

  /* ---------- no-Claude fallbacks: rule-based scene plan and template post text ---------- */
  const has = (t, re) => re.test(t.toLowerCase());
  const SET_WORDS = [
    ["stone_dungeon", /\b(dungeon|piitan|kulungan|selda|bilangguan|preso)\b/],
    ["fort_grounds", /\b(fort|intramuros|kuta|moog|fuerza)\b/],
    ["construction_site", /\b(construction|semento|scaffolding|ginagawang gusali|obrero|trabahador)\b/],
    ["abandoned_building", /\b(abandonado|abandoned|lumang gusali|guho)\b/],
    ["church", /\b(simbahan|church|kapilya|altar|misa|pari)\b/],
    ["hospital_ward", /\b(ospital|hospital|ward|pasyente|nurse|doktor)\b/],
    ["classroom", /\b(classroom|silid-aralan|teacher|guro|eskwelahan|paaralan|school)\b/],
    ["cemetery", /\b(sementeryo|cemetery|puntod|nitso|libingan|undas)\b/],
    ["bahay_kubo", /\b(kubo|nipa|bukid|baryo)\b/],
    ["ancestral_house", /\b(ancestral|lumang bahay|bahay na bato|capiz|malaki at luma)\b/],
    ["office", /\b(office|opisina|trabaho|hr|desk|call ?center|overtime|ot|printer|katrabaho|kawork|boss)\b/],
    ["sari_sari_store", /\b(tindahan|sari-sari|sari sari|store|paninda)\b/],
    ["bathroom", /\b(banyo|cr|comfort room|salamin|mirror|shower|inidoro)\b/],
    ["kitchen", /\b(kusina|kitchen|lutuan|ref|lababo)\b/],
    ["hallway", /\b(pasilyo|hallway|corridor|ospital|hospital|school|eskwelahan|paaralan|dorm|hagdan)\b/],
    ["street_night", /\b(kalsada|kalye|daan|street|jeep|tricycle|kanto|naglalakad pauwi)\b/],
    ["forest_road", /\b(probinsya|gubat|puno|bukid|forest|bundok|balete|sapa)\b/],
    ["bedroom", /\b(kwarto|kama|higaan|natutulog|tulog|bedroom|unan|kumot)\b/],
    ["living_room", /\b(sala|tv|telebisyon|sofa|living room)\b/],
  ];
  const ENTITY_WORDS = [
    ["headless_suit", /walang ulo|headless|pugot/],
    ["hands_from_above", /\b(kisame|ceiling)\b|kamay/],
    ["glowing_eyes", /\bmata\b|mga mata|eyes|nagliliwanag/],
    ["child_ghost", /batang multo|maliit na (tao|bata)|bata na|duwende|maliit na kamay/],
    ["white_lady", /\b(babae|white lady|mahaba ang buhok|buhok|bestida|nakaputi|lady)\b/],
    ["tall_shadow", /anino|shadow|matangkad|lalaki|itim na/],
  ];
  const SFX_WORDS = [["knock", /katok|kumatok|knock/], ["footsteps", /yabag|yapak|footstep|naglalakad/], ["whisper", /bulong|whisper|tinawag|pangalan ko/],
    ["door_creak", /pinto|pintuan|bumukas|door/], ["phone_buzz", /cellphone|telepono|phone|tumawag/], ["static", /\btv\b|static|keyboard|nag-type|computer/], ["thunder", /kulog|bagyo|ulan|kidlat/]];

  function autoPlan(proj) {
    const script = proj.short.script, all = script.toLowerCase();
    const groups = sceneGroups(script).map((g) => g.join(" "));
    const setFor = (t) => (SET_WORDS.find(([, re]) => re.test(t.toLowerCase())) || [])[0];
    const mainSet = setFor(all) || "living_room";
    const kind = (ENTITY_WORDS.find(([, re]) => re.test(all)) || ["tall_shadow"])[0];
    const look = has(all, /noong bata|bata pa ako|grade \d|elementary/) ? "kid" : has(all, /\b(lola|lolo)\b/) && has(all, /\bako\b/) ? "woman" : "man";
    const lola = has(all, /\blola\b/);
    const placeFor = (i) => kind === "hands_from_above" ? "ceiling" : kind === "glowing_eyes" ? (i % 2 ? "window" : "ceiling") : ["far", "corner", "doorway"][i % 3];
    const sfxFor = (t, dflt) => (SFX_WORDS.find(([, re]) => re.test(t.toLowerCase())) || [dflt])[0];
    const ch = (action, expr, exprLater, position = "center", facing = "right", lk = look) => ({ look: lk, position, action, expr, exprLater, facing });
    const arc = [
      { name: "Setup", camera: "wide", lighting: "bulb", chars: [ch("stand", "neutral", "worried", "left")], entity: null, sfx: "none" },
      { name: "Something's off", camera: "slow_push", lighting: "flicker", chars: [ch("sit", "worried", "worried")], entity: null, sfx: "footsteps" },
      { name: "Closer", camera: "close_on_character", lighting: "dark", chars: [ch("turn_around", "worried", "scared")], entity: { place: placeFor(2), reveal: "vanish" }, sfx: "whisper" },
      { name: "The reveal", camera: kind === "hands_from_above" ? "tilt_up" : "pan_to_entity", lighting: "flicker", chars: [ch("freeze", "worried", "shocked", "left")], entity: { place: placeFor(3), reveal: "fade_in" }, sfx: "sting" },
      { name: "Run", camera: "shake", lighting: "blackout", chars: [ch("run_away", "scared", "shocked")], entity: { place: placeFor(4), reveal: "flash" }, sfx: "heartbeat" },
      { name: "After", camera: "dolly_out", lighting: "moonlight", chars: [ch("stand", "worried", "scared", "center", "left")], entity: { place: kind === "hands_from_above" || kind === "glowing_eyes" ? placeFor(5) : "doorway", reveal: "peek" }, sfx: "whisper" },
    ];
    const scenes = arc.map((a, i) => {
      const t = groups[i] || "";
      const day = /\b(kinabukasan|umaga|tanghali|hapon)\b/.test(t.toLowerCase());
      const chars = [...a.chars];
      if (lola && (i === 0 || i === 5) && look !== "lola") chars.push(ch("stand", "neutral", "worried", "right", "left", "lola"));
      return {
        name: a.name, set: setFor(t) || mainSet, time: day ? "day" : "night",
        lighting: day ? "daylight" : a.lighting, camera: a.camera, characters: chars,
        entity: a.entity ? { kind, ...a.entity } : { kind: "none", place: "corner", reveal: "fade_in" },
        sfx: a.sfx === "none" ? "none" : sfxFor(t, a.sfx),
      };
    });
    return { scenes, auto: true };
  }

  function templatePost(proj) {
    const s = proj.short, title = (s.title || proj.title || "Kwentong Katatakutan").trim();
    const first = (s.script.split(/(?<=[.?!…])\s+/)[0] || "").replace(/[.…]+$/, "").trim().slice(0, 140);
    const q = s.outroText || "Naranasan mo na ba ang ganito?";
    const tags = ["TaglishHorror", "KwentongKatatakutan", "PinoyHorror", "HorrorStories", "MidnightPromptDiaries"];
    const credit = proj.source ? `\nInspired by a story from ${proj.source.show || "a podcast"}${proj.source.title ? ` (${proj.source.title})` : ""}.` : "";
    const words = title.replace(/[^\p{L}\p{N}\s?!'-]/gu, "").split(/\s+/).filter(Boolean);
    const tText = (words.length <= 5 ? words : words.slice(0, 5)).join(" ");
    const hl = [...words].sort((a, b) => b.length - a.length)[0] || "";
    return {
      facebook: `${first}… 🌙\n\n${q} 👇\n\n${tags.map((t) => "#" + t).join(" ")}`.slice(0, 2200),
      youtubeTitle: `${title} #shorts`.slice(0, 100),
      youtubeDescription: `${first}…\n${q}${credit}\n\nSubscribe for more Taglish horror stories 🌙\n\n${tags.slice(0, 4).map((t) => "#" + t).join(" ")} #shorts`.slice(0, 5000),
      tiktok: `${first}… 👀 ${q} #TaglishHorror #PinoyHorror #KwentongKatatakutan`.slice(0, 2200),
      hashtags: tags, thumbnailText: tText.slice(0, 60), thumbnailHighlight: hl.slice(0, 30), template: true, createdAt: Date.now(),
    };
  }

  // On a no-credits refusal, run the step again on the no-Claude route.
  const orFallback = (step) => async (job) => {
    try { return await step(job); }
    catch (e) { if (!e.noCredits) throw e; job.log += "Anthropic says this account has no API credits, so the app does this step itself.\n"; job.__noClaude = true; return step(job); }
  };
  function cleanPlan(plan) {
    if (!Array.isArray(plan?.scenes) || plan.scenes.length < 6) throw new Error("The scene plan came back with fewer than 6 scenes. Try again.");
    plan.scenes = plan.scenes.slice(0, 6).map((sc) => ({ ...sc, characters: (sc.characters || []).slice(0, 2), props: (sc.props || []).filter((p) => LIB.prop.includes(p.kind)).slice(0, 3), label: String(sc.label || "").slice(0, 40) }));
    plan.location = String(plan.location || "").slice(0, 60); plan.era = String(plan.era || "").slice(0, 20);
    return plan;
  }
  const describePlan = (plan) => (plan.setting ? `Setting: ${plan.setting}\n` : "") + (plan.location ? `Place card: ${[plan.location, plan.era].filter(Boolean).join(" · ")}\n` : "") +
    plan.scenes.map((sc, i) => `  ${i + 1}. ${sc.name}: ${sc.set}${sc.props?.length ? ` + ${sc.props.map((p) => p.kind).join(", ")}` : ""}, ${sc.lighting}, ${sc.entity.kind === "none" ? "no ghost" : `${sc.entity.kind} (${sc.entity.place})`}${sc.label ? ` [${sc.label}]` : ""}`).join("\n") + "\n";
  function planStep(slug) { return orFallback(planStepInner(slug)); }
  function postStep(slug) { return orFallback(postStepInner(slug)); }
  function planStepInner(slug) {
    return async (job) => {
      const proj = await getProject(slug);
      if (!proj.short?.script) throw new Error("Make the short script first (step 3).");
      const groups0 = sceneGroups(proj.short.script);
      const planMsg = `Story title: ${proj.short.title}\nStory: ${proj.short.summary || proj.short.title}${proj.source?.title ? `\nFrom the podcast episode: ${proj.source.title}` : ""}\n\n${groups0.map((g, i) => `Scene ${i + 1} narration:\n${g.join("\n")}`).join("\n\n")}\n\nWork out the setting first, then return exactly 6 scenes in this order.`;
      if ((!claudeOK() || job.__noClaude) && claudeCodeReady()) {
        job.log += "Claude Code is reading the script and planning the scenes (about 1–2 minutes)…\n"; job.progress = 0.03;
        const plan = cleanPlan(await runClaudeCode(planMsg + "\n\nReply with the JSON only.", { system: PLAN_SYSTEM, schema: PLAN_SCHEMA }));
        await writeJSON(path.join(dirOf(slug), "plan.json"), plan);
        job.log += describePlan(plan); job.progress = 0.1;
        return;
      }
      if (!claudeOK() || job.__noClaude) {
        const plan = autoPlan(proj);
        await writeJSON(path.join(dirOf(slug), "plan.json"), plan);
        job.log += "Planned 6 scenes from the script's words (Claude not available):\n" + plan.scenes.map((sc, i) => `  ${i + 1}. ${sc.name}: ${sc.set}, ${sc.entity.kind === "none" ? "no ghost" : `${sc.entity.kind} (${sc.entity.place})`}, ${sc.camera}`).join("\n") + "\n";
        job.progress = 0.1;
        return;
      }
      const groups = sceneGroups(proj.short.script);
      job.log += `Asking Claude to plan 6 scenes…\n`;
      const res = await askClaude({
        model: CLAUDE_MODEL, max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: PLAN_SCHEMA } },
        system: PLAN_SYSTEM,
        messages: [{ role: "user", content: planMsg }],
      });
      if (res.stop_reason === "refusal") throw new Error("Claude declined to plan this story.");
      const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
      let plan;
      try { plan = JSON.parse(text); } catch { throw new Error("Claude's scene plan wasn't in the expected format. Try again."); }
      plan = cleanPlan(plan);
      await writeJSON(path.join(dirOf(slug), "plan.json"), plan);
      job.log += describePlan(plan);
      job.progress = 0.1;
    };
  }

  /* ---------- step 5 (Painted style): Claude Code writes 6 picture prompts, mflux paints them on this Mac ---------- */
  const MFLUX = [path.join(os.homedir(), ".local/bin/mflux-generate"), "/opt/homebrew/bin/mflux-generate"].find((p) => fs.existsSync(p));
  const PAINT_MODEL = "dhairyashil/FLUX.1-schnell-mflux-4bit";
  const PAINT_STYLE = "warm hand-painted anime illustration, soft watercolor shading, detailed background art, cinematic lighting, eerie and quiet horror mood, muted colors, vertical composition, no text, no letters";
  const PAINT_SCHEMA = { type: "object", additionalProperties: false, required: ["cast", "scenes"], properties: {
    cast: { type: "string" }, scenes: { type: "array", items: { type: "string" } } } };
  const PAINT_SYSTEM = `You write image prompts for a painted horror short (vertical 9:16, painted anime/watercolor style). You get the story's setting, the narration split into 6 scenes, and the director's plan for each scene (place, who is there, the ghost and where it appears, the light).

First write "cast": one line per recurring person/ghost with a fixed look (age, gender, Filipino features, clothes, hair), e.g. "the narrator: Filipino man in his 50s, thin, grey hair, white sando and shorts". Then write 6 prompts, one per scene, in English, 45–80 words each.

Each prompt must:
- show the exact real place and era from the setting (name the kind of building, the materials and objects that make it recognisable: capiz windows, narra floors, stone blocks, iron bars, concrete columns, scaffolding…), the time of day and the actual light source;
- describe the main subject and what they do in this moment, copying the cast description word for word every time they appear, so they look the same;
- include the ghost only in scenes where the plan has one, placed where the plan says (in the mirror, in the doorway, behind bars…), described as the story describes it, partly hidden, unsettling, never gory;
- be one clear moment that reads at a glance on a phone, with the subject large in the middle of the frame;
- for true tragedies with real victims, stay respectful: show places, emotions, faint silhouettes, candles, never bodies or injuries.
- use plain English words an image model knows: "white sleeveless undershirt", not "sando"; "long old-fashioned Filipino dress", not "baro't saya"; "rubber flip-flops", not "tsinelas";
- make ages unmistakable with visible details: an elderly person gets "about 80 years old, deeply wrinkled skin, sunken cheeks, bony hands"; a middle-aged man gets "about 55 years old, wrinkles, greying hair, slight belly"; say "fully clothed" and repeat the clothes every time so they never change;
- put the most important thing first in the prompt (the subject and the ghost), then the place details.
Do not write style words (the app adds the art style) and never ask for text or letters in the picture.`;
  const paintDir = (slug) => path.join(dirOf(slug), "paint");
  const hashOf = (o) => crypto.createHash("sha1").update(JSON.stringify(o)).digest("hex").slice(0, 12);
  function fallbackPaintPrompts(proj, plan) {
    const SETS = { ancestral_house: "inside an old Spanish-era Filipino ancestral house, narra wood walls, capiz shell windows, old mirror tiles", stone_dungeon: "inside an old Spanish fort dungeon, stone block walls, iron-barred cell door, an oil lamp", fort_grounds: "outside old stone fort walls in Intramuros at night, arched gate, old lamp post", construction_site: "a big building under construction at night, concrete columns, scaffolding, floodlights", abandoned_building: "inside a huge abandoned building, cracked columns, broken high windows, debris", church: "inside an old Filipino church, altar, candles, wooden pews", hospital_ward: "an old provincial hospital ward, metal beds, green tiles", classroom: "an old Filipino public school classroom, blackboard, wooden armchairs", cemetery: "a Filipino cemetery at night, apartment-type tombs, candles, a balete tree", bahay_kubo: "inside a nipa hut in the province at night, bamboo walls, an oil lamp" };
    return { cast: "", scenes: plan.scenes.map((sc, i) => `${SETS[sc.set] || sc.set.replace(/_/g, " ")}${plan.location ? `, ${plan.location}` : ""}, ${sc.time === "day" ? "daytime" : "night"}. ${(sceneGroups(proj.short.script)[i] || []).join(" ")}`) };
  }
  function paintStep(slug, { redo = false } = {}) {
    return async (job) => {
      if (!MFLUX) throw new Error("The painting tool (mflux) isn't installed on this Mac.");
      const proj = await getProject(slug);
      const plan = await readJSON(path.join(dirOf(slug), "plan.json"), null);
      if (!plan?.scenes?.length) throw new Error("Plan the scenes first.");
      const dir = paintDir(slug); await fsp.mkdir(dir, { recursive: true });
      const key = hashOf({ s: proj.short.script, p: plan.scenes });
      let paint = await readJSON(path.join(dir, "paint.json"), null);
      if (redo || !paint || paint.key !== key) {
        job.log += "Claude Code is describing the 6 paintings…\n"; job.progress = 0.04;
        const groups = sceneGroups(proj.short.script);
        const msg = `Setting: ${plan.setting || ""}\nPlace: ${[plan.location, plan.era].filter(Boolean).join(", ")}\nTitle: ${proj.short.title}\n\n` +
          plan.scenes.map((sc, i) => `Scene ${i + 1} narration:\n${(groups[i] || []).join("\n")}\nPlan: ${sc.set.replace(/_/g, " ")}, ${sc.time}, light ${sc.lighting}; people: ${(sc.characters || []).map((c) => `${c.look} (${c.action})`).join(", ") || "none"}; ghost: ${sc.entity?.kind === "none" ? "none" : `${sc.entity.kind} at ${sc.entity.place}`}; objects: ${(sc.props || []).map((p) => p.kind).join(", ") || "none"}`).join("\n\n") + "\n\nReply with the JSON only.";
        let out;
        try { out = claudeCodeReady() ? await runClaudeCode(msg, { system: PAINT_SYSTEM, schema: PAINT_SCHEMA }) : null; }
        catch (e) { job.log += `Claude Code couldn't describe the paintings (${e.message}); using the plan instead.\n`; }
        if (!out?.scenes || out.scenes.length < 6) out = fallbackPaintPrompts(proj, plan);
        paint = { key, cast: out.cast, prompts: out.scenes.slice(0, 6).map(String), seed: parseInt(key.slice(0, 6), 16) % 100000, done: [] };
        for (let i = 0; i < 6; i++) await fsp.rm(path.join(dir, `scene-${i}.png`), { force: true });
        await writeJSON(path.join(dir, "paint.json"), paint);
        if (paint.cast) job.log += `Cast: ${paint.cast}\n`;
      }
      for (let i = 0; i < 6; i++) {
        const file = path.join(dir, `scene-${i}.png`);
        if (fs.existsSync(file)) continue;
        job.log += `Painting scene ${i + 1} of 6…\n`; job.progress = 0.05 + i * 0.07;
        await new Promise((resolve, reject) => {
          const p = spawn(MFLUX, ["--model", PAINT_MODEL, "--base-model", "schnell", "--steps", "4", "--width", "864", "--height", "1536", "--seed", String(paint.seed + i), "--prompt", `${PAINT_STYLE}. ${paint.prompts[i]}`, "--output", file], { cwd: dir, env: { ...process.env, PATH: `${path.dirname(MFLUX)}:${process.env.PATH}` } });
          let err = "";
          p.stderr.on("data", (d) => (err = (err + d).slice(-1500)));
          p.on("error", reject);
          p.on("close", (c) => (c === 0 && fs.existsSync(file) ? resolve() : reject(new Error(`Painting scene ${i + 1} failed: ${err.split("\n").filter(Boolean).slice(-2).join(" ")}`))));
        });
      }
      job.log += "All 6 scenes painted.\n";
    };
  }
  const paintReady = () => !!MFLUX;

  /* ---------- step 6: Claude writes the title and post text ---------- */
  const POST_SCHEMA = { type: "object", additionalProperties: false, required: ["facebook_caption", "youtube_title", "youtube_description", "tiktok_caption", "hashtags", "thumbnail_text", "thumbnail_highlight"], properties: {
    thumbnail_text: { type: "string" }, thumbnail_highlight: { type: "string" },
    facebook_caption: { type: "string" }, youtube_title: { type: "string" }, youtube_description: { type: "string" }, tiktok_caption: { type: "string" }, hashtags: { type: "array", items: { type: "string" } } } };
  const POST_SYSTEM = `You write social posts for "Midnight Prompt Diaries", a channel of animated Taglish horror shorts. Voice: casual Taglish, eerie, short sentences, one or two fitting emojis at most (🌙 is the channel's mark). Never spoil the twist; tease it and ask viewers a question to get comments.
- facebook_caption: 2–4 short lines + a question for comments + 5–8 hashtags at the end. Under 600 characters.
- youtube_title: under 70 characters, curiosity hook, may mix Tagalog and English, end with " #shorts".
- youtube_description: 2–3 short lines about the story, a question, then a line "Subscribe for more Taglish horror stories 🌙", then hashtags. Under 1000 characters.
- tiktok_caption: one hooky line + question + 4–6 hashtags. Under 300 characters.
- hashtags: 6–10 tags without the # sign, mixing #TaglishHorror, #KwentongKatatakutan, #PinoyHorror and story-specific ones.
- thumbnail_text: the big caption on the thumbnail. 2–5 words, Tagalog or Taglish, readable in one glance on a phone, makes people need to know what happened (a shocking detail, a warning, or a question). Don't repeat the title word for word and don't give away the ending. No emojis or hashtags. Examples of the style: "HUWAG KANG LILINGON", "SINO ANG NASA KISAME?", "WALA SIYANG MUKHA".
- thumbnail_highlight: the one word from thumbnail_text that should be shown in red.`;

  function postStepInner(slug) {
    return async (job) => {
      const proj = await getProject(slug);
      if (!proj.short?.script) throw new Error("Make the short script first (step 3).");
      if (!claudeOK() || job.__noClaude) {
        const post = templatePost(proj);
        await patchProject(slug, { post });
        job.log += `Filled in the post text from the title and script (Claude not available): "${post.youtubeTitle}"\n`;
        return;
      }
      job.log += "Asking Claude for titles and captions…\n";
      const res = await askClaude({
        model: CLAUDE_MODEL, max_tokens: 8000,
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: POST_SCHEMA } },
        system: POST_SYSTEM,
        messages: [{ role: "user", content: `Video title: ${proj.short.title}\nEnd card line: ${proj.short.outroText || ""}\n\nNarration:\n${proj.short.script}` }],
      });
      if (res.stop_reason === "refusal") throw new Error("Claude declined to write the post text.");
      const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
      let o; try { o = JSON.parse(text); } catch { throw new Error("Claude's answer wasn't in the expected format. Try again."); }
      const post = {
        facebook: String(o.facebook_caption || "").slice(0, 2200), youtubeTitle: String(o.youtube_title || "").slice(0, 100),
        youtubeDescription: String(o.youtube_description || "").slice(0, 5000), tiktok: String(o.tiktok_caption || "").slice(0, 2200),
        hashtags: (o.hashtags || []).map((h) => String(h).replace(/^#/, "").trim()).filter(Boolean).slice(0, 12), createdAt: Date.now(),
        thumbnailText: String(o.thumbnail_text || "").replace(/[#\p{Extended_Pictographic}]/gu, "").trim().slice(0, 60), thumbnailHighlight: String(o.thumbnail_highlight || "").trim().slice(0, 30),
      };
      await patchProject(slug, { post });
      job.log += `Done: "${post.youtubeTitle}"\n`;
    };
  }

  /* ---------- step 4: ElevenLabs voice-over ---------- */
  async function elevenVoices() {
    const key = process.env.ELEVENLABS_API_KEY;
    if (!key) return { voices: [], defaultVoice: DEFAULT_VOICE, models: ELEVEN_MODELS };
    const r = await fetch(`${ELEVEN()}/v1/voices`, { headers: { "xi-api-key": key } });
    if (!r.ok) {
      const body = await r.text().catch(() => "");
      // A restricted key without "Voices: read" can still make speech: offer the channel voice only.
      if (r.status === 401 && /missing_permissions|voices_read/.test(body)) return { voices: [], defaultVoice: DEFAULT_VOICE, models: ELEVEN_MODELS, note: "This ElevenLabs key can't list voices, so only the channel voice is offered." };
      throw new Error(r.status === 401 ? "ElevenLabs didn't accept the API key." : `ElevenLabs answered ${r.status}`);
    }
    const j = await r.json();
    const voices = (j.voices || []).map((v) => ({ id: v.voice_id, name: v.name, labels: [v.labels?.accent, v.labels?.gender, v.labels?.age].filter(Boolean).join(", "), preview: v.preview_url || "" }));
    return { voices, defaultVoice: DEFAULT_VOICE, models: ELEVEN_MODELS };
  }

  // Step 4 always goes through the ElevenLabs connector (the user's claude.ai connection), via Claude Code:
  // the free ElevenLabs API key can't use the channel's library voice, the connector can.
  const EL = "mcp__claude_ai_ElevenLabs__";
  const VOICE_SCHEMA = { type: "object", additionalProperties: false, required: ["ok", "audio_url", "credits", "error"], properties: {
    ok: { type: "boolean" }, audio_url: { type: "string" }, credits: { type: "number" }, error: { type: "string" } } };
  const VOICE_SYSTEM = `You make one voice-over with the ElevenLabs tools and report the audio link. Steps:
1. Call ${EL}creative_generate_speech exactly once with: prompt = the text between <script> tags, copied exactly (keep every line break, "…" and punctuation; add nothing), voice_id and model_id as given, generations_count = 1.
2. Call ${EL}creative_get_generations with the returned flow_id and generation id, again and again, until its status is "completed" (or "failed").
3. Reply with JSON: ok = true, audio_url = the generation's preview_url (or full_res_url), credits = the credit cost the generate call reported, error = "".
If anything fails, reply ok = false and put the reason in error. Never generate more than once.`;
  function connectorVoiceStep(slug, { voiceId, modelId }) {
    return async (job) => {
      const proj = await getProject(slug);
      if (!claudeCodeReady()) throw new Error("Claude Code isn't installed on this Mac, so the app can't reach the ElevenLabs connection.");
      const voice = /^[A-Za-z0-9]{10,40}$/.test(voiceId || "") ? voiceId : DEFAULT_VOICE;
      const model = ELEVEN_MODELS.includes(modelId) ? modelId : "eleven_v4";
      job.log += `Making the voice-over through your ElevenLabs connection (voice ${voice.slice(0, 6)}…, ${model}, ${proj.short.words} words, about 1 minute)…\n`; job.progress = 0.05;
      const out = await runClaudeCode(`voice_id: ${voice}\nmodel_id: ${model}\n<script>\n${proj.short.script}\n</script>\n\nReply with the JSON only.`,
        { system: VOICE_SYSTEM, schema: VOICE_SCHEMA, model: "sonnet", timeoutMs: 420000, mcpTools: [`${EL}creative_generate_speech`, `${EL}creative_get_generations`] });
      if (!out.ok || !/^https:\/\/[^\s]+$/.test(out.audio_url || "")) throw new Error(`ElevenLabs connection: ${out.error || "no audio came back"}`);
      const r = await fetch(out.audio_url);
      if (!r.ok) throw new Error(`Couldn't download the voice-over from ElevenLabs (${r.status}).`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 2000) throw new Error("The voice-over from ElevenLabs was empty.");
      await fsp.writeFile(path.join(dirOf(slug), "voice.mp3"), buf);
      job.log += `Voice-over made (${out.credits ? `${out.credits} credits` : "credits not reported"}).\n`;
      job.elevenCredits = out.credits || 0;
    };
  }
  function voiceStep(slug, { voiceId, modelId, outFile, useExisting }) {
    return async (job) => {
      if (useExisting) {
        // Voice made outside the app (e.g. in a Claude chat): projects/<slug>/voice.mp3
        const src = path.join(dirOf(slug), "voice.mp3");
        const buf = await fsp.readFile(src).catch(() => null);
        if (!buf || buf.length < 2000) throw new Error("No voice.mp3 in this video's folder.");
        await fsp.writeFile(outFile, buf);
        job.voice = { voiceId: voiceId || "external", modelId: modelId || "external", file: path.basename(outFile), bytes: buf.length, createdAt: Date.now() };
        job.log += `Using the voice-over already in the video's folder (${(buf.length / 1e6).toFixed(2)} MB)\n`;
        job.progress = 0.4;
        return;
      }
      const key = process.env.ELEVENLABS_API_KEY;
      if (!key) throw new Error("Add your ElevenLabs API key first (Keys button).");
      const proj = await getProject(slug);
      if (!proj.short?.script) throw new Error("Make the short script first (step 3).");
      const voice = /^[A-Za-z0-9]{10,40}$/.test(voiceId || "") ? voiceId : DEFAULT_VOICE;
      const model = ELEVEN_MODELS.includes(modelId) ? modelId : ELEVEN_MODELS[0];
      job.log += `ElevenLabs: voice ${voice}, model ${model}, ${proj.short.words} words…\n`;
      job.progress = 0.1;
      const r = await fetch(`${ELEVEN()}/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
        body: JSON.stringify({ text: proj.short.script, model_id: model }),
      });
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        let msg = t; try { const j = JSON.parse(t); msg = j.detail?.message || j.detail?.status || JSON.stringify(j.detail || j); } catch {}
        throw new Error(`ElevenLabs answered ${r.status}: ${String(msg).slice(0, 300)}`);
      }
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 2000) throw new Error("ElevenLabs sent back an empty file.");
      await fsp.writeFile(path.join(dirOf(slug), "voice.mp3"), buf);
      await fsp.writeFile(outFile, buf);
      job.voice = { voiceId: voice, modelId: model, file: path.basename(outFile), bytes: buf.length, createdAt: Date.now() };
      job.log += `Saved voice-over (${(buf.length / 1e6).toFixed(2)} MB)\n`;
      job.progress = 0.4;
    };
  }

  return { connectorVoiceStep, paintStep, paintDir, paintReady, alignToScript, autoPlan, templatePost, PROJECTS, dirOf, keyStatus, setKeys, createProject, getProject, patchProject, listProjects, shortenStep, elevenVoices, voiceStep, planStep, postStep, anchorsFromScript, readJSON, writeJSON };
}
