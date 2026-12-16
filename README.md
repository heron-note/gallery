# 展示室 公開版 (gallery-app)

歩き回れる3D展示室。静的フロント + Vercel Functions + Neon(Postgres) 構成で、
GitHub に置いて Vercel に接続すればそのまま公開できる。

- 1〜5F: 円形セントラルホール（吹き抜け）+ 円環回廊 + 円周上に15部屋 x 5 = 75部屋
- 6〜10F: イベントホール（ステージ + 広場）、エレベーターUIで階移動
- ブース計44基: 1Fホール4基 + イベントホール各8基 x 5
- 部屋/ブースごとに展示8枠（タイトル・URL・画像URL・画像アップロード2MBまで・削除）、
  BGM（URL/アップロード、入室再生・退室停止。ホールでは全入居部屋のBGMを順番再生し
  曲名/所有者表示と「この部屋へ」ジャンプ付き）、看板（入居部屋のみ入口前）、壁紙色、
  部屋直リンク `?room=01`（入居部屋のみ発行、コピーボタン付き）
- アバター: 人型ちびキャラ。顔は男女10パターンずつ（目・眉・まつ毛・
  ほっぺ・口・鼻の組み合わせ）・耳・髪型6種・髪色・服（Tシャツ/パーカー/
  セーラー/ワンピース上身/スーツ/革ジャン/着物）・
  上半身/下半身着せ替え（長ズボン/半ズボン/ミニスカ/ロングスカート）、
  うさみみカチューシャ白/ピンク・猫耳・王冠。デフォルト三人称、歩行アニメーション、
  設定画面でプレビューを見ながら変更
- マルチユーザー: Neonテーブル + ポーリング（約1.5秒間隔）で他訪問者の
  アバター（名前プレート付き）を同じフロアに表示し、近距離チャット
  （同じフロア・半径8m以内）で周りのユーザーと案内役NPC2人に届く。
  連投制限（1.5秒未満・60秒に8通以上は拒否）と120文字制限あり。
  指定Googleアカウントはスーパーユーザーとして全室・全ブースを編集
  パスワードなしで編集できる（メールアドレスは表示・保存しない。判定は
  サーバー側でハッシュ照合）。Googleログアウトはセッション破棄＋自動選択
  無効化で、次回はアカウント選択から入る。案内役NPC2人は会話相手ではなく、近づくとシステムの使い方を順番に
  説明する。名前の初期値は端末ごとの固有ゲスト名（ゲスト1234形式）で、アバター
  設定で各自が変更できる。名前が未設定（ゲスト名のまま）の場合は、
  開いたときに入力画面を出して設定を促す（ゲスト名のまま使うことも
  できるが、次回も促す）。旧版の初期値「へろん」が端末・共有状態に
  残っていても未設定としてゲスト名へ移行する（スマホでは部屋パネルは
  上部配置でデフォルト閉じ）。
  切断した presence は12秒で見えなくなり20秒で削除される。自動巡回は
  展示のある部屋に入って一人称視点で展示を1点ずつ眺め（ブースも同様）、
  手動操作で止まって巡回前の視点に戻る。
  開閉式部屋コントロール、スマホ縦横対応、アイコン最小UI、
  BGMミュート + 音量スライダー（中間値がそのまま効く）。
  ジョイスティック（左=移動・右=視点）はPCでも表示し、左の周囲に
  WSAD（W=前・A=左・S=後・D=右）を表示する

部屋01「へろんの部屋」は初期データ（seed）入り。展示画像8点とBGM
「うきうきクリスマス」の実ファイルは `api/asset-data.js` にbase64で保持し、
`/api/asset?name=...` が復号して配信する（GitHubコネクタがバイナリ非対応の
ため。パス参照だけの未投入状態にはしない）。

## ブランチ運用

- `main` = 公開版（Vercel本番）。`develop` = 開発版（Vercelプレビュー）。
- 開発は `develop` ブランチで行う。`main` へ直接投入（push）しない。
- 公開版への反映は `develop` → `main` のマージのみとする。
- **プレビュー（develop）は開発用で絶対に公開しない。記事にも貼らない。
  外に出すのは `main` へマージした本番のみ。**

## 構成

```
gallery-app/
  public/
    index.html      入口 (three.js は CDN importmap)
    app.js          3D・UI・状態管理の全部
    style.css
    bgm/            BGM実ファイル置き場 (ukiuki_christmas.mp3)
  api/
    state.js        Vercel Function: GET/PUT /api/state (部屋/ブース共有状態)
    profile.js      Vercel Function: /api/profile (ログイン個人設定のDB保存)
    multi.js        Vercel Function: POST /api/multi (presence + 近距離チャット)
  server.mjs        ローカル確認用サーバー (本番では使わない)
  package.json      @neondatabase/serverless
  vercel.json
```

部屋/ブースの共有状態JSONは丸ごと1レコードで保存する。`DATABASE_URL` があれば
Neon の `kv (key text primary key, value jsonb)` テーブルへ保存し
（テーブルは自動作成）、無ければ seed 状態を返し、保存は
`{ ok:false, reason:'no-database' }` を返す。その場合クライアントは
localStorage にフォールバックする（その端末だけに残る）。

個人設定（名前・髪/服の色・表示情報・音量）の保存仕様:

- 保存されていなければ、髪・服（上半身/下半身）の色はランダムに決める。
- 未ログイン: ローカル（localStorage）に名前・色・表示情報を保存・読み込みする。
- ログイン中: DB（`user_profiles` テーブル）が優先される。DBに無ければ
  今の姿を初回としてDBへ移し、以後はDBの内容で開く。ログアウトすると
  未ログイン用のローカル設定に戻る。
- 個人設定は部屋/ブースの共有状態には入れない（読み書き両方で除去）。

## Neon 無料枠の作成手順

1. https://neon.tech にアクセスし、GitHub アカウント等でサインアップする。
2. ダッシュボードで「Create project」。プロジェクト名は任意（例: `gallery-app`）、
   リージョンは近い場所（例: Asia Pacific / Singapore か Tokyo があれば Tokyo）を選ぶ。
   無料枠（Free plan）のままでよい。
3. プロジェクト作成後、ダッシュボードの「Connection string」（接続文字列）をコピーする。
   形式は `postgresql://ユーザー:パスワード@ホスト/DB名?sslmode=require`。
   プーリング（Pooled connection）の文字列で問題ない。
4. テーブル作成は不要。初回アクセス時に `kv` テーブルが自動作成され、seed が入る。

注意: 接続文字列はパスワードを含む。GitHub にコミットしないこと（`.gitignore` 済み）。

## Vercel へのデプロイと DATABASE_URL 設定

1. このフォルダを GitHub リポジトリに push する。
2. https://vercel.com で「Add New... → Project」からそのリポジトリを Import する。
   Framework Preset は「Other」のまま、Root Directory がこのフォルダを指していればよい
   （`public/` が静的配信、`api/state.js` が Function になる）。
3. デプロイ前（または後）に環境変数を設定する:
   Project → Settings → Environment Variables で
   - Name: `DATABASE_URL`
   - Value: Neon でコピーした接続文字列
   - Environment: Production（必要なら Preview も）
   を追加して保存する。あわせて編集パスワードも追加する:
   - Name: `GALLERY_EDIT_PASSWORD`
   - Value: 部屋編集を許可する人だけに渡すパスワード (自分で決める)
   - Environment: Production（必要なら Preview も）
   これが無いと共有保存 (PUT) はサーバー側で拒否される (閲覧は誰でも可)。
4. 環境変数を後から追加・変更した場合は、Deployments から最新デプロイを
   「Redeploy」しないと反映されない。
5. 公開URLを開き、部屋01の展示とBGMが表示・再生できれば接続成功。
   表示されない場合は `DATABASE_URL` が届いていない可能性がある。

`DATABASE_URL` を設定しなくてもサイト自体は動く。その場合は seed 表示 +
localStorage 保存になり、編集内容は訪問者ごとに別々になる。

## ローカル確認

```bash
npm install
npm start          # http://localhost:3000
npm run check      # node --check で構文確認
```

ローカルでも `DATABASE_URL` 環境変数を渡せば Neon に接続できる:

```bash
DATABASE_URL='postgresql://...' npm start
```

## 既知の制限・注意

- 部屋/ブースの編集保存は編集パスワード必須 (`GALLERY_EDIT_PASSWORD`、2026-12-16 実装)。
  未設定時は共有保存を拒否する。音量・アバター等の個人設定は共有状態を
  上書きしない（未ログインはローカル、ログイン中はDB保存）。ただし
  パスワードは全部屋共通の1つで、部屋ごとの
  オーナー別パスコードではない (知っている人は全部屋を編集できる)。
- マルチユーザーは Neon テーブル + ポーリング方式（外部サービスなし）。
  位置の反映は最大で約1.5秒遅れ、補間で滑らかに表示する。
  `DATABASE_URL` が無いローカル確認時はメモリ内ストアで動くが、
  Vercel 上で `DATABASE_URL` が無い場合はマルチ機能は使えない。
- 画像/BGMアップロードは dataURL として状態JSONに埋め込む方式。画像2MB・BGM6MBまで。
  大量にアップロードすると状態JSONが膨らみ、保存上限（約9MB）に当たる。
  本格運用では Vercel Blob 等のオブジェクトストレージへ逃がすのが望ましい。
- 3Dは現在フロアのみ描画する（吹き抜けの下階は簡易表示）。

## ログイン (Google / Apple、任意)

未ログインでも閲覧できます。ログインは上部の「人」ボタンから。
ログインすると名前・色・表示情報がDBに保存され、次回からDB優先で開きます。
IDトークンはサーバー側（`/api/profile`）で署名・aud・iss・expを検証し、
セッショントークン（DBにはハッシュのみ保存、30日有効）を発行します。
旧版でログイン済みの端末は、DB保存のため再ログインが必要です。

有効化には環境変数 (Vercel: Production / Preview 両方) が必要です。

- `GOOGLE_CLIENT_ID`: Google Cloud Console で OAuth クライアント (ウェブアプリケーション) を作成し、
  承認済み JavaScript 生成元に `https://gallery-ruby-seven.vercel.app` と
  `https://gallery-git-develop-heron8.vercel.app` を登録して取得するクライアントID。
- `APPLE_CLIENT_ID`: Apple Developer で Services ID を作成し、Sign in with Apple を有効化して
  ドメインと Return URL (サイトURL) を登録したもの。Apple Developer Program (有料) が必要です。
- `APPLE_REDIRECT_URI` (任意): Appleの Return URL。未設定なら現在のページURL。

クライアントIDは公開値なので `/api/config` からブラウザへ渡します。シークレットは使いません。
