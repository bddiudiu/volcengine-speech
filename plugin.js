// https://docs.volcengine.com/docs/doubao-voice/task-sub-mission?lang=zh
// https://docs.volcengine.com/docs/doubao-voice/unidirectional-streaming-text-to-speech-http?lang=zh
// https://docs.volcengine.com/docs/doubao-voice/task-submission-http-1?lang=zh
export const meta = {
  "apiVersion": 1,
  "key": "bddiudiu_volcengine-speech",
  "version": "1.0.0",
  "name": {
    "en": "Volcengine Speech",
    "zh": "火山引擎豆包语音"
  },
  "author": {
    "name": "bddiudiu",
    "url": "https://github.com/bddiudiu"
  },
  "description": {
    "en": "Volcengine speech synthesis and recorded audio transcription",
    "zh": "火山引擎豆包语音合成与录音文件识别"
  },
  "icon": "Doubao.Color",
  "baseUrl": "https://openspeech.bytedance.com",
  "auth": "api_key",
  "fetchMode": "per_task",
  "models": [
    "seed-tts-2.0",
    "volc.seedasr.auc",
    "volc.bigasr.auc"
  ],
  "routes": [
    {
      "method": "POST",
      "path": "/volcengine-speech/v1/audio/speech",
      "type": "submit",
      "action": "text_to_speech",
      "decode": "synthesize",
      "render": "receipt",
      "models": [
        "seed-tts-2.0"
      ]
    },
    {
      "method": "POST",
      "path": "/volcengine-speech/v1/audio/transcriptions",
      "type": "submit",
      "action": "speech_to_text",
      "decode": "transcribe",
      "render": "receipt",
      "models": [
        "volc.seedasr.auc",
        "volc.bigasr.auc"
      ]
    },
    {
      "method": "GET",
      "path": "/volcengine-speech/v1/tasks/:task_id",
      "type": "query",
      "render": "status"
    }
  ],
  "relay": [
    {
      "incoming_path": "/v1/audio/speech",
      "upstream_path": "/api/v3/tts/unidirectional",
      "models": [
        "seed-tts-2.0"
      ],
      "converter": "plugin",
      "auth": {
        "type": "header",
        "name": "X-Api-Key",
        "value": "{api_key}"
      }
    }
  ],
  "usageSchema": {
    "characters": {
      "type": "number",
      "unit": "token",
      "description": {
        "en": "Speech synthesis unit price",
        "zh": "语音合成单价"
      }
    }
  },
  "usageExamples": [
    {
      "label": "10,000 characters",
      "facts": {
        "characters": 10000
      }
    }
  ],
  "usageProfiles": [
    {
      "models": [
        "volc.seedasr.auc",
        "volc.bigasr.auc"
      ],
      "schema": {
        "audio_seconds": {
          "type": "number",
          "unit": "second",
          "description": {
            "en": "Recorded speech recognition unit price",
            "zh": "录音文件识别单价"
          }
        }
      },
      "examples": [
        {
          "label": "60 seconds",
          "facts": {
            "audio_seconds": 60
          }
        }
      ]
    }
  ]
};

// New API exposes client headers to task hooks. For provider requests the
// channel must replace the sentinel with the client header before signRequest.
// Never block a poll or an artifact download, only a repeated submission.
function rejectAutomaticResubmit(headers) {
  for (const name of Object.keys(headers || {})) {
    if (name.toLowerCase() !== "x-stainless-retry-count") continue;
    const count = String(headers[name]).trim();
    if (count === "unverified") {
      throw new Error("Speech requires X-Stainless-Retry-Count. Forward the client header in the channel settings.");
    }
    if (count !== "0") {
      throw new Error("Automatic speech resubmission blocked. Check the original job before submitting another request.");
    }
  }
}

const TTS = meta.relay[0].models;
const ASR = meta.usageProfiles[0].models;
const MAX_SECONDS = 3600;
const MAX_CHARACTERS = 20000;

function object(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validateKeys(body, allowed) {
  if (!object(body)) throw new Error("A JSON object is required");
  for (const field of Object.keys(body)) {
    if (!allowed.includes(field)) throw new Error("Unsupported request field: " + field);
  }
}

function mediaURL(value) {
  if (typeof value !== "string" || value.length > 8192 ||
      !/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?\/[^\s#\\]*$/i.test(value)) {
    throw new Error("A valid HTTPS media URL without credentials or fragment is required");
  }
  return value;
}

function validJobID(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(value);
}

function validCharacters(n) {
  return Number.isInteger(n) && n >= 0 && n <= MAX_CHARACTERS;
}

function recognition(body) {
  validateKeys(body, ["model", "audio_url", "language", "format"]);
  const url = mediaURL(body.audio_url);
  const lang = body.language;
  if (lang !== undefined && (typeof lang !== "string" || !/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(lang))) {
    throw new Error("Invalid recognition language");
  }
  const result = { audio_url: url };
  if (lang !== undefined) result.language = lang;
  const ext = /\.(mp3|wav|ogg)(?:\?|$)/i.exec(url.split("?")[0]);
  const format = body.format === undefined && ext ? ext[1].toLowerCase() : body.format;
  if (!["mp3", "wav", "ogg"].includes(format)) throw new Error("Specify an MP3, WAV or Ogg recording format");
  result.format = format;
  return result;
}

function synthesis(body, relay) {
  validateKeys(body, ["model", "input", "voice", "response_format", "speed", "stream_format", "stream", "background"]);
  const input = body.input;
  if (typeof input !== "string" || !input.trim()) throw new Error("input must be a non-empty string");
  if (typeof body.voice !== "string" || !body.voice.trim() || body.voice.length > 256) {
    throw new Error("A provider voice ID is required");
  }
  if (body.background !== undefined && body.background !== false) throw new Error("Use a task endpoint for background synthesis");
  if (body.response_format !== undefined && body.response_format !== "mp3") throw new Error("Only MP3 output is supported");
  if (body.stream !== undefined && body.stream !== false) throw new Error("Use stream_format on the Speech endpoint");
  if (body.stream_format !== undefined && body.stream_format !== "audio" && !(relay && body.stream_format === "sse")) {
    throw new Error("Unsupported stream_format for this endpoint");
  }
  const speed = body.speed === undefined ? 1 : body.speed;
  if (speed !== 1) throw new Error("Only the neutral speed 1 is supported");
  let characters = 0;
  for (const ch of input) {
    const cp = ch.codePointAt(0);
    if (++characters > 20000 || (cp >= 0xd800 && cp <= 0xdfff) || (cp < 32 && ch !== "\t" && ch !== "\n" && ch !== "\r")) {
      throw new Error("input must contain at most 20000 valid Unicode code points");
    }
  }
  return { input, voice: body.voice.trim(), characters };
}

// Native decoders retain the client model. Only the driver sees the final
// channel mapping, so aliases are checked against the route by the host.
function decode(ctx, action) {
  if (!ctx.body || ctx.body.kind !== "json" || !object(ctx.body.value)) throw new Error("A JSON object is required");
  rejectAutomaticResubmit(ctx.requestHeaders);
  const body = ctx.body.value;
  if (typeof body.model !== "string" || !body.model.trim()) throw new Error("model is required");
  if (action === "speech_to_text") recognition(body);
  else synthesis(body, false);
  return { kind: "submit", model: body.model, action, requestBody: body };
}

export const native = {
  synthesize(ctx) { return decode(ctx, "text_to_speech"); },
  transcribe(ctx) { return decode(ctx, "speech_to_text"); },
  receipt(_ctx, task) {
    return { task_id: task.task_id, status: task.status };
  },
  status(ctx, task) {
    const result = { task_id: task.task_id, status: task.status };
    if (task.status === "FAILURE") {
      result.error = task.action === "speech_to_text" ? "Transcription failed" : "Speech task failed";
    }
    if (task.status !== "SUCCESS") return result;
    const artifacts = ctx.artifacts || {};
    if (artifacts.audio) result.audio_url = artifacts.audio.url;
    if (task.data && task.data.result && typeof task.data.result.text === "string") result.text = task.data.result.text;
    return result;
  },
};

// The generic task route has no native decoder. Choose the operation by the
// mapped model and never let a body field change the operation or the price.
function taskInput(ctx) {
  const model = ctx.upstreamModel || ctx.model;
  const asr = ASR.includes(model);
  if (!asr && !TTS.includes(model)) throw new Error("Unsupported speech model");
  const action = asr ? "speech_to_text" : "text_to_speech";
  if ((ctx.action === "text_to_speech" || ctx.action === "speech_to_text") && ctx.action !== action) {
    throw new Error("The model does not match the requested speech operation");
  }
  rejectAutomaticResubmit(ctx.requestHeaders);
  return { model, action, body: asr ? recognition(ctx.requestBody) : synthesis(ctx.requestBody, false) };
}

export function extractUsage(ctx) {
  if (ctx.usagePurpose === "billing_ratios") return null;
  const task = taskInput(ctx);
  // API v1 cannot probe a URL before submission. Reserve the full supported
  // hour, then require measured duration before accepting a successful result.
  if (task.action === "speech_to_text") return { audio_seconds: MAX_SECONDS };
  return { characters: task.body.characters };
}

function synthesisPayload(input) {
  return { text: input.input, speaker: input.voice, audio_params: { format: "mp3", sample_rate: 24000 } };
}

// Reuse the same vendor request ID for attempts belonging to one gateway job.
// A new client POST gets a distinct public task ID and is a distinct job.
function requestID(publicID) {
  if (!validJobID(publicID)) throw new Error("Missing gateway task ID");
  const hash = utils.sha256(meta.key + "/" + publicID);
  return hash.slice(0, 8) + "-" + hash.slice(8, 12) + "-5" + hash.slice(13, 16) +
    "-8" + hash.slice(17, 20) + "-" + hash.slice(20, 32);
}

function headers(ctx, model) {
  if (typeof ctx.apiKey !== "string" || !ctx.apiKey.trim()) throw new Error("Missing Volcengine API key");
  return { "Content-Type": "application/json", "X-Api-Key": ctx.apiKey.trim(), "X-Api-Resource-Id": model };
}

export function buildSubmitRequest(ctx) {
  const { model, action, body } = taskInput(ctx);
  const base = ctx.baseUrl.replace(/\/+$/, "");
  const id = requestID(ctx.publicTaskId);
  const requestHeaders = headers(ctx, model);
  requestHeaders["X-Api-Request-Id"] = id;
  if (action === "speech_to_text") {
    const audio = { url: body.audio_url, format: body.format };
    if (body.language) audio.language = body.language;
    requestHeaders["X-Api-Sequence"] = "-1";
    return {
      method: "POST", url: base + "/api/v3/auc/bigmodel/submit", headers: requestHeaders, action,
      body: { audio, request: { model_name: "bigmodel", enable_itn: true, enable_punc: true } },
    };
  }
  return {
    method: "POST", url: base + "/api/v3/tts/submit", headers: requestHeaders, action,
    body: { unique_id: id, req_params: synthesisPayload(body) },
  };
}

function recognitionStatus(response) {
  const headers = response && response.headers;
  for (const key of Object.keys(headers || {})) {
    if (key.toLowerCase() === "x-api-status-code") {
      const value = headers[key];
      return String(Array.isArray(value) ? value[0] : value);
    }
  }
  return "";
}

export function parseSubmitResponse(ctx, response) {
  if (ctx.action === "speech_to_text" || ASR.includes(ctx.upstreamModel || ctx.model)) {
    if (recognitionStatus(response) !== "20000000") throw new Error("Volcengine rejected the recognition request");
    // The query uses the same X-Api-Request-Id supplied on submit.
    return { taskId: requestID(ctx.publicTaskId), taskData: {} };
  }
  const body = response.body;
  if (!body || body.code !== 20000000 || !body.data || !validJobID(body.data.task_id)) {
    throw new Error("Volcengine returned no valid synthesis task ID");
  }
  return { taskId: body.data.task_id, taskData: {} };
}

export function buildQueryRequest(ctx) {
  const model = ctx.upstreamModel || ctx.model;
  if (!validJobID(ctx.taskId)) throw new Error("A valid task ID is required");
  const base = ctx.baseUrl.replace(/\/+$/, "");
  const requestHeaders = headers(ctx, model);
  if (ctx.action === "speech_to_text" && ASR.includes(model)) {
    requestHeaders["X-Api-Request-Id"] = ctx.taskId;
    return { method: "POST", url: base + "/api/v3/auc/bigmodel/query", headers: requestHeaders, body: {} };
  }
  if (ctx.action !== "text_to_speech" || !TTS.includes(model)) throw new Error("Unsupported synthesis model");
  return { method: "POST", url: base + "/api/v3/tts/query", headers: requestHeaders, body: { task_id: ctx.taskId } };
}

function duration(body) {
  const ms = object(body) && object(body.audio_info) ? body.audio_info.duration : undefined;
  return Number.isInteger(ms) && ms >= 0 && ms <= MAX_SECONDS * 1000 ? ms / 1000 : null;
}

export function parseTaskResult(ctx, body, response) {
  if (ctx.action === "speech_to_text") {
    const code = recognitionStatus(response);
    if (code === "20000001") return { status: "IN_PROGRESS" };
    if (code === "20000002") return { status: "QUEUED" };
    if (["45000001", "45000002", "45000006", "45000130", "45000131", "45000132", "45000151"].includes(code)) {
      return { status: "FAILURE", reason: "Volcengine rejected the recording" };
    }
    if (code === "55001010" || code === "55001011") {
      return { status: "FAILURE", reason: "Volcengine transcription timed out" };
    }
    // Do not settle a recording that produced no recognized speech.
    if (code === "20000003") return { status: "FAILURE", reason: "No speech detected in the recording" };
    if (code !== "20000000") return { status: "UNKNOWN" };
    if (!body || !object(body.result) || typeof body.result.text !== "string") {
      return { status: "UNKNOWN" };
    }
    if (duration(body) === null) return { status: "FAILURE", reason: "Missing or invalid billed recognition duration" };
    return { status: "SUCCESS", progress: "100%" };
  }
  if (!body || body.code !== 20000000 || !object(body.data)) return { status: "UNKNOWN" };
  const data = body.data;
  if (ctx.taskId && data.task_id !== undefined && ctx.taskId !== data.task_id) return { status: "UNKNOWN" };
  if (data.task_status === 1) return { status: "IN_PROGRESS" };
  if (data.task_status === 3) return { status: "FAILURE", reason: "Volcengine synthesis failed" };
  if (data.task_status !== 2) return { status: "UNKNOWN" };
  return { status: "SUCCESS", progress: "100%", url: mediaURL(data.audio_url) };
}

export function extractUsageOnComplete(ctx, result, body) {
  if (result && result.status && result.status !== "SUCCESS") return null;
  if (ctx.action === "speech_to_text") {
    const seconds = duration(body);
    return seconds === null ? null : { audio_seconds: seconds };
  }
  // req_text_length counts the submitted text. Do not bill expanded output.
  const n = object(body) && object(body.data) ? body.data.req_text_length : undefined;
  return validCharacters(n) ? { characters: n } : null;
}

export function listArtifacts(task) {
  if (task.status !== "SUCCESS" || task.action !== "text_to_speech") return [];
  if (!task.data || !task.data.data || !task.data.data.audio_url) return [];
  return [{ key: "audio", type: "audio", mimeType: "audio/mpeg" }];
}

export function buildContentRequest(ctx) {
  const data = ctx.data && ctx.data.data;
  if (ctx.artifactKey !== "audio" || !data || !data.audio_url) throw new Error("artifact_not_found");
  return { method: "GET", url: mediaURL(data.audio_url), credentialless: true };
}

export function signRequest(_ctx, request) {
  // Queries use POST too. They never create a second job.
  if (!request.url.endsWith("/query") && request.method === "POST") {
    rejectAutomaticResubmit(request.headers);
  }
  if (request.url.endsWith("/tts/unidirectional")) return { headers: { "X-Api-Request-Id": utils.uuid() } };
  return {};
}

// The Speech endpoint reads inline audio directly. It never starts a task
// and then follows a signed media URL on the client's behalf.
export function convertRequest(_ctx, request) {
  if (!request || !TTS.includes(request.model)) throw new Error("Unsupported speech synthesis model");
  const input = synthesis(request.body, true);
  const sse = request.body.stream_format === "sse" || request.stream === true;
  return {
    method: "POST",
    path: meta.relay[0].upstream_path,
    stream: true,
    headers: { "X-Api-Resource-Id": request.model, "X-Control-Require-Usage-Tokens-Return": "*", "X-Stainless-Retry-Count": "unverified" },
    body: { req_params: synthesisPayload(input) },
    state: { sse, received: false },
  };
}

export function convertResponse(_ctx, response) {
  // A rejected streaming request can arrive as an ordinary HTTP error.
  // Do not relay signed URLs, provider diagnostics or a retryable 5xx.
  const status = response && response.status;
  if (status === 401 || status === 403) return { error: { status, message: "Speech provider authentication failed" } };
  if (status === 400 || status === 422) return { error: { status, message: "Speech provider rejected the request" } };
  return { error: { status: 424, message: "Speech provider did not deliver audio. Check the original request before retrying." } };
}

function streamFailure() {
  return { error: { status: 424, message: "Speech provider returned an incomplete or invalid audio stream" } };
}

export function convertStreamEvent(ctx, input) {
  const state = ctx.state || {};
  if (state.finished) return {};
  const raw = typeof input.data === "string" ? input.data.trim() : "";
  const eof = input.done === true || raw === "[DONE]";
  if (!eof && !raw) return {};
  let audio = "";
  let final = eof;
  let usage = state.characters;
  if (!eof) {
    let event;
    try {
      event = JSON.parse(raw);
    } catch (_) {
      return streamFailure();
    }
    if (!object(event) || (event.code !== 0 && event.code !== 20000000)) return streamFailure();
    if (event.data !== undefined && event.data !== null) audio = event.data;
    final = event.code === 20000000;
    if (event.usage && validCharacters(event.usage.text_words)) usage = event.usage.text_words;
  }
  if (typeof audio !== "string") return streamFailure();
  if (audio) {
    try {
      // Validate before emitting any chunk. Preserve its original bytes.
      if (!Uint8Array.fromBase64(audio, { lastChunkHandling: "strict" }).length) return streamFailure();
    } catch (_) {
      return streamFailure();
    }
  }
  const received = state.received === true || !!audio;
  if (final && !received) return streamFailure();
  const next = { sse: state.sse === true, received, finished: final };
  if (validCharacters(usage)) next.characters = usage;
  if (!state.sse) {
    if (!audio) return { state: next };
    return { chunks: [{ bodyBase64: audio }], contentType: "audio/mpeg", state: next };
  }
  const events = [];
  if (audio) events.push({ data: { type: "speech.audio.delta", audio } });
  if (final) {
    const done = { type: "speech.audio.done" };
    if (validCharacters(usage)) done.usage = { input_tokens: usage, output_tokens: 0, total_tokens: usage };
    events.push({ data: done });
  }
  return { events, state: next };
}
