# AGENTS.md

少年柔道部の部内試合用「柔道試合アプリ」（個人総当たり戦と団体戦。簡易版）。Cloudflare Workers 1つで静的アセットとフィードバック API を配信する。

## 構成

- `public/`: 静的アセット（`league.html`、`team.html`、`players.html`、`feedback.html`、`app.css`、`robots.txt`、`_headers`、`_redirects`、`.assetsignore`、`404.html`、`ogp.jpg`、アイコンと `manifest.webmanifest`）。`public/league.js`、`public/team.js`、`public/players.js`、`public/feedback.js` はビルド成果物で git 管理しない（TOP があったころの `public/top.js` も、手元に残っていても入らないよう ignore している）。`/league` が個人総当たり戦、`/team` が団体戦、`/players` が選手登録、`/feedback` がフィードバック。Workers Assets の既定の html_handling（`auto-trailing-slash`）で `league.html`、`team.html`、`players.html`、`feedback.html` を返す（`/league.html` や `/team/` などは拡張子と末尾の `/` を除いた URL へリダイレクト）。TOP はなく、`/` と `/index.html` は `_redirects` で `/league` へ 302 で移す
- `src/client/`: フロント（素の TypeScript）。`domain.ts`（対戦順・順位・結果の反転・次の未入力試合・結果コピー文面・入力値の正規化・上限）と `storage.ts`（localStorage のスキーマ検証と、別タブの変更とのマージ。団体戦と共有する）、`team-domain.ts`（団体戦のポジション・勝ち数・勝敗・代表戦・結果コピー文面・入力値の正規化）と `team-storage.ts`（団体戦のスキーマ検証）、`players-domain.ts`（選手登録の名前の正規化・重複と上限の判定・並べ替え・候補の絞り込み）と `players-storage.ts`（選手登録のスキーマ検証と、別タブの変更とのマージ）は DOM に依存しない。`route.ts`（各画面のパスと旧 URL からの移し先）も DOM に依存しない。画面は個人総当たり戦が `league.ts`（`/league`）、団体戦が `team.ts`（`/team`）、選手登録が `players.ts`（`/players`）、フィードバックが `feedback.ts`（`/feedback`）。共通の DOM まわりは `ui.ts`（記号・トースト・確認ダイアログ・フォーカスの保存と復元・個人総当たり戦と団体戦と選手登録の切り替えタブ）、`persist.ts`（localStorage への保存と別タブの変更の反映）、`players-persist.ts`（選手登録の保存と別タブの変更の反映）、`player-suggest.ts`（試合表の選手名の欄に出す登録選手の候補リスト）、`bout-input.ts`（結果の入力画面 `#pmodal`）、`feedback-ui.ts`（フィードバックの画面と送信。`feedback.ts` だけが使う）
- `src/shared/`: フロントと Worker の両方で使うもの。`feedback.ts`（フィードバック入力の検証）と `turnstile.ts`（Turnstile の action）
- `src/worker/`: `POST /api/feedback` だけを持つ Worker。`/api/*` 以外は Worker を通らず静的アセットだけで返る（`run_worker_first = ["/api/*"]`、`not_found_handling = "404-page"`）
- `migrations/`: D1 マイグレーション（`wrangler d1 migrations`）
- `infra/cloudflare/`: Terraform（D1 データベースと Turnstile ウィジェット）。管理対象と管理対象外は `infra/cloudflare/README.md`
- `.github/workflows/ci.yml`: PR と `main` への push で typecheck・test・build と Terraform の fmt・validate を確かめる
- `scripts/`: `build.mjs`（フロントのビルド。`league.ts` を `public/league.js` に、`team.ts` を `public/team.js` に、`players.ts` を `public/players.js` に、`feedback.ts` を `public/feedback.js` にまとめる。`--production` で本番に必要な値がそろっているかを確かめる）、`put-secret.mjs`（Worker の secret を空や形式違いのまま入れないための設定スクリプト）
- `wrangler.toml`: トップレベルが本番、`[env.dev]` がローカル開発・テスト用（Turnstile テストキー、国制限と Turnstile の action 確認の無効化フラグ、本番と別名の D1 `judo-roundrobin-feedback-dev`）

## 検証コマンド

すべてリポジトリのルートで打つ。

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run db:migrate:local
npm run dev
terraform -chdir=infra/cloudflare fmt -check
terraform -chdir=infra/cloudflare init -backend=false && terraform -chdir=infra/cloudflare validate
```

- `npm test` は vitest。API のテストは `@cloudflare/vitest-plugin`（旧 `@cloudflare/vitest-pool-workers`）で workerd 上のローカル D1 と Rate Limiting バインディングを使う。`wrangler.toml` の `env.dev` を読む
- `npm run build` は `public/league.js`、`public/team.js`、`public/players.js`、`public/feedback.js` を作る。本番の `TURNSTILE_SITE_KEY` が空だと警告を出し、フィードバック送信を無効にしたビルドになる。本番用の確認つきビルド（`--production`）は「デプロイ」の節
- `npm run dev` は `CLOUDFLARE_ENV=dev wrangler dev`。`http://localhost:8787` で起動し、Turnstile は Cloudflare 公式のテスト用キー（どのトークンでも成功）を使う。国制限の無効化フラグは、ホスト名が `localhost` / `127.0.0.1` / `[::1]` のときだけ効く。dev の D1 は本番と別名なので、`--remote` を付けても本番の D1 にはつながらない

## デプロイ

本番へのデプロイは Cloudflare の Git 連携（Workers Builds）が行う。`main` に push される（PR をマージする）たびに、Workers Builds が `npx wrangler deploy` を実行する。手元から `wrangler deploy` は打たない。PR では GitHub Actions（`.github/workflows/ci.yml`）が typecheck・test・build と Terraform の fmt・validate を確かめる。

`main` へは PR 経由でしか入れない。Workers Builds は GitHub Actions の結果を待たずにデプロイするので、CI を通ったものだけが `main` に入ることが本番の安全の前提になる。GitHub の ruleset で `main` に次をかけている。

- 直接の push・強制 push・ブランチの削除を禁止する
- PR を必須にする（承認は 0 件でよい）
- ステータスチェック `Typecheck, test and build` と `Terraform fmt and validate`（`ci.yml` の job 名）の成功を必須にする。job の `name` を変えるときは ruleset の必須チェックも同時に変える。変えないと、どの PR もマージできなくなる

Workers Builds の設定:

| 項目 | 値 |
|---|---|
| Git repository | このリポジトリ |
| Production branch（Branch control） | `main` |
| Enable Preview Builds（非本番ブランチのビルド） | 無効 |
| Build command | 空欄 |
| Deploy command | `npx wrangler deploy`（既定のまま。`[env.dev]` があるので環境を指定していないという警告が出るが、トップレベルの本番設定でデプロイする） |
| Root directory | 空欄（リポジトリ直下） |
| API token | 既定（Create new token） |
| Build variables | `NODE_VERSION` = `mise.toml` の `node` と同じ値（今は `26.13.1`）。`CLOUDFLARE_ENV` は入れない |

- 依存関係は Workers Builds が `package-lock.json` を見て npm で入れる
- `wrangler deploy` は先に `wrangler.toml` の `[build]`（`node scripts/build.mjs --production`）を実行する。トップレベル（本番）の設定でビルドするときは、次のどれかに当たるとビルドが失敗し、デプロイしない。値が入るまで、壊れた本番が出ることはない。`npm run dev`（`CLOUDFLARE_ENV=dev`）も同じ `[build]` を通るが、dev の設定では確かめない
  - `TURNSTILE_SITE_KEY` が空か、Turnstile のテスト用キー
  - D1 バインディング `DB` の `database_id` が空
  - `SLACK_CHANNEL_ID` が空でなく、チャンネル ID の形（`C` か `G` で始まる英大文字と数字）でない。チャンネル名やユーザー ID（`U…`）を入れると、通知が届かないか、そのユーザーとの DM に本文が届くため
  - `DISABLE_COUNTRY_CHECK = "true"`、`TURNSTILE_SKIP_ACTION_CHECK` がある
  - Node.js の版が `mise.toml` と違う（`NODE_VERSION` の設定漏れ）
- `preview_urls = false`、`workers_dev = false` のまま。PR ごとの Preview は作らない
- D1 のマイグレーションはデプロイコマンドに含めず、`main` にマージ済みの SQL を手で当てる（下の「マイグレーション」）。理由: Workers Builds の既定の API トークンには D1 の権限がなく、含めるには D1 を編集できるトークンを別に作って渡すことになる。マイグレーションは取り消せない変更なので、マージのたびに自動で当てるより、人が中身を見て当てるほうがよい。今のマイグレーションは1本だけで、頻度も低い

公開してよい値（Turnstile の site key、D1 の `database_id`）は `wrangler.toml` に書いてコミットする。site key は HTML に埋め込まれて誰でも見られる値で、`database_id` は API トークンがなければ使えない。Slack の通知先チャンネル ID（`[vars] SLACK_CHANNEL_ID`）も公開してよい値として `wrangler.toml` に書く。秘密の値（Turnstile の secret、Slack の Bot トークン）は Worker の secret に置き、リポジトリにもビルド変数にも置かない。secret はデプロイしても消えない。

コマンドはすべてリポジトリのルートで打つ（`cd` しない）。`CLOUDFLARE_ENV` は設定しない（設定すると dev 環境を操作する）。

### 初回のセットアップ

前提: `muso-lab.dev` が Cloudflare のゾーンとして同じアカウントにある。API トークン（D1 Edit・Turnstile Edit・Workers Scripts Edit）を、Terraform には `TF_VAR_cloudflare_api_token`、wrangler には `CLOUDFLARE_API_TOKEN` の環境変数で渡す。シェルに export せず、コマンドの前に付けてその1回だけ渡す。例: macOS のキーチェーンにサービス名 `cloudflare-api-token-muso-lab` で入れている（`security add-generic-password -a "$USER" -s cloudflare-api-token-muso-lab -w`）なら、`CLOUDFLARE_API_TOKEN=$(security find-generic-password -s cloudflare-api-token-muso-lab -w) npx wrangler …` のように打つ。

1. インフラを作る

   ```sh
   cp infra/cloudflare/terraform.tfvars.example infra/cloudflare/terraform.tfvars
   terraform -chdir=infra/cloudflare init
   TF_VAR_cloudflare_api_token=$(security find-generic-password -s cloudflare-api-token-muso-lab -w) terraform -chdir=infra/cloudflare plan
   TF_VAR_cloudflare_api_token=$(security find-generic-password -s cloudflare-api-token-muso-lab -w) terraform -chdir=infra/cloudflare apply
   ```

   `terraform.tfvars` の `account_id` を自分のアカウント ID に書き換えてから plan する。管理対象は `infra/cloudflare/README.md`。

2. 値を `wrangler.toml` に入れて PR を作る（まだマージしない）

   先に Slack App を作り、通知先のチャンネル ID を調べる。通知は Slack App の Bot が `chat.postMessage` で送る。App は次の manifest で作る（api.slack.com/apps → Create New App → From a manifest → 通知先のワークスペースを選び、YAML を貼る）。

   ```yaml
   display_information:
     name: 柔道 総当たり戦 フィードバック
   features:
     bot_user:
       display_name: judo-roundrobin
       always_online: false
   oauth_config:
     scopes:
       bot:
         - chat:write
   settings:
     org_deploy_enabled: false
     socket_mode_enabled: false
     token_rotation_enabled: false
   ```

   1. Bot Token Scopes が `chat:write` だけであることを OAuth & Permissions で確かめる。ほかの scope は足さない。トークンの期限切れで通知が止まらないよう、Token Rotation は無効のままにする
   2. Install App → Install to Workspace でワークスペースに入れる。OAuth & Permissions に出る Bot User OAuth Token（`xoxb-` で始まる）は手順4の `secret:slack` で入れる
   3. 通知先のチャンネルで `/invite @judo-roundrobin` を打ち、App を招待する。招待していないと Slack が `not_in_channel` を返し、通知は届かない（保存はされる）
   4. チャンネル名をクリックして開くチャンネル詳細の一番下に出るチャンネル ID（`C` で始まる）を控える

   次の値を調べる。

   ```sh
   terraform -chdir=infra/cloudflare output -raw turnstile_feedback_sitekey
   terraform -chdir=infra/cloudflare output -raw d1_feedback_database_id
   ```

   1行目の値をトップレベルの `[vars] TURNSTILE_SITE_KEY` に、2行目の値をトップレベルの `[[d1_databases]]`（`binding = "DB"`）の `database_id` に入れる。`[env.dev]` 側は変えない。上で控えたチャンネル ID も、同じ PR でトップレベルの `[vars] SLACK_CHANNEL_ID` に入れる（空のままなら通知を飛ばして保存だけする。`C` か `G` で始まる英大文字と数字でなければ、次の `--production` が止める）。入れたら手元で次が通ることを確かめる。

   ```sh
   node scripts/build.mjs --production
   npx wrangler deploy --dry-run
   ```

3. 本番 D1 にマイグレーションを当てる

   手順2のブランチで打つ。このブランチが変えるのは公開値だけで、当てる SQL（`migrations/0001_create_feedback.sql`）は `main` にマージ済みのもの。

   ```sh
   npx wrangler d1 migrations list DB --remote
   npx wrangler d1 migrations apply DB --remote
   npx wrangler d1 migrations list DB --remote
   ```

   1回目の `list` に `0001_create_feedback.sql` だけが出ること、2回目の `list` が「適用待ちなし」になることを確かめる。

4. secret を入れる

   wrangler には `CLOUDFLARE_API_TOKEN`（Workers Scripts の編集権限が要る）を環境変数で渡す。シェルに export せず、コマンドの前に付けてその1回だけ渡す。例: macOS のキーチェーンに項目名 `cloudflare-api-token-muso-lab` で入れているなら次のとおり。

   ```sh
   CLOUDFLARE_API_TOKEN=$(security find-generic-password -s cloudflare-api-token-muso-lab -w) npm run secret:turnstile
   CLOUDFLARE_API_TOKEN=$(security find-generic-password -s cloudflare-api-token-muso-lab -w) npm run secret:slack
   ```

   - `secret:turnstile` は `terraform output -raw turnstile_feedback_secret` の値を読み、空か Turnstile の secret の形（`0x` で始まる）でなければ何も入れずに失敗する。テスト用の secret（`1x…` `2x…`）も弾く
   - `secret:slack` は Bot User OAuth Token を `SLACK_BOT_TOKEN` に入れる。端末で打つと、打った文字を表示しない入力欄で受け取る（`pbpaste | npm run secret:slack` のように標準入力から渡してもよい）。空か `xoxb-` で始まらなければ何も入れずに失敗する。未設定のままなら通知を飛ばして保存だけする
   - どちらも入れたあと `wrangler secret list` に名前が出ることを確かめ、出なければ失敗する。値はコマンドの引数にも画面にも出さない
   - Worker がまだないときは、wrangler が中身のない Worker `judo-score` を作ってから secret を入れる（ルートは付かない）。次の手順で、この Worker にリポジトリをつなぐ
   - Worker は `TURNSTILE_SECRET_KEY` がないとすべての送信を 403 にし、ログに `TURNSTILE_SECRET_KEY is not configured` を出す

5. Workers Builds をつなぐ（ダッシュボード）

   1. Workers & Pages → `judo-score` → Settings → Build → Git repository の Connect を押し、GitHub を選ぶ。初めてなら Cloudflare の GitHub App をこのリポジトリに入れる。GitHub の Settings → Applications →「Cloudflare Workers and Pages」→ Configure の Repository access に `judo-roundrobin` が入っていることを確かめる。入っていないと、ダッシュボードでつないだように見えても `main` への push が Cloudflare に届かず、マージしてもビルドが走らない
   2. リポジトリを選び、上の「Workers Builds の設定」の表どおりに Build command・Deploy command・Root directory・API token を入れる。Worker 名は `wrangler.toml` の `name`（`judo-score`）と同じであること
   3. Branch control で Production branch を `main` にし、Enable Preview Builds を外す
   4. Build variables and secrets に `NODE_VERSION` を入れる（値は `mise.toml` の `node`）
   5. 保存する

   つないだ直後に、Workers Builds が今の `main` をビルドして失敗と表示されることがある。この時点の `main` は site key と `database_id` が空なので、`node scripts/build.mjs --production` が止めているだけで、何もデプロイされていない。手順6のマージで成功するので、そのままでよい

6. 初回デプロイを確かめる

   手順2の PR をマージする。Workers Builds のビルドが成功し、ログで `node scripts/build.mjs --production` のあとに `wrangler deploy` が終わっていることを、ダッシュボードの Deployments（または Builds）で見る。そのあと次を確かめる。

   - `https://judo-score.muso-lab.dev/` が開き、custom domain が付いている（Settings → Domains & Routes）
   - custom domain の作成でビルドが失敗したとき（ビルドログの `wrangler deploy` の終わりに、`judo-score.muso-lab.dev` についての権限エラーや、既存の DNS レコードとの衝突が出る）は、次のとおりにする。Worker 本体のアップロードが済んでいても、ドメインが付かないので外からは届かない
     1. 既存の DNS レコードとの衝突なら、ダッシュボードの `muso-lab.dev` → DNS → Records で `judo-score` の A・AAAA・CNAME レコードを消す
     2. Workers & Pages → `judo-score` → Settings → Domains & Routes → Add → Custom domain で `judo-score.muso-lab.dev` を手で付ける
     3. Deployments（または Builds）で失敗したビルドを Retry する。wrangler は、同じ Worker に付いている custom domain をそのまま使う
     4. Retry でも権限エラーが出るなら、ビルドログに出ている権限を、Workers Builds の API トークン（Settings → Build → API token）に足すか、その権限を持つ自分のトークンに切り替えてから Retry する
   - フィードバックを1件送って、Slack に届くことと D1 に入ることを確かめる（下の「フィードバックの見方」）
   - ログに IP アドレスや User-Agent が残っていないことを確かめる。`wrangler.toml` で invocation log（リクエストのヘッダや `cf` の情報を含む）を `[observability.logs] invocation_logs = false` で止め、traces も無効、URL のクエリ文字列は `redact_query_string = true` で消している。Worker が自分で出すログはステータス・フィードバックの ID・パスだけ。ダッシュボードの Workers & Pages → `judo-score` → Observability（Logs / Events）で、送信した時刻の記録を開き、`cf-connecting-ip`、`user-agent`、`x-real-ip` などのヘッダや IP アドレスが出ていないこと、出ているのが `console.error` の行だけであることを見る
   - `npx wrangler tail` はその場でヘッダを流すが、保存はされない。ゾーンのセキュリティイベントや Analytics など、Worker の外で Cloudflare が持つ記録は対象外

### マイグレーション

本番 D1 に当てるのは、レビューと CI を通って `main` に入った SQL だけにする。PR のブランチにある、まだマージしていない SQL は本番に当てない。そのため、マイグレーションとそれを使うコードは別の PR に分ける。

後方互換（今の本番のコードが、当てたあとのスキーマでもそのまま動く）なマイグレーションだけを、コードより先に出す。テーブル・列・インデックスを足す変更がこれに当たる。足す列は NULL を許すか `DEFAULT` を付ける。列やテーブルを消す変更は後方互換ではないので、下の「消す変更」の順にする。名前や型を変える、制約をきつくするときは、新しい列を足す（足す変更）→ コードを新しい列に切り替える → 古い列を消す（消す変更）の3つに分ける。

足す変更:

1. マイグレーションだけの PR を作る（`migrations/` に SQL を足し、コードは変えない）。`npm run db:migrate:local` と `npm test` が通ることを確かめる
2. レビューと CI が通ったらマージする。Workers Builds のデプロイが走るが、コードは同じなので動きは変わらない
3. 最新の `main` で、当てる前の状態を記録してから当てる

   ```sh
   git switch main && git pull
   npx wrangler d1 time-travel info judo-roundrobin-feedback
   npx wrangler d1 migrations list DB --remote
   npx wrangler d1 migrations apply DB --remote
   npx wrangler d1 migrations list DB --remote
   ```

   `time-travel info` が出す bookmark を控えておく（戻すときに `npx wrangler d1 time-travel restore judo-roundrobin-feedback --bookmark=<bookmark>` で使う）。当てる前の `list` に今回の SQL だけが出ること、当てたあとの `list` が「適用待ちなし」になることを確かめる
4. 新しいスキーマを使うコードの PR を作ってマージする

消す変更:

1. 消すものを使わなくなるコードの PR をマージし、デプロイが成功したことを確かめる
2. そのあとで、消すマイグレーションだけの PR を作ってマージし、上の手順3で当てる

### 通常時

- PR を作ると GitHub Actions の CI が走る。CI が通ればマージでき、マージすると Workers Builds が本番にデプロイする。手で打つコマンドはない
- Worker の名前を変えるときは、先にダッシュボードで名前を変え、`wrangler.toml` の `name` を同じ名前にした PR をマージする。名前を変えると Workers Builds の接続が外れ、そのマージではビルドが走らない。Settings → Builds でつなぎ直し（表の設定と `NODE_VERSION` を入れ直す）、次に `main` へ push されたときから自動デプロイに戻る。secret と custom domain は名前を変えても引き継がれる
- secret を変えるときだけ、初回と同じ `npm run secret:turnstile` / `npm run secret:slack` を打つ。すぐに本番に効き、デプロイは要らない
- Slack の Bot トークンが漏れたとき（`chat:write` だけでも、Bot が入っているチャンネルと App の DM に Bot の名前で投稿できる）は、すぐに入れ替える。Token Rotation は無効なので、入れ替える手段はこれだけ
  1. api.slack.com/apps → この App → OAuth & Permissions → Revoke All OAuth Tokens で古いトークンを無効にする。そのあと Install App → Reinstall to Workspace で入れ直し、新しい Bot User OAuth Token を得る。入れ直すと Bot はチャンネルから外れることがあるので、通知先のチャンネルにいるかを確かめ、いなければ `/invite @judo-roundrobin` で招待し直す
  2. 初回の手順4と同じ形で `npm run secret:slack` を打ち、新しいトークンを入れる（その場で本番に効く）
  3. 古いトークンが無効になったことを確かめる。`read -rs SLACK_TOKEN` で漏れたトークンを読み込み（画面に出ない）、`printf 'Authorization: Bearer %s\n' "$SLACK_TOKEN" | curl -s -H @- https://slack.com/api/auth.test` を打って、`"ok":false` と `"error":"token_revoked"`（または `invalid_auth`）が返ることを見る。ヘッダは標準入力から渡すので、トークンはコマンドの引数に載らない。終わったら `unset SLACK_TOKEN` する
  4. 本番からフィードバックを1件送り、Slack に届くことを確かめる
- Workers Builds のビルドが失敗したら、本番は前のデプロイのまま動き続ける。ログはダッシュボードの Deployments（または Builds）で見る

## フィードバック API

`POST /api/feedback`、JSON `{ "screen": "", "body": "...", "turnstileToken": "..." }`。CORS ヘッダは返さない。

| 順 | 条件 | 応答 |
|---|---|---|
| 1 | POST 以外 | 405 |
| 2 | `request.cf.country` が `JP` 以外 | 403 `forbidden_region` |
| 3 | `CF-Connecting-IP`（IPv6 は /64）ごとに 1分3回を超えた | 429 |
| 4 | Content-Type が `application/json` 以外、または charset が UTF-8 以外 | 415 |
| 5 | 本文が 8KB を超える | 413 |
| 6 | JSON でない、screen が選択肢（`src/shared/feedback.ts` の `FEEDBACK_SCREENS`）か空でない、body が前後空白を除いて 1〜2000 文字でない、制御文字（改行・タブ以外）や `\p{Cf}` `\p{Cs}`（単独サロゲート）`\p{Zl}` `\p{Zp}` を含む | 400 |
| 7 | Turnstile の siteverify が失敗、または hostname が `TURNSTILE_EXPECTED_HOSTNAME`、action が `src/shared/turnstile.ts` の `TURNSTILE_ACTION`（`feedback`。フロントも同じ値を使う）と一致しない。dev だけは Turnstile のテストキーが action を返さないので `TURNSTILE_SKIP_ACTION_CHECK = "true"` で action を見ない | 403 `verification_failed` |
| 8 | 全体で 1分30回を超えた（Turnstile に通ったものだけを数える） | 429 |
| 9 | D1 に保存し、`ctx.waitUntil` で Slack に通知 | 201 |

- 全体の上限は Turnstile に通った送信だけを数えるので、Turnstile を解かないリクエストをいくら送っても正規の送信は止まらない。siteverify の呼び出し回数は IP ごとの上限で抑える
- D1 の `feedback` テーブルは `id`、`created_at`（UTC の ISO 8601）、`screen`、`body` だけを持つ。IP アドレスや User-Agent は保存しない
- `screen` の値と、フォームと Slack に出す表示ラベルは次のとおり（`src/shared/feedback.ts`）。`TOP画面`・`試合表画面`・`試合入力画面`・`その他` は、TOP を新設する前からの D1 のデータとの互換のため値を変えずにラベルだけ変えている。`メニュー画面`（TOP画面）は TOP をなくしたのでフォームの選択肢（`FEEDBACK_FORM_SCREENS`）からは外したが、D1 の既存データと、古いページを開いたままの端末からの送信のため、サーバーの検証が受け付ける値と表示ラベルには残している。値を足すときは、D1 の `screen` の CHECK 制約に同じ値を足すマイグレーションを先に出す（「マイグレーション」の足す変更）

  | 値 | 表示ラベル |
  |---|---|
  | `メニュー画面` | TOP画面 |
  | `TOP画面` | 個人戦の作成画面 |
  | `試合表画面` | 個人戦の総当たり表 |
  | `試合入力画面` | 個人戦の結果の入力画面 |
  | `団体戦作成画面` | 団体戦の作成画面 |
  | `団体戦試合表画面` | 団体戦の試合表 |
  | `団体戦試合入力画面` | 団体戦の結果の入力画面 |
  | `選手登録画面` | 選手登録の画面 |
  | `その他` | その他 |
- Slack には、Slack App の Bot が `https://slack.com/api/chat.postMessage` で `SLACK_CHANNEL_ID` のチャンネルに送る（`Authorization: Bearer <SLACK_BOT_TOKEN>`）。`SLACK_BOT_TOKEN` か `SLACK_CHANNEL_ID` が空なら送らずに保存だけし、設定漏れに気づけるよう `slack notification skipped` と理由（`missing_token`、`missing_channel`、`missing_token_and_channel`）とフィードバックの ID を警告ログに出す（値は出さない）。Slack は HTTP 200 でも `ok: false` を返すことがあるので、`ok` を見て、失敗したらエラーコード（`not_in_channel`、`invalid_auth`、`http_500`、`network_error` など）とフィードバックの ID だけをログに出す。本文やトークンはログに出さない。通知の失敗は利用者への応答に影響しない
- メッセージは、システムが付ける項目（画面・日時・ID）を plain_text の欄に、利用者の本文をコードブロック（`verbatim`）に分けて送る。本文の `&` `<` `>` はエスケープし、バッククォートは `ˋ` に置き換えてコードブロックから抜け出せないようにしている。リンク・メンション・書式は効かず、`unfurl_links` と `unfurl_media` は `false`

## 運用の注意

- 画面の行き来: 各画面のヘッダの「柔道試合アプリ」はリンクではなくただの文字。「フィードバックはこちら」はフィードバックの画面（`/feedback`）へ飛ぶ。フィードバックの画面自身のヘッダには出さない（自分のページを読み込み直すと書きかけが消えるため）。フィードバックの「← 戻る」と送信後の「戻る」は、同じオリジンの前のページがあれば `history.back()` で戻り、なければ `/league` へ移る。前のページの判定は Navigation API の `navigation.canGoBack` で行う（`Referrer-Policy: no-referrer` なので `document.referrer` は使えない）。Navigation API のないブラウザでは常に `/league` へ移る。個人総当たり戦・団体戦の中の「← 個人総当たり戦」「← 団体戦」などは、それぞれの画面の試合一覧（`#top`）に戻る。個人総当たり戦と団体戦の作成画面（試合一覧）と選手登録の画面には、見出しの上に「個人総当たり戦 ｜ 団体戦 ｜ 選手登録」の切り替えタブがあり、`/league`、`/team`、`/players` を行き来できる（試合表画面と結果の入力画面には出さない）
- 旧 URL の互換: `/` は `public/_redirects` で `/league` へ 302 で移す。リダイレクト先にフラグメントがないとブラウザが元のフラグメントを引き継ぐので（この形は `test/redirects.test.ts` で確かめる）、`/#match-<id>` は `/league#match-<id>` に、`/#feedback` は `/league#feedback` を経て `/feedback` に移る。`/league#feedback`、`/team#feedback`、`/players#feedback` は `/feedback` に `location.replace` で移す
- 試合の選手名は、入力時に制御文字・改行・タブ・`\p{Cf}`・U+2028・U+2029 を除き、前後の空白を除いて 20 文字までに切り、切り口に残った空白と片割れのサロゲートも除く（個人戦・団体戦・選手登録で同じ `normalizePlayerName`）。既存の保存データの読み込み時の検証は 20 文字以内の文字列かどうかだけを見て、正規化前に保存された名前も受け付ける
- 試合データは端末（ブラウザ）の localStorage にだけ保存される。キーは個人総当たり戦が `judo-roundrobin:v1`、団体戦（`/team`）が `judo-team:v1`、選手登録（`/players`）が `judo-players:v1` で、互いに混ざらない。別の端末や別のブラウザとは共有されず、ブラウザのデータを消すと消える。結果を残したいときは「結果をコピー」で LINE などに貼ってもらう
- 同じブラウザで複数のタブを開いたときは、保存の直前に localStorage を読み直し、試合単位でマージしてから書く。別のタブの変更は `storage` イベントで画面に反映する。入力中の欄・フォーカス・開いている入力画面は保ち、日本語入力の変換中は変換が終わってから反映する
- 保存できる試合は 500 件まで。上限では「試合作成」を押せなくなり、画面で知らせる。有効のポイントは 99、入力の履歴は新しい 1000 件までに抑える。どれも読み込み時の検証と同じ値。団体戦も同じ値で、キーごとに数える
- 団体戦（`/team`）は 3対3・5対5・7対7。試合名の初期値は個人戦と同じ「x月 部内試合」。チーム名は「赤」「白」で固定（編集できず、保存データにも持たない）。個人総当たり戦の作成画面の切り替えタブから開く。勝ち数の多いチームの勝ちで、本戦がすべて入力済みで勝ち数が同じときだけ代表戦を入力できる。代表戦の出場選手は入力画面で各チームの選手から選び、既定は先鋒（保存データに `rep` がない側も先鋒として扱う）。試合表の記号の欄は、個人戦の表と同じく結果が入っている試合だけ押して編集でき、未入力の試合は「試合開始」「〜から再開」ボタンからの流れで入力する。試合表は、幅 601px 以上では横長（列がポジション）で枠の幅いっぱいに広がり、入りきらなければ横にスクロールする。600px 以下（app.css の `@media(max-width:600px)` と同じ境目）では、行がポジションの縦長の表（ポジション / 赤の選手名 / 赤の記号 / 白の記号 / 白の選手名、最後の行が勝数）に切り替わる。両方の表を描いて CSS で片方を隠し（`display:none` なのでタブ移動や読み上げに出ない）、同じ選手名の欄は入力するともう一方にも反映する。フォーカスの復元は見えている方の欄に戻す。代表戦の結果は、本戦の勝ち数が同じでなくなると勝敗に使わない（データは残る）。フィードバックの「どの画面について？」には、団体戦の作成画面・試合表・結果の入力画面の選択肢がある（「フィードバック API」の `screen` の表）
- 選手登録（`/players`）は名前だけを持つ。追加・名前の編集・削除（確認ダイアログを出す）・上へ下への並べ替えができる。名前は試合の選手名と同じく正規化し（制御文字・改行・タブ・`\p{Cf}`（双方向文字の U+202A〜202E・U+2066〜2069 など）・U+2028・U+2029 を除き、前後の空白を除いて 20 文字までに切り、切り口に残った空白と片割れのサロゲートも除く。何度かけても同じ結果になる）、空の名前と、正規化したあとで同じになる名前は登録できない（画面で知らせる）。追加の欄は複数行の入力欄（textarea）1つで、1行に1人ずつ書く。改行（`\r\n` `\n` `\r`）だけで区切り、読点や空白では区切らない。Enter は改行になり、「追加」ボタンで登録する。各行を正規化し、空になる行は無視し、登録済みの名前と、同じ欄の中で2回目以降に出てくる名前はスキップする。上限を超える分は追加しない。登録済みの名前が欄に2回以上あるときは、1回目を登録済み、2回目以降を欄の中の重複として数える。追加した人数、20 文字を超えたため切った人数、スキップした人数と理由、上限で追加できなかった人数を画面に出す。追加した人数が0人のときも含めて、追加した行・空行・登録済みの行・欄の中で重複した行は欄から消し、上限で追加できなかった行（元の行のまま）だけを欄に残す。追加でちょうど上限に達して欄とボタンが無効になったときは、フォーカスを結果のメッセージに移す。まとめて追加しても保存は1回にする。localStorage への保存に失敗したとき（容量不足など）は、追加を取り消して欄の内容を残し、エラーを出す（分割・正規化・スキップ・上限の判定は `players-domain.ts` の `addPlayers`）。編集中の名前が空や重複のあいだは保存せず、欄を離れると保存済みの名前に戻す。登録できるのは 200 人まで（`MAX_ROSTER`）で、上限では追加できなくなり、画面で知らせる。保存形式は `{ version: 1, players: [{ id, name }] }`。読み込み時に検証し（名前は正規化済みの形でなければ弾く）、壊れていれば「データを消して初めからやり直す」画面を出す（消えるのは選手登録だけで、試合のデータは残る）。別タブの変更は試合と同じく保存の直前に読み直してマージし、`storage` イベントで画面に反映する。このタブで並べ替えていればこのタブの順を、そうでなければ保存済みの順を使い、別のタブが足した選手は末尾に付ける。マージで同じ名前が2人になったときは、順が先の1人だけを残す。選手を消しても、作成済みの試合の選手名は変わらない。登録した選手の一覧の見出しの横の「名前をコピー」は、登録順の名前を改行（`\n`）でつないでクリップボードに入れ（`players-domain.ts` の `rosterNamesText`）、結果をトーストで知らせる（成功は「名前をコピーしました」、失敗は「結果をコピー」と同じ「コピーできませんでした」）。登録が0人のときは押せず、別タブの変更で人数が変わったときも追従する。別の端末へ移すときは、コピーした名前をその端末の追加の欄に貼り付けて「追加」を押す（登録済みの名前はスキップされる）。追加の欄の下の注記でもこの使い方を案内している。「名前をコピー」の左の「名前順 ▲」「名前順 ▼」（読み上げ名は見えている文字を含む「名前順 ▲（昇順に並べ替え）」「名前順 ▼（降順に並べ替え）」）は、確認ダイアログで承諾すると登録順そのものを名前の昇順・降順に並べ替えて保存する（`players-domain.ts` の `sortPlayersByName`。比較は `Intl.Collator("ja")`）。英字・かな・漢字の順になり、漢字は読みの順ではなく JIS の順になるので、一覧の上の注記で「五十音順にしたいときは、ひらがなで登録してください」と案内している。ひらがなとカタカナで読みが同じ名前（「やまだ」と「ヤマダ」など）は同じ順位として扱い、今の順を保つ。すでにその順に並んでいるときはダイアログを出さず、トーストで知らせる。ダイアログを開いているあいだに別タブで並べ替えられていて、承諾したときにすでにその順になっていたときも同じトーストを出す。承諾したときに別タブの削除で1人以下になってボタンが押せなくなったときは、フォーカスを追加の欄（無効なら結果のメッセージ）に移す。保存は ↑↓ と同じ並べ替えの扱いで、別タブとのマージではこのタブの順を使う。並べ替えたあとも ↑↓ で直せる。登録が1人以下のときは押せず、別タブの変更で人数が変わったときも追従する
- 登録選手の候補: 個人総当たり戦の総当たり表と団体戦の試合表（横長・縦長の両方）の選手名の欄で、欄にフォーカスすると登録選手の候補リストを欄の下に出す。フォーカスした直後は登録順に全員を、入力すると入力した文字列を部分一致（NFKC で全角半角をそろえ、大文字小文字と空白を区別しない）で絞って出す。同じ試合のほかの欄で使っている名前は候補から外す（団体戦は赤白の両方を見る）。登録選手が0人か、合う候補がなければ何も出さない。押すか、↑↓で選んで Enter で欄に入る。Esc と、欄の外へのフォーカス移動で閉じる。日本語入力の変換中の Enter と ↑↓ は候補の操作に使わない。候補にない名前もこれまでどおり自由に入力できる。Esc や選択で閉じたリストは、欄を押すか ↑↓ を押すか入力するまで閉じたままにする（別タブの変更で表を描き直したときも開き直さない）。選んだ名前は手で入力したときと同じ input・change イベントを通り、正規化・保存・団体戦の両方の表への反映・別タブとのマージもそのまま効く。リストは表の横スクロールの枠で切れないよう `body` の直下に置き、欄の位置に合わせて動かす。欄は `role="combobox"`、リストは `role="listbox"` で、`aria-expanded` と `aria-activedescendant` を付け外しする。登録選手の一覧は読み込んだものを覚えておき、`judo-players:v1` の `storage` イベントで読み直す。別タブで選手登録が変わると、開いているリストもその場で更新する。試合の別タブの変更で表を描き直しても、開いていたリストと選んでいた候補を保つ。フィードバックの「どの画面について？」には選手登録の画面の選択肢がある（「フィードバック API」の `screen` の表）
- 登録選手から選んで試合を作る: 個人総当たり戦の作成画面（`/league` の試合一覧）の作成パネルで、「人数」と「試合名」のあいだに「選手」の欄を置き、見出しの横に「n人選択中」を出す。選んだ選手は「選択中」の行に選んだ順の番号つきで並び、各チップの × ボタン（読み上げ名は「<名前> を外す」）で外せる。0人選択のときはこの行を出さない。その下に絞り込みの欄（placeholder「名前で絞り込み」）と、選ばれていない登録選手のチップ（`button`）を登録順に並べた一覧を置く。一覧の枠は高さに上限があり（スマホで5〜6行ほど）、超えた分は枠の中で縦にスクロールする。絞り込みは部分一致で、判定は試合表の候補リストと同じ（`players-domain.ts` の `matchesName`。NFKC で全角半角をそろえ、大文字小文字と空白を区別しない。ひらがなとカタカナは別の文字として扱う）。入力のたびに描き直さず、チップの `hidden` の付け外しだけで絞るので、入力欄のフォーカス・カーソル位置・日本語入力の変換は崩れない。一致する選手がいなければ「一致する選手がいません」を出す。選べるのは今の人数までで、人数を自動では上げない。人数に達すると一覧のチップを押せなくし、「もっと選ぶときは人数を増やしてください」と案内する。選んだ人数 k 未満の人数ボタンは押せなくする（人数を減らすときは × で外す）。選んだ選手は選んだ順に試合の選手名の先頭から入り（総当たり表の並びもその順）、空いた枠は今までどおり A〜 の名前になる。誰も選ばなければ今までと同じ動き。作成パネル下の注記は、選んでいれば実際に入る名前を順に示す。名前は選手登録に保存済みの正規化済みの名前をそのまま使い、作ったあとは手で入力した名前と同じく保存・別タブとのマージが効く。選択と絞り込みの文字列は画面の状態にだけ持ち（localStorage には保存しない）、「試合作成」で試合を作ると両方とも空にする。選択は選手の id で持つので、別タブで選手登録が変わったとき（`judo-players:v1` の `storage` イベント）は、消えた選手を選択から外し、名前が変わった選手は新しい名前で出す。選手が消えて k が減っても人数は変えない。この描き直しでも絞り込みの文字列と入力欄のフォーカスは保つ（日本語入力の変換中は変換が終わってから描き直す）。登録選手が0人のときは選手の欄にチップも絞り込みの欄も出さず、選手登録の画面（`/players`）へのリンクを含む案内を出す。一覧のチップを押したあとは一覧の同じ位置のチップに、× を押したあとは選択中の行の同じ位置の × に、フォーカスを移す。選択の切り替え・絞り込み・選手名の配列を決める処理は `players-domain.ts` の `togglePick`・`livePicks`・`unpickedPlayers`・`pickedNames`・`matchesName` と `domain.ts` の `matchNames`。団体戦にはない
- 保存形式を変えるときはキーのバージョンを上げる。読み込み時にスキーマを検証し、壊れたデータなら「データを消して初めからやり直す」画面を出す
- フィードバックの見方: Slack に通知される。過去分は D1 で見る

  ```sh
  npx wrangler d1 execute judo-roundrobin-feedback --remote --command "SELECT created_at, screen, body FROM feedback ORDER BY created_at DESC LIMIT 50"
  ```

- 検索避けとして `robots.txt` で全拒否し、HTML に `noindex` を入れ、静的アセット（`public/_headers`）と API の両方に `X-Robots-Tag: noindex` と CSP などのセキュリティヘッダを付けている。CSP で外部に許可しているのは Turnstile（`challenges.cloudflare.com`）と Google Fonts だけ。同じオリジンの Web App Manifest を読めるよう `manifest-src 'self'` を入れている
- アイコン: 藍（`#1f3c88`、app.css の `--ind`）の地に白抜きの「柔」。文字は Zen Kaku Gothic New Black（SIL Open Font License 1.1）の字形をアウトライン化した path で、SVG に `<text>` はない。`favicon.svg`（タブ用。角丸、文字は幅の 84%）と `favicon.ico`（16・32・48px の PNG を入れたもの）、`apple-touch-icon.png`（180px、透過なし）、`icon-192.png` と `icon-512.png`（`purpose: any`、文字は幅の 64%）、`icon-maskable-192.png` と `icon-maskable-512.png`（`purpose: maskable`、文字の輪郭の全点が中心から幅の 37% 以内で、Android のセーフゾーンの中央 80% の円に収まる）。PNG と ICO は生成物をそのままコミットしていて、生成スクリプトはリポジトリにない。各 HTML の `<head>` で `favicon.ico`、`favicon.svg`、`apple-touch-icon.png`、`manifest.webmanifest` と `theme-color` を指す（`test/icons.test.ts` で確かめる）
- `manifest.webmanifest`: `name` は「柔道試合アプリ」、`short_name` は「柔道試合」、`start_url` は `/league`、`display` は `browser`（iOS のホーム画面アプリは `standalone` だと localStorage が Safari と別になり、Safari で作った試合が見えなくなるため）、`theme_color` は `#1f3c88`、`background_color` は `#ffffff`

## 規約

- ソースコードと設定ファイルにコメントや docstring を書かない。理由や経緯はコミットメッセージと PR 本文に書く
- 秘密情報とアカウント ID をリポジトリに書かない（公開リポジトリ）
