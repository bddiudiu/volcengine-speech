---
locale: zh-CN
---
# 火山引擎豆包语音

插件支持生成 MP3 音频和单文件录音识别。需要查询进度、重复下载时，请提交任务并保留网关任务 ID。需要直接接收音频时，可使用兼容 OpenAI 的 Speech 接口。

## 渠道设置

1. 在支持任务插件和提供商转发的 New API 网关安装并启用 `bddiudiu_volcengine-speech`，已用 `v1.0.0-rc.53` 验证。新建**任务插件（类型 61）**渠道，绑定**火山引擎豆包语音**。
2. 填写火山引擎语音服务的 API Key，无需前缀。插件使用 `X-Api-Key` 和映射后的资源 ID，不支持旧版 App ID 与 Access Token 组合。Base URL 留空时使用 `https://openspeech.bytedance.com`。 地址末尾无需追加 API 路径。客户端使用自己的 New API 令牌访问网关。
3. 选择用户分组和已开通的模型。使用别名时，将对外名称加入渠道模型列表，并映射到支持的上游模型。按需启用 Speech 转发。
4. 分别配置任务定价和普通 Speech 定价。保持后台轮询开启。将 `TaskPublicAddress` 或其回退项 `ServerAddress` 设为客户端可访问的网关地址，用于生成签名下载链接。

## 避免重复提交

使用 **`POST /v1/audio/speech`** 时，将下面这条规则合并到渠道的请求头覆盖配置。所有承接同一模型的渠道都要配置，包括故障切换渠道。

```json
{"X-Stainless-Retry-Count":"{client_header:X-Stainless-Retry-Count}"}
```

首次请求须携带 `X-Stainless-Retry-Count: 0`。[OpenAI Go SDK](https://github.com/openai/openai-go/blob/v1.12.0/README.md#retries) 会自动设置计数。用 curl 单次调用时传 0，保持自动重试关闭。切勿在渠道里把值固定为 0。缺少计数、计数无效或大于 0 时，插件会在联系厂商前阻止 Speech 请求。官方 rc.53 可能对被拦截的请求返回 HTTP 500。

Speech 直接返回音频，无需先合成再下载临时文件。该入口不生成可恢复的网关任务 ID。响应丢失时，首次合成仍可能已完成并计费。请先核对消费日志，确认后再决定是否发起新请求。

**需要重新下载时，请用任务接口。** 只提交一次，保存网关返回的 `task_id`。源文件有效期内，下载失败只重试原任务的产物 GET。任务提交允许客户端省略计数，携带时只接受 0。请关闭无计数客户端和代理对 POST 的自动重试。上游超时且受理结果不明时，避免网关自动重发或切换渠道。插件无法跨请求保存幂等记录，重新发起 POST、重置计数或代理重放仍可能产生新费用。上游状态未知时，预扣可能保留至后续轮询确认结果或网关判定超时。

## 模型和输入

| 功能 | 上游模型 | 必填 JSON 字段 |
| --- | --- | --- |
| 语音合成 | `seed-tts-2.0` | `model`、`input`、`voice` |
| 录音文件识别 | `volc.seedasr.auc`、`volc.bigasr.auc` | `model`、`audio_url` |

- 合成支持纯文本，插件限制为 20,000 个 Unicode 码点，同时受厂商限制。可省略 `response_format`，或填写 `"mp3"`。请选择与 Seed TTS 2.0 匹配的音色。`speed` 可省略或设为 1。任务接口提交长文本合成任务并轮询音频地址。请在生成后 1 小时内下载。
- 录音识别每次只提交一个厂商可访问的 HTTPS 链接，时长不超过 1 小时。请确保链接在处理完成前有效。支持 MP3、WAV 和 Ogg。若链接没有可识别的扩展名，请将 `format` 设为 `mp3`、`wav` 或 `ogg`。可用 `language` 指定语种，例如 `zh-CN`。新接入建议使用 `volc.seedasr.auc`。 请求格式为 JSON，不接收 multipart 文件上传。
- 请妥善保管签名链接。源文件过期后，网关地址也无法恢复文件。插件不会将渠道密钥发送给文件服务器。

## 网关接口

| 请求 | 返回结果 |
| --- | --- |
| `POST /v1/audio/speech` | 默认返回 MP3 字节。设置 `stream_format: "sse"` 可接收音频分片和结束事件。 |
| `POST /volcengine-speech/v1/audio/speech` | 合成任务 ID 和状态 |
| `POST /volcengine-speech/v1/audio/transcriptions` | 识别任务 ID 和状态 |
| `GET /volcengine-speech/v1/tasks/:task_id` | 将 `:task_id` 替换为公开任务 ID。合成成功后读取 `audio_url`。通过插件专用查询接口读取 `text`。上游返回静音状态 `20000003` 时任务失败，网关退回预扣。识别结果没有单独的下载文件。 |
| `POST /v1/tasks/bddiudiu_volcengine-speech` | 返回通用任务回执，根据映射后的模型选择合成或识别。 |
| `GET /v1/tasks/{task_id}` | 查询任务状态与进度 |
| `GET /v1/tasks/{task_id}/artifacts` | 查询产物列表和签名链接 |
| `GET /v1/tasks/{task_id}/artifacts/audio/content` | 通过网关下载合成的 MP3 文件 |

通用任务初始回执可能为 `queued`。请等待 `SUCCESS` 后再下载。状态未知时继续查询原任务。两个插件专用提交接口均使用上表列出的 JSON 字段。

## 计费

在每个任务模型的定价中配置本插件的覆盖价格，例如 `bddiudiu_volcengine-speech::seed-tts-2.0` 和 `bddiudiu_volcengine-speech::volc.seedasr.auc`。插件专用任务和通用任务共用以下用量字段。

| 用量字段 | 管理员填写的单价 | 数量计算 |
| --- | --- | --- |
| `characters` | 美元／百万计费字符 | 预估时每个 Unicode 码点计 1，包含空格和标点。最终读取 `data.req_text_length`，不叠加扩写后的合成文本长度。 |
| `audio_seconds` | 美元／录音秒 | `audio_info.duration` 报告的毫秒数除以 1,000。 |

网关用 `token` 单位表示百万字符的定价尺度，插件上报整数计费字符数。合成用量缺失或无效时保留原预估，明确返回 0 时按 0 结算。

网关在提交前无法探测远程录音时长。每个识别任务按 3,600 秒预扣，账号余额需要覆盖这笔预扣。完成时按厂商实测时长结算并退回差额。时长缺失、无效或超出上限时，任务失败并由网关退回预扣。厂商仍可能处理超长录音并向渠道收费，请在提交前限制音频时长。

**Speech 接口**使用普通模型定价。为使二进制和 SSE 在 rc.53 上按相同规则扣费，请给对外模型及别名选择阶梯表达式定价。可以使用 `tier("request", fixed(P))`，保存前将 `P` 换成每次请求的美元单价数值。请用测试令牌分别核对两种模式。二进制音频没有任务用量字段。SSE 结束事件可将厂商返回的有效字符数写入 `input_tokens`。需要按字符结算时，请使用任务接口。

## 调用示例

请替换网关地址与令牌。先提交可重新下载的合成任务，保存返回的 `task_id`。

```bash
curl --fail-with-body https://gateway.example.com/v1/tasks/bddiudiu_volcengine-speech \
  -H 'Authorization: Bearer sk-...' \
  -H 'Content-Type: application/json' \
  -d '{"model":"seed-tts-2.0","input":"欢迎收听今天的节目。","voice":"zh_female_vv_uranus_bigtts","response_format":"mp3"}'
```

直接保存 MP3 文件。

```bash
curl --fail-with-body https://gateway.example.com/v1/audio/speech \
  -H 'Authorization: Bearer sk-...' \
  -H 'Content-Type: application/json' \
  -H 'X-Stainless-Retry-Count: 0' \
  -d '{"model":"seed-tts-2.0","input":"欢迎收听今天的节目。","voice":"zh_female_vv_uranus_bigtts","response_format":"mp3"}' \
  --output speech.mp3
```

提交录音识别。请把示例链接替换成厂商可访问的短录音地址。

```bash
curl --fail-with-body https://gateway.example.com/volcengine-speech/v1/audio/transcriptions \
  -H 'Authorization: Bearer sk-...' \
  -H 'Content-Type: application/json' \
  -d '{"model":"volc.seedasr.auc","audio_url":"https://media.example.com/recording.wav"}'
```

厂商文档见[流式合成](https://docs.volcengine.com/docs/doubao-voice/unidirectional-streaming-text-to-speech-http?lang=zh)、[长文本合成](https://docs.volcengine.com/docs/doubao-voice/task-sub-mission?lang=zh)、[结果查询](https://docs.volcengine.com/docs/doubao-voice/result-query?lang=zh)和[录音文件识别](https://docs.volcengine.com/docs/doubao-voice/task-submission-http-1?lang=zh)。
