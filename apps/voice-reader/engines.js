// Speech engines. Each one turns a chunk of text into sound and reports progress.
// Browser speech is free and offline-capable; the cloud engines use the reader's own API key,
// sent straight from the browser to the provider and stored only in localStorage.

export const OPENAI_VOICES = [
  { id: "marin", label: "Marin", note: "추천 · 가장 자연스러움" },
  { id: "cedar", label: "Cedar", note: "추천 · 차분한 남성톤" },
  { id: "coral", label: "Coral", note: "밝고 따뜻함" },
  { id: "sage", label: "Sage", note: "부드러움" },
  { id: "ballad", label: "Ballad", note: "감성적" },
  { id: "verse", label: "Verse", note: "표현력" },
  { id: "ash", label: "Ash", note: "또렷함" },
  { id: "alloy", label: "Alloy", note: "중립" },
  { id: "echo", label: "Echo", note: "낮은 톤" },
  { id: "fable", label: "Fable", note: "이야기체" },
  { id: "nova", label: "Nova", note: "경쾌함" },
  { id: "onyx", label: "Onyx", note: "깊은 저음" },
  { id: "shimmer", label: "Shimmer", note: "맑음" },
];

export const DEFAULT_INSTRUCTIONS =
  "책을 읽어 주는 사람 낭독자처럼 말하세요. 따뜻하고 차분한 목소리로, 문장의 의미에 맞게 억양을 자연스럽게 올리고 내리며, 쉼표와 마침표에서 사람처럼 숨을 고르세요. 기계적으로 또박또박 끊어 읽지 마세요.";

export const ELEVEN_MODELS = [
  { id: "eleven_multilingual_v2", note: "안정적 · 단어 타이밍 정확 (기본)" },
  { id: "eleven_v3", note: "감정 표현 풍부 · 5,000자 제한" },
  { id: "eleven_flash_v2_5", note: "빠르고 저렴" },
];

export class BrowserEngine {
  constructor() {
    this.synth =
      typeof window !== "undefined" ? window.speechSynthesis : undefined;
    this.utterance = null;
  }

  get available() {
    return Boolean(this.synth);
  }

  voices() {
    return this.synth ? this.synth.getVoices() : [];
  }

  /** Speak `text`; resolves true when finished, false when cancelled. */
  speak(text, { voice, rate, lang, onBoundary, onStart }) {
    return new Promise((resolve, reject) => {
      this.utterance = null;
      this.synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      if (voice) u.voice = voice;
      u.lang = voice?.lang || lang;
      u.rate = rate;
      u.onboundary = (e) => {
        if (e.name === "word" || e.name === undefined)
          onBoundary?.(e.charIndex);
      };
      u.onstart = () => onStart?.();
      u.onend = () => resolve(this.utterance === u);
      u.onerror = (e) => {
        if (e.error === "interrupted" || e.error === "canceled") resolve(false);
        else reject(new Error(`브라우저 음성 오류: ${e.error}`));
      };
      this.utterance = u;
      this.synth.speak(u);
    });
  }

  cancel() {
    this.utterance = null;
    this.synth?.cancel();
  }
}

async function failure(res, provider) {
  let detail = "";
  try {
    const body = await res.json();
    detail =
      body?.error?.message ||
      body?.detail?.message ||
      body?.detail ||
      JSON.stringify(body);
  } catch {
    detail = res.statusText;
  }
  if (res.status === 401) detail = `API 키가 올바르지 않습니다. (${detail})`;
  if (res.status === 429) detail = `사용량 한도에 걸렸습니다. (${detail})`;
  return new Error(`${provider} ${res.status}: ${detail}`);
}

export async function synthesizeOpenAI(text, cfg) {
  if (!cfg.key) throw new Error("설정에서 OpenAI API 키를 넣어 주세요.");
  const body = {
    model: cfg.model || "gpt-4o-mini-tts",
    voice: cfg.voice || "marin",
    input: text,
    response_format: "mp3",
  };
  if (cfg.instructions && !/^tts-1/.test(body.model))
    body.instructions = cfg.instructions;
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await failure(res, "OpenAI");
  return { blob: await res.blob(), alignment: null };
}

export async function synthesizeEleven(text, cfg, context = {}) {
  if (!cfg.key) throw new Error("설정에서 ElevenLabs API 키를 넣어 주세요.");
  if (!cfg.voiceId) throw new Error("ElevenLabs 음성을 먼저 골라 주세요.");
  const model = cfg.model || "eleven_multilingual_v2";
  const body = { text, model_id: model };
  // Neighbouring text lets the model keep intonation continuous across chunk boundaries.
  if (model !== "eleven_v3") {
    if (context.previousText) body.previous_text = context.previousText;
    if (context.nextText) body.next_text = context.nextText;
  }
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(cfg.voiceId)}/with-timestamps`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "xi-api-key": cfg.key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await failure(res, "ElevenLabs");
  const json = await res.json();
  const bytes = Uint8Array.from(atob(json.audio_base64), (c) =>
    c.charCodeAt(0),
  );
  return {
    blob: new Blob([bytes], { type: "audio/mpeg" }),
    alignment: json.alignment,
  };
}

export async function listElevenVoices(key) {
  const res = await fetch("https://api.elevenlabs.io/v1/voices", {
    headers: { "xi-api-key": key },
  });
  if (!res.ok) throw await failure(res, "ElevenLabs");
  const json = await res.json();
  return (json.voices || []).map((v) => ({
    id: v.voice_id,
    label: v.name,
    note: [v.labels?.gender, v.labels?.accent, v.labels?.description]
      .filter(Boolean)
      .join(" · "),
    previewUrl: v.preview_url,
  }));
}
