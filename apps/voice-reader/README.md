# 소리결 (Sorigyeol) voice reader

A static, original text-to-speech reader inspired by the feature set of
commercial "listen to any text" apps: paste text or open a file, pick a voice,
and listen while the current sentence and word are highlighted.

It has no server, build step or npm dependency. Open it through any static
file server:

```sh
cd apps/voice-reader
python3 -m http.server 4321
# open http://127.0.0.1:4321/
```

## Features

- Text input by paste, TXT, Markdown, HTML or PDF (PDF text via pdf.js from jsDelivr).
- Sentence and word highlighting; click a word to read from its sentence.
- Speed 0.5×–3× with pitch preserved; `Space` play/pause, `←`/`→` sentence skip.
- Three speech engines, chosen in the voice dialog:

| Engine                          | Cost              | Naturalness                                                                                                                                    | Word highlight                                                  |
| ------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Browser (Web Speech API)        | Free              | Depends on the OS/browser. Edge "Natural" and Chrome "Google" voices are good; built-in voices sound robotic. Natural voices are ranked first. | Exact when the voice sends boundary events, otherwise estimated |
| OpenAI `gpt-4o-mini-tts`        | Paid, own API key | Very natural; follows a speaking-style instruction (a warm narrator prompt is the default).                                                    | Estimated from word length and punctuation                      |
| ElevenLabs (`/with-timestamps`) | Paid, own API key | Most expressive; previous/next text is sent so intonation carries across chunks.                                                               | Exact (character alignment)                                     |

Cloud audio is generated in sentence-aligned chunks (a short first chunk for a
fast start), the next chunk is prefetched, and each chunk is cached for the
session so replaying costs nothing.

API keys are stored only in this browser's `localStorage` and sent directly to
the chosen provider. OpenAI lists `gpt-4o-mini-tts` as shutting down on
2027-01-06; enter a newer model id in the model field when one is available
for `/v1/audio/speech`.

## Tests

```sh
node --test apps/voice-reader/test/core.test.mjs
```
