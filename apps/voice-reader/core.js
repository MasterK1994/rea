// Pure text and timing helpers shared by the reader UI and its tests.
// No DOM access here, so the module runs unchanged in Node and the browser.

const SENTENCE_FALLBACK = /[^.!?。！？\n]+(?:[.!?。！？]+["'”’)\]]*|\n+|$)/gu;
const WORD_FALLBACK = /[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu;

/** Split text into sentences and words, keeping character offsets into `text`. */
export function segment(text, locale = "ko") {
  return {
    sentences: splitSentences(text, locale),
    words: splitWords(text, locale),
  };
}

function splitSentences(text, locale) {
  const out = [];
  const push = (start, end) => {
    // Trim surrounding whitespace but keep offsets exact.
    while (start < end && /\s/u.test(text[start])) start++;
    while (end > start && /\s/u.test(text[end - 1])) end--;
    if (end > start) out.push({ start, end, text: text.slice(start, end) });
  };
  if (typeof Intl !== "undefined" && Intl.Segmenter) {
    const seg = new Intl.Segmenter(locale, { granularity: "sentence" });
    for (const s of seg.segment(text)) {
      // Intl keeps line breaks inside one sentence; treat blank lines as hard breaks.
      let cursor = s.index;
      const parts = s.segment.split(/(\n+)/u);
      for (const part of parts) {
        if (!/^\n+$/u.test(part)) push(cursor, cursor + part.length);
        cursor += part.length;
      }
    }
    return out;
  }
  for (const m of text.matchAll(SENTENCE_FALLBACK))
    push(m.index, m.index + m[0].length);
  return out;
}

function splitWords(text, locale) {
  const out = [];
  if (typeof Intl !== "undefined" && Intl.Segmenter) {
    const seg = new Intl.Segmenter(locale, { granularity: "word" });
    for (const w of seg.segment(text)) {
      if (w.isWordLike)
        out.push({ start: w.index, end: w.index + w.segment.length });
    }
    return mergeKoreanParticles(text, out);
  }
  for (const m of text.matchAll(WORD_FALLBACK))
    out.push({ start: m.index, end: m.index + m[0].length });
  return out;
}

// Intl splits some Hangul words from attached particles or numbers from units; a reader
// highlights whole space-delimited chunks, so join word-like pieces with no gap between them.
function mergeKoreanParticles(text, words) {
  const merged = [];
  for (const w of words) {
    const prev = merged[merged.length - 1];
    if (prev && prev.end === w.start) prev.end = w.end;
    else merged.push({ ...w });
  }
  return merged;
}

const PAUSE_WEIGHT = [
  [/[.!?。！？…]/u, 9],
  [/[,;:、，·\-–—]/u, 5],
  [/\n/u, 9],
];

/**
 * Estimate when each word in `text` is spoken, for audio that comes without timestamps.
 * Each word weighs its length plus a small gap; punctuation after it adds a pause.
 * Returns [{start, end, t}] with char offsets relative to `text` and start time in seconds.
 */
export function estimateWordTimes(text, words, duration) {
  if (!words.length || !(duration > 0)) return [];
  const weights = words.map((w, i) => {
    const gapText = text.slice(
      w.end,
      i + 1 < words.length ? words[i + 1].start : text.length,
    );
    let pause = 1.5;
    for (const [re, weight] of PAUSE_WEIGHT)
      if (re.test(gapText)) pause = Math.max(pause, weight);
    return { len: w.end - w.start, pause };
  });
  const total = weights.reduce((sum, w) => sum + w.len + w.pause, 0);
  const lead = 0.15 * Math.min(1, duration); // most engines start with a short silence
  const scale = (duration - lead) / total;
  let t = lead;
  return words.map((w, i) => {
    const entry = { start: w.start, end: w.end, t };
    t += (weights[i].len + weights[i].pause) * scale;
    return entry;
  });
}

/** Convert ElevenLabs-style character alignment into word start times. */
export function alignmentToWordTimes(words, alignment, offset = 0) {
  if (!alignment || !alignment.character_start_times_seconds) return [];
  const starts = alignment.character_start_times_seconds;
  return words.map((w) => {
    const idx = Math.min(Math.max(w.start - offset, 0), starts.length - 1);
    return { start: w.start, end: w.end, t: starts[idx] ?? 0 };
  });
}

/** Index of the last entry whose time is <= t (binary search), or -1. */
export function indexAtTime(times, t) {
  let lo = 0;
  let hi = times.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid].t <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Index of the word containing or following char offset `pos`. */
export function wordIndexAt(words, pos) {
  let lo = 0;
  let hi = words.length - 1;
  let found = words.length ? words.length - 1 : -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].end > pos) {
      found = mid;
      hi = mid - 1;
    } else lo = mid + 1;
  }
  return found;
}

const NATURAL_HINTS = [
  [/natural|neural|online/i, 50],
  [/google/i, 30],
  [/premium|enhanced|siri/i, 30],
  [/microsoft/i, 5],
];

/** True for voices that are usually neural / human-sounding rather than robotic. */
export function isNaturalVoice(v) {
  return (
    /natural|neural|online|google|premium|enhanced|siri/i.test(v.name) ||
    v.localService === false
  );
}

/** Score browser voices so the most human-sounding ones for `lang` come first. */
export function rankVoices(voices, lang) {
  const base = (lang || "").toLowerCase().split("-")[0];
  const score = (v) => {
    const vlang = (v.lang || "").toLowerCase();
    let s = 0;
    if (vlang === (lang || "").toLowerCase()) s += 100;
    else if (vlang.split(/[-_]/)[0] === base) s += 80;
    for (const [re, pts] of NATURAL_HINTS) if (re.test(v.name)) s += pts;
    if (!v.localService) s += 10; // cloud voices are usually the neural ones
    return s;
  };
  return [...voices]
    .map((v) => ({ voice: v, score: score(v) }))
    .sort((a, b) => b.score - a.score);
}

/** Rough language guess for picking a default voice. */
export function guessLang(text) {
  const sample = text.slice(0, 2000);
  const hangul = (sample.match(/[가-힣]/gu) || []).length;
  const kana = (sample.match(/[぀-ヿ]/gu) || []).length;
  const han = (sample.match(/[一-鿿]/gu) || []).length;
  const latin = (sample.match(/[a-z]/giu) || []).length;
  const max = Math.max(hangul, kana, han, latin);
  if (max === 0) return "ko-KR";
  if (max === hangul) return "ko-KR";
  if (max === kana) return "ja-JP";
  if (max === han) return "zh-CN";
  return "en-US";
}
