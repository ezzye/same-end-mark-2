# Hosted programme transcription

The coordinator advertises a transcription URL at `/api/config` when `ProgrammeTranscriptionMode` is `free-only` and the stack already has its OpenAI project key. The URL is on the existing AI Lambda. The room coordinator and browser do not receive the key. The private upload route is separate from the text editorial routes and the media streams.

## Request and response

Send a `POST` to the advertised `/api/transcription` URL without a query string. The browser supplies `Authorization: Bearer <host token>` and the `X-Room-Id`, `X-Source-Key` and `X-Request-Id` headers. The raw body is `audio/wav` with mono little-endian PCM16 at 16 kHz. Each piece must run from one to 15 seconds and use a 44-byte RIFF/WAVE header. The browser creates it from the host’s shared programme audio.

The Lambda checks the approved frontend origin, the current room epoch and source, the site's room switch and the active host. The `requestId` is a fresh 43-character base64url identifier. Successful replies echo it with `text` and `model`. The default `gpt-transcribe` model supplies no word offsets, so the browser uses the captured window as its evidence. If configured with the legacy `whisper-1` model, a successful reply can also contain `words` with `text`, `startMs` and `endMs`. The model option expires on 26 February 2027. [OpenAI file transcription guide](https://developers.openai.com/api/docs/guides/speech-to-text)

A room that reaches its UTC-day allowance receives HTTP 429 and a `Retry-After` header in seconds. A repeated request or one invalidated by a changing room receives 409. A disabled service, unavailable credit or provider failure returns 503. The server gives the upstream transcription request up to seven seconds. The browser can use its on-device recogniser for the same audio window after a failure.

## Credit and data handling

The default room allowance is 120 minutes per UTC day, measured from the verified sample count. `ProgrammeTranscriptionRoomMinutes` may lower it to a whole number from 1 to 120. Before an upload reaches OpenAI, one DynamoDB transaction reserves the room duration, the request identifier and its maximum charge under the existing shared free-credit grant. The reserve rounds the duration up to a whole second. GPT-Transcribe costs $0.0045 per minute at published pricing. Exactly 120 minutes in whole-second windows reserves $0.54. A failed, interrupted or uncertain call keeps its reservation. [OpenAI GPT-Transcribe pricing](https://developers.openai.com/api/docs/models/gpt-transcribe)

`OpenaiCreditGrantJson` and `OpenaiFreeCreditsOnly` retain the existing grant lifecycle and provider disable flag. Grant expiry or a verified quota failure stops further calls. The disable flag protects both transcription and OpenAI editorial requests. An explicit transient provider rate limit permits a later retry with a different window after browser backoff. `ProgrammeTranscriptionMode=off` removes the advertised URL and stops uploads to the service. Update the existing parameters without printing or replacing the key.

The service forwards the WAV and model parameters to OpenAI without room identifiers or host credentials. Audio and provider text are handled in memory, with no storage or request logging in Same End's transcription Lambda. The room quota, request hash and reservation time use expiring table records. OpenAI documents the endpoint's own handling of API data in its retention table. [OpenAI API data controls](https://developers.openai.com/api/docs/guides/your-data)
