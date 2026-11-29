# infra/cloudflare

「柔道 総当たり戦」アプリ（簡易版）が使う Cloudflare リソースを Terraform で管理する。

## 管理対象

- D1 データベース `judo-roundrobin-feedback`（フィードバックの保存先）

  `database_id` は output `d1_feedback_database_id` で取得し、`wrangler.toml` のトップレベルの D1 バインディング（`binding = "DB"`）の `database_id` に設定する。テーブル定義（マイグレーション）は Terraform ではなく wrangler で管理する。`lifecycle.prevent_destroy` を付けているので、`terraform destroy` や作り直しになる変更は失敗する。
- Turnstile ウィジェット `judo-roundrobin-feedback`（フィードバックフォーム）

  許可ドメインは `judo-roundrobin.muso-lab.dev` だけ。サイトキーは output `turnstile_feedback_sitekey` で取得し、`wrangler.toml` の `[vars] TURNSTILE_SITE_KEY` に設定する。シークレットは output `turnstile_feedback_secret`（sensitive）で取得し、`npm run secret:turnstile` で Worker の secret に入れる。

## 管理対象外

以下は Terraform の管理対象に**含めない**。

- **Workers script 本体（`judo-roundrobin`）**: Cloudflare の Git 連携（Workers Builds）が `main` への push のたびにデプロイする。Terraform が同じリソースを管理すると、デプロイ時の差分と apply 時の差分が競合する。
- **Workers Builds の接続**（GitHub リポジトリ、production branch、ビルド設定、ビルド用 API トークン）: ダッシュボードで設定する。手順はリポジトリ直下の `AGENTS.md`「初回のセットアップ」。
- **Workers custom domain `judo-roundrobin.muso-lab.dev`** と、それに伴って作られる DNS レコード・証明書: `wrangler.toml` の `routes`（`custom_domain = true`）で wrangler がデプロイ時に作る。
- **Worker の secret**（`TURNSTILE_SECRET_KEY`、`SLACK_BOT_TOKEN`）: 初回だけ `npm run secret:turnstile` / `npm run secret:slack` で手動で入れる。Slack の Bot トークンは Terraform に渡さない。
- **Slack App**（Bot と通知先チャンネルへの招待）: Slack 側で作る。手順はリポジトリ直下の `AGENTS.md`「初回のセットアップ」。
- **ゾーン `muso-lab.dev`**: 同じアカウントに既にある前提で、このリポジトリでは触らない。

## state

**ローカル state**（backend 未設定）で運用する。state ファイルは作業者のマシンにのみ存在し、git 管理しない（`.gitignore` 済み）。消失した場合は `terraform import` で既存の D1 データベースと Turnstile ウィジェットを取り込み直す。取り込まずに apply すると同名のリソースを作ろうとするので、apply の前に必ず plan で確かめる。

## 認証

`provider "cloudflare"` は `var.cloudflare_api_token`（デフォルト `null`）を参照する。`null` のままなら provider が環境変数 `CLOUDFLARE_API_TOKEN` を読む。トークンには D1 の編集と Turnstile の編集の権限が要る。トークンは環境変数 `TF_VAR_cloudflare_api_token` で、コマンドの前に付けてその1回だけ渡す。例: macOS のキーチェーンにサービス名 `cloudflare-api-token-muso-lab` で入れているなら次のとおり。

```sh
TF_VAR_cloudflare_api_token=$(security find-generic-password -s cloudflare-api-token-muso-lab -w) terraform -chdir=infra/cloudflare plan
```

`account_id` は `terraform.tfvars`（git 管理しない）に書く。ひな形は `terraform.tfvars.example`。

## 検証コマンド

リポジトリ直下の `AGENTS.md`「検証コマンド」を唯一の情報源とする。

apply の前には必ず plan で変更内容を確認すること。
