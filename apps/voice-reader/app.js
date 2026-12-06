import {
  alignmentToWordTimes,
  estimateWordTimes,
  guessLang,
  indexAtTime,
  isNaturalVoice,
  rankVoices,
  segment,
  wordIndexAt,
} from "./core.js";
import {
  BrowserEngine,
  DEFAULT_INSTRUCTIONS,
  ELEVEN_MODELS,
  OPENAI_VOICES,
  listElevenVoices,
  synthesizeEleven,
  synthesizeOpenAI,
} from "./engines.js";

const $ = (sel) => document.querySelector(sel);
const SPEEDS = [0.5, 0.75, 1, 1.15, 1.25, 1.5, 1.75, 2, 2.5, 3];
const ENGINE_LABEL = {
  browser: "브라우저 음성",
  openai: "OpenAI 신경망",
  eleven: "ElevenLabs 신경망",
};
const PREVIEW_TEXT = {
  ko: "안녕하세요. 오늘 읽을 글을 제가 차분하게 들려드릴게요.",
  en: "Hi there. Sit back, and I'll read this to you at a comfortable pace.",
  ja: "こんにちは。今日の文章を、落ち着いた声で読み上げますね。",
  zh: "你好。我会用平稳的声音为你朗读今天的文章。",
};
const SAMPLE_TEXT = `읽는다는 것은 꼭 눈으로만 하는 일이 아니다. 오래전 사람들은 이야기를 귀로 들으며 배웠고, 마을의 이야기꾼은 목소리의 높낮이와 쉼만으로 듣는 이를 웃기고 울렸다.

좋은 낭독은 글자를 소리로 바꾸는 것 이상이다. 쉼표에서는 잠깐 숨을 고르고, 질문에서는 끝을 살짝 올리며, 중요한 낱말 앞에서는 한 박자 머문다. 사람의 목소리가 편안하게 들리는 까닭은 바로 이런 작은 리듬 때문이다.

이 리더는 그 리듬을 최대한 살리려고 한다. 문장을 자연스러운 단위로 나누어 읽고, 앞뒤 문맥을 함께 넘겨 억양이 끊기지 않게 하며, 지금 읽는 낱말을 화면에 표시한다. 이제 편히 기대어 들어 보자.`;
const SAMPLE_TEXT_EN = `Reading does not have to happen with your eyes alone. Long before printed books, people learned by listening, and a good storyteller could hold a whole room with nothing but the rise and fall of a voice.

A natural reading is more than turning letters into sound. It pauses briefly at a comma, lifts slightly at the end of a question, and lingers for a beat before an important word. Those small rhythms are what make a human voice easy to follow.

This reader tries to keep that rhythm. It reads in natural phrases, carries the surrounding context so the tone doesn't break, and highlights each word as it is spoken. So sit back, and listen.`;

// ---------- settings ----------
const settings = Object.assign(
  {
    engine: "browser",
    speed: 1,
    browserVoice: "",
    naturalOnly: true,
    openai: {
      key: "",
      model: "gpt-4o-mini-tts",
      voice: "marin",
      instructions: DEFAULT_INSTRUCTIONS,
    },
    eleven: {
      key: "",
      model: "eleven_multilingual_v2",
      voiceId: "",
      voiceName: "",
      voices: [],
    },
  },
  JSON.parse(localStorage.getItem("sorigyeol.settings") || "{}"),
);
const saveSettings = () =>
  localStorage.setItem("sorigyeol.settings", JSON.stringify(settings));

// ---------- document ----------
const doc = {
  text: "",
  lang: "ko-KR",
  sentences: [],
  words: [],
  wordSentence: [],
  wordEls: [],
};
const view = $("#reading-view");
const editor = $("#editor");

function setText(text) {
  stop();
  doc.text = text.replace(/\r\n?/g, "\n");
  doc.lang = guessLang(doc.text);
  const { sentences, words } = segment(doc.text, doc.lang.split("-")[0]);
  doc.sentences = sentences;
  doc.words = words;
  let si = 0;
  doc.wordSentence = words.map((w) => {
    while (si < sentences.length - 1 && w.start >= sentences[si].end) si++;
    return si;
  });
  player.sentence = 0;
  player.word = -1;
  if (settings.engine === "browser" && doc.text) ensureBrowserVoiceForLang();
  localStorage.setItem("sorigyeol.text", doc.text);
  render();
  updateProgress();
}

function render() {
  const frag = document.createDocumentFragment();
  let cursor = 0;
  doc.wordEls = doc.words.map((w, i) => {
    if (w.start > cursor) frag.append(doc.text.slice(cursor, w.start));
    const span = document.createElement("span");
    span.className = "w";
    span.dataset.i = String(i);
    span.textContent = doc.text.slice(w.start, w.end);
    frag.append(span);
    cursor = w.end;
    return span;
  });
  if (cursor < doc.text.length) frag.append(doc.text.slice(cursor));
  view.replaceChildren(frag);
}

let litSentence = -1;
function highlightWord(i) {
  if (i === player.word || i < 0 || i >= doc.words.length) return;
  doc.wordEls[player.word]?.classList.remove("cur");
  player.word = i;
  const el = doc.wordEls[i];
  el.classList.add("cur");
  const s = doc.wordSentence[i];
  if (s !== litSentence) {
    paintSentence(litSentence, false);
    paintSentence(s, true);
    litSentence = s;
  }
  player.sentence = s;
  keepVisible(el);
  updateProgress();
}

function paintSentence(s, on) {
  if (s < 0) return;
  doc.wordSentence.forEach((ws, i) => {
    if (ws === s) doc.wordEls[i].classList.toggle("s", on);
  });
}

function clearHighlight() {
  doc.wordEls[player.word]?.classList.remove("cur");
  paintSentence(litSentence, false);
  litSentence = -1;
  player.word = -1;
}

function keepVisible(el) {
  const box = view.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (r.top < box.top + 30 || r.bottom > box.bottom - 30) {
    view.scrollTo({
      top: view.scrollTop + r.top - box.top - box.height / 3,
      behavior: "smooth",
    });
  }
}

function updateProgress() {
  const pct = doc.words.length
    ? ((player.word + 1) / doc.words.length) * 100
    : 0;
  $("#progress-bar").style.width = `${pct}%`;
}

// ---------- player ----------
const browser = new BrowserEngine();
const audio = new Audio();
audio.preservesPitch = true;
const previewAudio = new Audio();
const player = {
  session: 0,
  state: "idle",
  sentence: 0,
  word: -1,
  chunk: null,
  times: null,
  finish: null,
  raf: 0,
};
const cache = new Map();

function setState(state, note) {
  player.state = state;
  const btn = $("#play-btn");
  btn.textContent = state === "playing" || state === "loading" ? "❚❚" : "▶";
  btn.setAttribute("aria-label", state === "playing" ? "일시정지" : "재생");
  btn.classList.toggle("loading", state === "loading");
  const labels = {
    idle: "준비됨",
    loading: "음성을 만드는 중…",
    playing: "재생 중",
    paused: "일시정지",
  };
  $("#status").textContent = note || labels[state];
  if ("mediaSession" in navigator)
    navigator.mediaSession.playbackState =
      state === "playing" ? "playing" : "paused";
}

function chunkFrom(si, first) {
  const s0 = doc.sentences[si];
  if (!s0) return null;
  // Browser voices speak one sentence at a time (reliable events, no long-utterance cut-offs).
  // Cloud voices get several sentences so intonation flows; the first chunk is short to start fast.
  const max =
    settings.engine === "browser"
      ? 0
      : first
        ? 260
        : settings.eleven.model === "eleven_v3"
          ? 1200
          : 900;
  let last = si;
  while (
    last + 1 < doc.sentences.length &&
    doc.sentences[last + 1].end - s0.start <= max
  )
    last++;
  const end = doc.sentences[last].end;
  return {
    start: s0.start,
    end,
    firstSentence: si,
    lastSentence: last,
    text: doc.text.slice(s0.start, end),
  };
}

function wordsIn(chunk) {
  const base = wordIndexAt(doc.words, chunk.start);
  const rel = [];
  for (
    let i = base;
    i >= 0 && i < doc.words.length && doc.words[i].start < chunk.end;
    i++
  ) {
    rel.push({
      start: doc.words[i].start - chunk.start,
      end: doc.words[i].end - chunk.start,
    });
  }
  return { base, rel };
}

async function start(si) {
  const token = ++player.session;
  haltOutputs();
  previewAudio.pause();
  if (!doc.sentences.length)
    return toast("읽을 글이 없습니다. 글을 붙여 넣거나 파일을 열어 주세요.");
  if (settings.engine === "browser") ensureBrowserVoiceForLang();
  clearHighlight();
  try {
    let first = true;
    while (si < doc.sentences.length && token === player.session) {
      const chunk = chunkFrom(si, first);
      first = false;
      player.chunk = chunk;
      const done =
        settings.engine === "browser"
          ? await speakBrowser(chunk, token)
          : await playCloud(chunk, token);
      if (!done || token !== player.session) return;
      si = chunk.lastSentence + 1;
    }
    if (token === player.session) {
      setState("idle", "끝까지 읽었습니다");
      clearHighlight();
      player.sentence = 0;
    }
  } catch (err) {
    if (token !== player.session) return;
    setState("idle");
    toast(err.message || String(err));
  }
}

const boundaryVoices = new Set();

async function speakBrowser(chunk, token) {
  if (!browser.available)
    throw new Error("이 브라우저는 음성 합성을 지원하지 않습니다.");
  setState("playing");
  const { base, rel } = wordsIn(chunk);
  const voice = currentBrowserVoice();
  const voiceKey = voice?.voiceURI || "default";
  let heard = false;
  let began = 0;
  // Some voices (often cloud ones in Chrome) never send word boundaries; estimate for those.
  // The clock starts at the utterance's real start (engines can lag seconds after speak()),
  // and a voice that has sent boundaries once is trusted and never estimated again.
  const charsPerSecond = doc.lang.startsWith("en") ? 15 : 12;
  const estimate = estimateWordTimes(
    chunk.text,
    rel,
    chunk.text.length / (charsPerSecond * settings.speed),
  );
  const timer = setInterval(() => {
    if (heard || !began || boundaryVoices.has(voiceKey)) return;
    if (token !== player.session) return;
    const elapsed = (performance.now() - began) / 1000;
    if (elapsed < 0.8) return;
    const idx = indexAtTime(estimate, elapsed);
    if (idx >= 0) highlightWord(base + idx);
  }, 100);
  try {
    return await browser.speak(chunk.text, {
      voice,
      rate: settings.speed,
      lang: doc.lang,
      onStart: () => {
        began = performance.now();
      },
      onBoundary: (ci) => {
        if (token !== player.session) return;
        heard = true;
        boundaryVoices.add(voiceKey);
        highlightWord(wordIndexAt(doc.words, chunk.start + ci));
      },
    });
  } finally {
    clearInterval(timer);
  }
}

function cacheKey(text) {
  const e = settings.engine;
  if (e === "openai")
    return [
      "openai",
      settings.openai.model,
      settings.openai.voice,
      settings.openai.instructions,
      text,
    ].join("|");
  return ["eleven", settings.eleven.model, settings.eleven.voiceId, text].join(
    "|",
  );
}

function getAudio(chunk) {
  const key = cacheKey(chunk.text);
  if (!cache.has(key)) {
    const context = {
      previousText: doc.text.slice(Math.max(0, chunk.start - 300), chunk.start),
      nextText: doc.text.slice(chunk.end, chunk.end + 300),
    };
    const job = (
      settings.engine === "openai"
        ? synthesizeOpenAI(chunk.text, settings.openai)
        : synthesizeEleven(chunk.text, settings.eleven, context)
    ).then((r) => ({
      url: URL.createObjectURL(r.blob),
      alignment: r.alignment,
    }));
    job.catch(() => cache.delete(key));
    cache.set(key, job);
  }
  return cache.get(key);
}

async function playCloud(chunk, token) {
  setState("loading");
  const item = await getAudio(chunk);
  if (token !== player.session) return false;
  const next = chunkFrom(chunk.lastSentence + 1, false);
  if (next) getAudio(next).catch(() => {}); // prefetch so the next chunk starts without a gap

  audio.src = item.url;
  audio.playbackRate = settings.speed;
  await new Promise((resolve, reject) => {
    audio.onloadedmetadata = resolve;
    audio.onerror = () => reject(new Error("오디오를 재생할 수 없습니다."));
  });
  const { base, rel } = wordsIn(chunk);
  const duration = Number.isFinite(audio.duration)
    ? audio.duration
    : chunk.text.length / 12;
  const times = item.alignment
    ? alignmentToWordTimes(rel, item.alignment)
    : estimateWordTimes(chunk.text, rel, duration);
  player.times = { base, times };
  if (player.seekSentence != null) {
    seekWithinChunk(player.seekSentence);
    player.seekSentence = null;
  }
  const finished = new Promise((resolve) => {
    player.finish = resolve;
    audio.onended = () => resolve(true);
  });
  await audio.play();
  if (token !== player.session) return false;
  setState("playing");
  tick();
  return finished;
}

function tick() {
  cancelAnimationFrame(player.raf);
  const loop = () => {
    if (!player.times || audio.paused) return;
    const idx = indexAtTime(player.times.times, audio.currentTime);
    if (idx >= 0) highlightWord(player.times.base + idx);
    player.raf = requestAnimationFrame(loop);
  };
  loop();
}

function seekWithinChunk(si) {
  const c = player.chunk;
  if (!c || !player.times || si < c.firstSentence || si > c.lastSentence)
    return false;
  const target = doc.sentences[si].start;
  const entry = player.times.times.find((t) => t.start + c.start >= target);
  if (!entry) return false;
  audio.currentTime = Math.max(0, entry.t - 0.05);
  return true;
}

function haltOutputs() {
  cancelAnimationFrame(player.raf);
  browser.cancel();
  audio.pause();
  player.finish?.(false);
  player.finish = null;
  player.times = null;
}

function stop() {
  player.session++;
  haltOutputs();
  setState("idle");
}

function togglePlay() {
  if (!editor.hidden) applyEditor();
  if (player.state === "playing" || player.state === "loading") {
    if (settings.engine === "browser" || player.state === "loading") {
      player.session++;
      haltOutputs();
    } else {
      audio.pause();
    }
    setState("paused");
  } else if (
    player.state === "paused" &&
    settings.engine !== "browser" &&
    player.times
  ) {
    audio.play().then(() => {
      setState("playing");
      tick();
    });
  } else {
    start(player.sentence);
  }
}

function jumpSentence(delta) {
  const target = Math.min(
    Math.max(player.sentence + delta, 0),
    doc.sentences.length - 1,
  );
  jumpTo(target);
}

function jumpTo(si) {
  if (player.state === "idle") {
    player.sentence = si;
    const w = wordIndexAt(doc.words, doc.sentences[si]?.start ?? 0);
    clearHighlight();
    highlightWord(w);
    return;
  }
  if (settings.engine !== "browser" && seekWithinChunk(si)) {
    if (player.state === "paused") audio.play().then(() => setState("playing"));
    tick();
    return;
  }
  start(si);
}

function setSpeed(v) {
  settings.speed = v;
  saveSettings();
  $("#speed-btn").textContent = `${v.toFixed(v % 1 && (v * 10) % 1 ? 2 : 1)}×`;
  audio.playbackRate = v;
  if (settings.engine === "browser" && player.state === "playing")
    start(player.sentence);
}

function stepSpeed(dir) {
  const i = SPEEDS.findIndex((s) => s >= settings.speed - 1e-6);
  setSpeed(
    SPEEDS[Math.min(Math.max((i < 0 ? 2 : i) + dir, 0), SPEEDS.length - 1)],
  );
}

// ---------- voices ----------
function currentBrowserVoice() {
  return (
    browser.voices().find((v) => v.voiceURI === settings.browserVoice) || null
  );
}

function ensureBrowserVoiceForLang() {
  const base = doc.lang.split("-")[0];
  const cur = currentBrowserVoice();
  if (cur && cur.lang.toLowerCase().startsWith(base)) return;
  const best = rankVoices(browser.voices(), doc.lang)[0]?.voice;
  if (best && best.lang.toLowerCase().startsWith(base)) {
    settings.browserVoice = best.voiceURI;
    saveSettings();
    updateVoiceChip();
    if (cur) toast(`글의 언어에 맞춰 음성을 ${best.name}(으)로 바꿨습니다.`);
  }
}

function voiceListFor(engine) {
  if (engine === "openai")
    return OPENAI_VOICES.map((v) => ({
      ...v,
      selected: v.id === settings.openai.voice,
    }));
  if (engine === "eleven") {
    return settings.eleven.voices.map((v) => ({
      ...v,
      selected: v.id === settings.eleven.voiceId,
    }));
  }
  const base = doc.lang.split("-")[0];
  let ranked = rankVoices(browser.voices(), doc.lang).filter((r) =>
    r.voice.lang.toLowerCase().startsWith(base),
  );
  if (!ranked.length) ranked = rankVoices(browser.voices(), doc.lang);
  if (settings.naturalOnly) {
    const natural = ranked.filter((r) => isNaturalVoice(r.voice));
    if (natural.length) ranked = natural;
  }
  return ranked.map(({ voice }) => ({
    id: voice.voiceURI,
    label: voice.name,
    note: `${voice.lang}${voice.localService ? " · 기기 내장" : " · 온라인"}`,
    selected: voice.voiceURI === settings.browserVoice,
  }));
}

function renderVoiceList() {
  const engine = dialogEngine;
  const list = $("#voice-list");
  const items = voiceListFor(engine);
  list.replaceChildren();
  if (!items.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent =
      engine === "eleven"
        ? "API 키를 넣고 ‘내 음성 목록 불러오기’를 누르세요."
        : "사용할 수 있는 음성이 없습니다.";
    list.append(li);
    return;
  }
  for (const v of items) {
    const li = document.createElement("li");
    li.classList.toggle("selected", v.selected);
    li.innerHTML = `<span class="avatar"></span><span class="info"><strong></strong><small></small></span><button type="button" class="preview">미리 듣기</button>`;
    li.querySelector(".avatar").textContent =
      v.label.trim()[0]?.toUpperCase() || "?";
    li.querySelector("strong").textContent = v.label;
    li.querySelector("small").textContent = v.note || "";
    li.addEventListener("click", (e) => {
      if (e.target.closest(".preview")) return previewVoice(engine, v);
      selectVoice(engine, v);
    });
    list.append(li);
  }
}

function selectVoice(engine, v) {
  if (player.state !== "idle") stop();
  settings.engine = engine;
  if (engine === "browser") settings.browserVoice = v.id;
  if (engine === "openai") settings.openai.voice = v.id;
  if (engine === "eleven") {
    settings.eleven.voiceId = v.id;
    settings.eleven.voiceName = v.label;
  }
  saveSettings();
  updateVoiceChip();
  renderVoiceList();
}

async function previewVoice(engine, v) {
  stop();
  previewAudio.pause();
  const text = PREVIEW_TEXT[doc.lang.split("-")[0]] || PREVIEW_TEXT.en;
  try {
    if (engine === "browser") {
      const voice = browser.voices().find((x) => x.voiceURI === v.id);
      await browser.speak(text, {
        voice,
        rate: settings.speed,
        lang: doc.lang,
      });
    } else if (engine === "eleven" && v.previewUrl) {
      previewAudio.src = v.previewUrl; // free sample hosted by the provider
      await previewAudio.play();
    } else {
      const cfg =
        engine === "openai"
          ? { ...settings.openai, voice: v.id }
          : { ...settings.eleven, voiceId: v.id };
      const r =
        engine === "openai"
          ? await synthesizeOpenAI(text, cfg)
          : await synthesizeEleven(text, cfg);
      previewAudio.src = URL.createObjectURL(r.blob);
      previewAudio.playbackRate = settings.speed;
      await previewAudio.play();
    }
  } catch (err) {
    toast(err.message || String(err));
  }
}

function updateVoiceChip() {
  let name = "음성 선택";
  if (settings.engine === "browser")
    name = currentBrowserVoice()?.name || "기본 음성";
  if (settings.engine === "openai")
    name =
      OPENAI_VOICES.find((v) => v.id === settings.openai.voice)?.label ||
      settings.openai.voice;
  if (settings.engine === "eleven")
    name = settings.eleven.voiceName || "음성을 골라 주세요";
  $("#voice-name").textContent = name;
  $("#voice-engine").textContent = ENGINE_LABEL[settings.engine];
  $("#voice-avatar").textContent = name.trim()[0]?.toUpperCase() || "A";
}

// ---------- dialog ----------
const dialog = $("#voice-dialog");
let dialogEngine = settings.engine;

function showEngine(engine) {
  dialogEngine = engine;
  document
    .querySelectorAll(".engine-tabs button")
    .forEach((b) =>
      b.setAttribute("aria-selected", String(b.dataset.engine === engine)),
    );
  document
    .querySelectorAll(".engine-panel")
    .forEach((p) => p.classList.toggle("active", p.dataset.panel === engine));
  renderVoiceList();
}

function bindDialog() {
  $("#voice-btn").addEventListener("click", () => {
    showEngine(settings.engine);
    dialog.showModal();
  });
  document
    .querySelectorAll(".engine-tabs button")
    .forEach((b) =>
      b.addEventListener("click", () => showEngine(b.dataset.engine)),
    );
  $("#natural-only").checked = settings.naturalOnly;
  $("#natural-only").addEventListener("change", (e) => {
    settings.naturalOnly = e.target.checked;
    saveSettings();
    renderVoiceList();
  });
  const fields = [
    ["#openai-key", settings.openai, "key"],
    ["#openai-model", settings.openai, "model"],
    ["#openai-instructions", settings.openai, "instructions"],
    ["#eleven-key", settings.eleven, "key"],
  ];
  for (const [sel, obj, prop] of fields) {
    $(sel).value = obj[prop] || "";
    $(sel).addEventListener("change", (e) => {
      obj[prop] = e.target.value.trim();
      saveSettings();
    });
  }
  const model = $("#eleven-model");
  for (const m of ELEVEN_MODELS)
    model.add(new Option(`${m.id} — ${m.note}`, m.id));
  model.value = settings.eleven.model;
  model.addEventListener("change", () => {
    settings.eleven.model = model.value;
    saveSettings();
  });
  $("#eleven-load").addEventListener("click", async () => {
    settings.eleven.key = $("#eleven-key").value.trim();
    try {
      settings.eleven.voices = await listElevenVoices(settings.eleven.key);
      saveSettings();
      renderVoiceList();
    } catch (err) {
      toast(err.message);
    }
  });
  $("#forget-keys").addEventListener("click", () => {
    settings.openai.key = "";
    settings.eleven.key = "";
    $("#openai-key").value = "";
    $("#eleven-key").value = "";
    saveSettings();
    toast("저장된 API 키를 지웠습니다.");
  });
  dialog.addEventListener("close", () => {
    if (dialogEngine !== settings.engine && dialogEngine === "openai")
      selectVoice("openai", { id: settings.openai.voice });
    if (dialogEngine !== settings.engine && dialogEngine === "browser")
      selectVoice("browser", { id: settings.browserVoice });
    previewAudio.pause();
  });
}

// ---------- input ----------
function applyEditor() {
  if (editor.value !== doc.text) setText(editor.value);
  editor.hidden = true;
  view.hidden = false;
  $("#mode-btn").textContent = "편집";
}

function openEditor() {
  stop();
  editor.value = doc.text;
  editor.hidden = false;
  view.hidden = true;
  $("#mode-btn").textContent = "읽기 모드";
  editor.focus();
}

async function loadFile(file) {
  try {
    setState("idle", `${file.name} 불러오는 중…`);
    const name = file.name.toLowerCase();
    let text;
    if (name.endsWith(".pdf") || file.type === "application/pdf")
      text = await pdfToText(file);
    else if (/\.html?$/.test(name) || file.type === "text/html")
      text = htmlToText(await file.text());
    else if (name.endsWith(".md")) text = markdownToText(await file.text());
    else text = await file.text();
    applyEditor();
    setText(text.trim());
    setState("idle", `${file.name} · ${doc.sentences.length}문장`);
  } catch (err) {
    setState("idle");
    toast(`파일을 읽지 못했습니다: ${err.message}`);
  }
}

function htmlToText(html) {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("script,style,nav,header,footer,aside,noscript").forEach(
    (n) => n.remove(),
  );
  const root = d.querySelector("article, main") || d.body;
  root
    .querySelectorAll("p,h1,h2,h3,h4,li,br,div")
    .forEach((n) => n.append("\n"));
  return root.textContent.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n");
}

function markdownToText(md) {
  return md
    .replace(/```[\s\S]*?```/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/[*_`~]+/g, "");
}

const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/";
async function pdfToText(file) {
  const pdfjs = await import(`${PDFJS}pdf.min.mjs`);
  pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.mjs`;
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() })
    .promise;
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    pages.push(
      content.items.map((it) => it.str + (it.hasEOL ? "\n" : "")).join(""),
    );
  }
  const text = pages.join("\n\n").trim();
  if (!text)
    throw new Error("글자가 없는 PDF입니다. 스캔본이라면 OCR이 필요합니다.");
  return text;
}

// ---------- misc ----------
let toastTimer = 0;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 5000);
}

function bindControls() {
  $("#play-btn").addEventListener("click", togglePlay);
  $("#prev-btn").addEventListener("click", () => jumpSentence(-1));
  $("#next-btn").addEventListener("click", () => jumpSentence(1));
  $("#slower-btn").addEventListener("click", () => stepSpeed(-1));
  $("#faster-btn").addEventListener("click", () => stepSpeed(1));
  $("#speed-btn").addEventListener("click", () => {
    const i = SPEEDS.findIndex((s) => s >= settings.speed - 1e-6);
    setSpeed(SPEEDS[(i + 1) % SPEEDS.length]);
  });
  $("#progress").addEventListener("click", (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const w = Math.floor(((e.clientX - r.left) / r.width) * doc.words.length);
    if (doc.words[w]) jumpTo(doc.wordSentence[w]);
  });
  view.addEventListener("click", (e) => {
    const w = e.target.closest(".w");
    if (!w) return;
    const si = doc.wordSentence[Number(w.dataset.i)];
    if (player.state === "idle" || player.state === "paused") start(si);
    else jumpTo(si);
  });
  $("#mode-btn").addEventListener("click", () =>
    editor.hidden ? openEditor() : applyEditor(),
  );
  $("#sample-btn").addEventListener("click", () => {
    applyEditor();
    setText(SAMPLE_TEXT);
  });
  $("#sample-en-btn").addEventListener("click", () => {
    applyEditor();
    setText(SAMPLE_TEXT_EN);
  });
  $("#clear-btn").addEventListener("click", () => {
    setText("");
    openEditor();
  });
  $("#hero-demo").addEventListener("click", () => {
    applyEditor();
    setText(SAMPLE_TEXT);
    $("#reader").scrollIntoView({ behavior: "smooth" });
    start(0);
  });
  $("#file-input").addEventListener(
    "change",
    (e) => e.target.files[0] && loadFile(e.target.files[0]),
  );
  const zone = $("#drop-zone");
  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    zone.classList.add("dragging");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("dragging"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("dragging");
    if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
  });
  document.addEventListener("keydown", (e) => {
    if (
      e.target.closest("input, textarea, select, dialog") ||
      e.metaKey ||
      e.ctrlKey
    )
      return;
    if (e.code === "Space") {
      e.preventDefault();
      togglePlay();
    } else if (e.key === "ArrowLeft") jumpSentence(-1);
    else if (e.key === "ArrowRight") jumpSentence(1);
  });
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: "소리결",
      artist: "텍스트 낭독",
    });
    navigator.mediaSession.setActionHandler("play", togglePlay);
    navigator.mediaSession.setActionHandler("pause", togglePlay);
    navigator.mediaSession.setActionHandler("previoustrack", () =>
      jumpSentence(-1),
    );
    navigator.mediaSession.setActionHandler("nexttrack", () => jumpSentence(1));
  }
}

function init() {
  bindControls();
  bindDialog();
  setSpeed(settings.speed);
  setText(localStorage.getItem("sorigyeol.text") || SAMPLE_TEXT);
  updateVoiceChip();
  if (browser.available) {
    const refresh = () => {
      if (!settings.browserVoice) ensureBrowserVoiceForLang();
      updateVoiceChip();
      if (dialog.open && dialogEngine === "browser") renderVoiceList();
    };
    speechSynthesis.addEventListener("voiceschanged", refresh);
    refresh();
  }
}

init();
