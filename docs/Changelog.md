# Changelog

CanvasSheet のリリースごとの主な変更を記録します。

## 0.0.41 - 2026-07-27

### Changed

- リリース用バージョン情報を `package.json`、`package-lock.json`、`app/version.json` 間で統一しました。
- npm パッケージの配布物、ビルド、単体テスト、および CI 設定を最終確認しました。

### Verification

- 単体テスト成功。
- JavaScript/CSS の本番ビルド成功。
- E2E はローカルコンテナの Chromium 共有ライブラリ不足により未実施。GitHub Actions ではシステム Chrome を使用する構成です。
- 依存関係監査は npm registry の監査 API が HTTP 403 を返したため、CI または公開ネットワーク環境での再実行が必要です。
