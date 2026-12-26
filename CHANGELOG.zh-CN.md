---
changelogVersion: 1
plugin: "bddiudiu_volcengine-speech"
version: "1.0.1"
locale: zh-CN
---
# Changelog

## [1.0.1]

### Changed

- 允许客户端直接使用 `/v1/audio/speech`，无需提供重试计数或配置渠道请求头转发。
- 保留对已转发的非零或无效重试计数的拦截，未携带计数的请求仍能正常提交。

### Migration

- 如果客户端会在重试时递增 `X-Stainless-Retry-Count`，请保留已有的动态转发规则。若无法获取计数，请关闭客户端对合成 POST 的自动重试。
