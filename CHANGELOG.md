---
changelogVersion: 1
plugin: "bddiudiu_volcengine-speech"
version: "1.0.0"
locale: en
translations:
  zh-CN: CHANGELOG.zh-CN.md
---
# Changelog

## [1.0.0]

### Added

- Synthesize MP3 audio with `seed-tts-2.0` through the Speech endpoint or a downloadable task.
- Transcribe one HTTPS recording with `volc.seedasr.auc`, `volc.bigasr.auc` and retrieve the result using the public task ID.
- Report billable characters for synthesis tasks and measured seconds for transcription tasks.
- Reject marked automatic resubmissions while permitting queries and file downloads for an existing task.
