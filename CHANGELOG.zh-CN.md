---
changelogVersion: 1
plugin: "bddiudiu_volcengine-speech"
version: "1.0.0"
locale: zh-CN
---
# Changelog

## [1.0.0]

### Added

- 支持 `seed-tts-2.0` 合成 MP3，可直接接收 Speech 音频，也可提交任务后下载。
- 支持 `volc.seedasr.auc`、`volc.bigasr.auc` 识别单个 HTTPS 录音文件，并通过网关公开任务 ID 获取结果。
- 合成任务上报计费字符数，识别任务上报实测录音秒数。
- 拦截带有自动重试标记的重复提交，保留原任务查询和下载能力。
