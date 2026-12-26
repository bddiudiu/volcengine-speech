---
locale: en
translations:
  zh-CN: README.zh-CN.md
---
# Volcengine Speech

Generate MP3 audio or transcribe one recording at a time. Use a task to keep a public job ID for later queries and downloads. Choose the OpenAI-compatible Speech route for an immediate audio response.

## Channel setup

1. Install and enable `bddiudiu_volcengine-speech` on a New API gateway with task and provider plugin support, tested with `v1.0.0-rc.53`. Create a **Task Plugin** channel (type 61) and bind **Volcengine Speech**.
2. Enter a Volcengine speech API key without a prefix. The plugin uses `X-Api-Key` and the mapped resource ID. The legacy app ID and access token pair is unsupported. Leave Base URL empty for `https://openspeech.bytedance.com`. Use the origin without an API path. Clients use their New API token at the gateway.
3. Enable the appropriate groups and models. For aliases, add each public name to the channel and map it to a supported upstream model. Enable the Speech relay if needed.
4. Configure task pricing and ordinary Speech pricing separately. Keep background polling on. Set `TaskPublicAddress` or its fallback `ServerAddress` to a client-accessible gateway origin for signed downloads.

## Speech clients and retries

**Ordinary clients can call `POST /v1/audio/speech` without a special header.** The gateway reads audio from the synthesis response itself. There is no separate download that could fail after settlement. A completed synthesis can still be billed if the response is lost between the gateway and the client.

**Optional retry protection.** If the client does not send a retry counter, disable automatic retries of synthesis POSTs. For SDKs that increment `X-Stainless-Retry-Count`, keep or add the following override on every Speech channel serving the model, including failover channels. The [OpenAI Go SDK](https://github.com/openai/openai-go/blob/v1.12.0/README.md#retries) sends a zero counter on the first attempt and increments it on retries.

```json
{"X-Stainless-Retry-Count":"{client_header:X-Stainless-Retry-Count}"}
```

Without forwarding, the Speech converter cannot see the client's counter. With forwarding, a missing counter or zero is accepted. The plugin blocks any forwarded value other than `0` before contacting the provider. New API rc.53 can return HTTP 500 on a blocked attempt. Never hard-code zero on the channel or attach it to all attempts.

**For recoverable downloads**, submit a task once and save its public `task_id`. On a failed download, retry only the artifact GET for that job while the file is valid. Task hooks can read the client's retry counter directly. They need no forwarding rule. If a POST might already have succeeded, check the gateway log before resubmitting. An unknown task status can hold the reservation until the next conclusive poll or the gateway timeout.

Speech has no persistent gateway task ID. A blocked retry cannot recover audio lost on the first attempt. Repeating a POST without a marker, resetting the counter or replaying a request in a proxy can create another charge. An `Idempotency-Key` alone does not provide deduplication on this host. A new request with identical content can be intentional. The plugin never suppresses it based on the text alone.

## Models and input

| Operation | Upstream models | Required JSON fields |
| --- | --- | --- |
| Synthesis | `seed-tts-2.0` | `model`, `input`, `voice` |
| Recorded speech recognition | `volc.seedasr.auc`, `volc.bigasr.auc` | `model`, `audio_url` |

- Synthesis accepts plain text of up to 20,000 Unicode code points, subject to provider limits. Use `response_format: "mp3"` or omit the field. Choose a voice for Seed TTS 2.0. Omit `speed` or set it to 1. The task route submits a long-text job and polls for the audio URL. Download within one hour of generation.
- Recognition accepts one provider-accessible HTTPS URL for a recording of at most one hour. Keep the URL valid until processing completes. Use MP3, WAV or Ogg. If the URL has no recognized extension, provide `format` as `mp3`, `wav` or `ogg`. The optional `language` accepts a locale such as `zh-CN`. Use `volc.seedasr.auc` for new integrations. Send a JSON request. Multipart uploads are unsupported.
- Keep signed links private. A gateway link cannot restore an expired source file. The plugin sends no channel credential to the file host.

## Gateway endpoints

| Request | Response |
| --- | --- |
| `POST /v1/audio/speech` | MP3 bytes by default. Use `stream_format: "sse"` for audio delta and completion events. |
| `POST /volcengine-speech/v1/audio/speech` | Synthesis task ID and status |
| `POST /volcengine-speech/v1/audio/transcriptions` | Recognition task ID and status |
| `GET /volcengine-speech/v1/tasks/:task_id` | Replace `:task_id` with the public ID. Read `audio_url` for successful speech. Read `text` from the plugin status route. A no-speech status (`20000003`) fails the task and releases the reservation. There is no transcript file. |
| `POST /v1/tasks/bddiudiu_volcengine-speech` | Generic task receipt. The mapped model selects the operation. |
| `GET /v1/tasks/{task_id}` | Task status and progress |
| `GET /v1/tasks/{task_id}/artifacts` | Available artifacts and signed links |
| `GET /v1/tasks/{task_id}/artifacts/audio/content` | Download the completed MP3 through the gateway |

Wait for `SUCCESS` before downloading. A generic task receipt may initially say `queued`. Query the existing job if the status is unknown. The two plugin-specific POST routes accept the JSON fields listed above.

## Billing

Set the plugin override for each task model, for example `bddiudiu_volcengine-speech::seed-tts-2.0` and `bddiudiu_volcengine-speech::volc.seedasr.auc`. Plugin-specific and generic task routes share the same usage fields.

| Usage field | Price to enter | Quantity |
| --- | --- | --- |
| `characters` | USD per 1,000,000 billable characters | Count each Unicode code point once, including spaces and punctuation. Final usage comes from `data.req_text_length`. Expanded synthesis text is excluded. |
| `audio_seconds` | USD per second of recorded audio | `audio_info.duration` in milliseconds divided by 1,000. |

New API displays the million-character scale using the `token` unit. The plugin reports whole counts. Missing or invalid synthesis usage leaves the original estimate in place. A measured zero is valid.

The gateway cannot inspect a remote recording before submission. Each recognition job reserves 3,600 seconds, so the account needs enough quota for that reservation. Completion uses the measured duration and releases the difference. A missing, invalid or over-limit duration fails the job and triggers a gateway refund. Limit input duration before submission, since the provider may still process and charge for an over-limit file.

**Speech** uses ordinary model billing, separate from the task override. For consistent binary and SSE charges on rc.53, choose tiered expression pricing on the public model (and any aliases). Use a fixed request price such as `tier("request", fixed(P))` after replacing `P` with your numeric USD price per request. Verify both modes against a test token. Binary audio has no task usage fields. An SSE completion can report the provider's valid character count in `input_tokens`. Use a task for character-based billing.

## Examples

Replace the gateway origin and token. Submit a recoverable synthesis task and save the returned `task_id`.

```bash
curl --fail-with-body https://gateway.example.com/v1/tasks/bddiudiu_volcengine-speech \
  -H 'Authorization: Bearer sk-...' \
  -H 'Content-Type: application/json' \
  -d '{"model":"seed-tts-2.0","input":"Welcome to the show.","voice":"zh_female_vv_uranus_bigtts","response_format":"mp3"}'
```

Save the Speech response as an MP3 file.

```bash
curl --fail-with-body https://gateway.example.com/v1/audio/speech \
  -H 'Authorization: Bearer sk-...' \
  -H 'Content-Type: application/json' \
  -d '{"model":"seed-tts-2.0","input":"Welcome to the show.","voice":"zh_female_vv_uranus_bigtts","response_format":"mp3"}' \
  --output speech.mp3
```

Transcribe a short recording. Replace the sample URL with one the provider can access.

```bash
curl --fail-with-body https://gateway.example.com/volcengine-speech/v1/audio/transcriptions \
  -H 'Authorization: Bearer sk-...' \
  -H 'Content-Type: application/json' \
  -d '{"model":"volc.seedasr.auc","audio_url":"https://media.example.com/recording.wav"}'
```

See the provider documentation for [streaming speech](https://docs.volcengine.com/docs/doubao-voice/unidirectional-streaming-text-to-speech-http?lang=zh), [long-text submission](https://docs.volcengine.com/docs/doubao-voice/task-sub-mission?lang=zh), [result query](https://docs.volcengine.com/docs/doubao-voice/result-query?lang=zh) and [transcription](https://docs.volcengine.com/docs/doubao-voice/task-submission-http-1?lang=zh).
