import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alignmentToWordTimes,
  estimateWordTimes,
  guessLang,
  indexAtTime,
  rankVoices,
  segment,
  wordIndexAt,
} from "../core.js";

const ko = "바람이 창문을 두드렸다. 나는 편지를 펼쳤다!\n\n새 문단이 시작된다";

test("segment keeps exact offsets for sentences and words", () => {
  const { sentences, words } = segment(ko, "ko");
  assert.deepEqual(
    sentences.map((s) => s.text),
    ["바람이 창문을 두드렸다.", "나는 편지를 펼쳤다!", "새 문단이 시작된다"],
  );
  for (const s of sentences) assert.equal(ko.slice(s.start, s.end), s.text);
  assert.deepEqual(
    words.map((w) => ko.slice(w.start, w.end)),
    [
      "바람이",
      "창문을",
      "두드렸다",
      "나는",
      "편지를",
      "펼쳤다",
      "새",
      "문단이",
      "시작된다",
    ],
  );
});

test("estimated word times are increasing, inside the duration, and pause at punctuation", () => {
  const text = "하나, 둘 셋. 넷";
  const { words } = segment(text, "ko");
  const times = estimateWordTimes(text, words, 4);
  assert.equal(times.length, 4);
  for (let i = 1; i < times.length; i++) assert.ok(times[i].t > times[i - 1].t);
  assert.ok(times.at(-1).t < 4);
  // "셋." ends a sentence, so the gap before "넷" is longer than the gap after "둘".
  assert.ok(times[3].t - times[2].t > times[2].t - times[1].t);
});

test("alignment maps each word to the start time of its first character", () => {
  const words = [
    { start: 0, end: 2 },
    { start: 3, end: 5 },
  ];
  const alignment = { character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4] };
  assert.deepEqual(
    alignmentToWordTimes(words, alignment).map((t) => t.t),
    [0, 0.3],
  );
});

test("lookup helpers", () => {
  const times = [{ t: 0 }, { t: 1 }, { t: 2 }];
  assert.equal(indexAtTime(times, -1), -1);
  assert.equal(indexAtTime(times, 1.5), 1);
  assert.equal(indexAtTime(times, 9), 2);
  const words = [
    { start: 0, end: 3 },
    { start: 4, end: 7 },
  ];
  assert.equal(wordIndexAt(words, 0), 0);
  assert.equal(wordIndexAt(words, 3), 1);
  assert.equal(wordIndexAt(words, 5), 1);
});

test("rankVoices prefers natural voices in the document language", () => {
  const voices = [
    { name: "Yuna", lang: "ko-KR", localService: true },
    {
      name: "Microsoft SunHi Online (Natural) - Korean",
      lang: "ko-KR",
      localService: false,
    },
    { name: "Google US English", lang: "en-US", localService: false },
  ];
  assert.match(rankVoices(voices, "ko-KR")[0].voice.name, /Natural/);
  assert.equal(guessLang("안녕하세요 hello"), "ko-KR");
  assert.equal(guessLang("Hello there"), "en-US");
});
