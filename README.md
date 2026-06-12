# えび〜にゃ商品券 取扱店舗検索

海老名市の地域振興券「えび〜にゃ商品券」の取扱店舗を検索できる Web サイトです。
自然文（店舗名）検索に加え、地域・カテゴリ（業種）・使える券種で絞り込みできます。

**公開URL**: https://finding-ebinya.pages.dev

---

## 機能

- 🔍 **キーワード検索** — 店舗名で部分一致検索（入力中にリアルタイム絞り込み）
- 📍 **地域で絞り込み** — 30地域から選択（データから自動生成）
- 🏪 **カテゴリで絞り込み** — 業種から選択（データから自動生成）
- 🎟️ **券種で絞り込み** — 共通券 / 個店限定券
- ⭐ **お気に入り** — 店舗を保存（`localStorage` に永続化）、お気に入りのみ表示も可能
- 🔎 **似ているお店レコメンド** — カードを押すと、意味的に類似する店舗を表示（事前計算済み）
- 🗺️ **地図リンク** — 住所で Google マップを開く
- 📞 **電話発信** — 電話番号タップで発信（スマホ）

検索条件の変更は即座に反映され、検索ボタンを押す必要はありません（Enter キーでも検索可）。

---

## 設計方針

### 1. 最小構成・単一ファイルのフロントエンド
公開対象は `public/index.html` **1ファイルのみ**。HTML・CSS・JavaScript・データ（`STORES` 配列）をすべて1ファイルに埋め込んでいます。

- **理由**: ビルド工程・サーバーサイド処理・外部リクエストを一切不要にするため。`fetch` で外部 JSON を読む方式は `file://` で開くと CORS でブロックされるため、データを JS 内に直接埋め込む方式を採用。
- **効果**: ファイルをダブルクリックするだけでも動作し、静的ホスティングにそのまま載せられる。

### 2. データとフロントの分離
店舗データは Kintone（ToyoKumo kViewer）の公開ビューが正（マスター）。
`scraper/scrape.mjs` がそこから全件取得し、`public/index.html` 内の `STORES` 配列を**自動で書き換える**。

- 手作業でのデータ更新を排除し、元データの更新に追従できる。
- セレクトボックス（地域・カテゴリ）の選択肢はデータから動的生成するため、元データに新しい業種・地域が増えても**フロントの修正なしで追従**する。

### 3. ヘッドレスブラウザによるスクレイピング
kViewer は「順番待ち室（Waiting Room）」というアクセス制御を挟むため、単純な HTTP リクエストでは突破できない。
そこで Playwright（Chromium）で実ブラウザとして待ち室を通過し、内部 JSON API をページング取得する方式を採用。

- データ API: `/internal/public/api/view/{token}/records`（100件ずつ `?after=<cursor>` でページング）
- 取得項目: 店舗名・業種・使用可能な券種・店舗所在地住所・店舗電話番号・地域（表示項目から抽出）
- **サーバー負荷への配慮**: ページ取得の間に 1 秒の待機を入れている（`REQUEST_INTERVAL_MS`）。全件で約8リクエスト程度に収まる。

### 4. 似ているお店レコメンド（ベクトル化）
`scraper/recommend.mjs` が店舗情報をローカルで意味ベクトル化し、各店舗の類似店舗トップ N を**事前計算**して `index.html` の `SIMILAR` 配列に埋め込む。

- 埋め込みモデル: [transformers.js](https://github.com/xenova/transformers.js) の `Xenova/multilingual-e5-small`（多言語・384次元）。**ローカル実行のため API キー不要・追加コストなし**（初回のみモデルを自動ダウンロード ≈100MB）。
- ベクトル化対象テキスト: `店名 + 業種 + 地域`
- コサイン類似度でトップ N（既定6件）を算出し、`STORES` と同じ並び順のインデックス配列として保存。
- **ベクトル本体はページに載せず**、各店舗の類似店インデックスのみ埋め込むためページは軽量。フロントは事前計算済みの結果を表示するだけで、実行時の推論は不要。

---

## ディレクトリ構成

```
finding-ebinya/
├── public/
│   └── index.html        # 公開される唯一のファイル（Web ルート）。データ埋め込み済み
├── scraper/
│   ├── scrape.mjs        # データ更新スクリプト（Playwright）
│   ├── recommend.mjs     # 似ているお店を事前計算（transformers.js）
│   ├── stores-full.json  # 住所・電話を含む全項目データ（バックアップ）
│   ├── package.json
│   └── node_modules/     # playwright（公開対象外）
├── wrangler.toml         # Cloudflare Pages 設定（出力先 = public）
├── .gitignore
└── README.md
```

---

## データ構造

`public/index.html` 内の `STORES` 配列の各要素:

| フィールド | 説明 | 例 |
|---|---|---|
| `area` | 地域 | `"国分南"` |
| `shopName` | 店舗名 | `"国分寺そば"` |
| `category` | 業種 | `"飲食業"` |
| `couponType` | 使える券種（`共` / `個` / `共・個`） | `"共・個"` |
| `address` | 店舗所在地住所 | `"海老名市国分南1-8-35"` |
| `phone` | 店舗電話番号 | `"0462312261"` |

お気に入りは `地域|店舗名|業種` を一意キーとして `localStorage`（キー `ebina_favorites`）に保存。

`STORES` の隣に `const LAST_UPDATED`（データ取得日時, JST の ISO 文字列）も埋め込まれ、ページ上部に「◯年◯月◯日時点のデータ（全N件）」として表示される。スクレイパー実行時に自動更新される。

ページ上部の「GitHub / ご意見・修正報告」リンクは `index.html` 内の `GITHUB_URL` で設定（空にすると非表示）。掲載情報の誤り報告などを Issue で受け付ける用途。

---

## 運用コマンド

前提: Node.js（v22 で動作確認）、`npx` が利用可能なこと。

### ローカルで表示する
```bash
# public/index.html をブラウザで直接開くだけでも動作する。
# 簡易サーバーで確認する場合:
python3 -m http.server 8123 --directory public
# → http://localhost:8123
```

### データを更新する
Kintone の最新データを取得して `public/index.html` を書き換える。
```bash
cd scraper
npm install          # 初回のみ
npx playwright install chromium   # 初回のみ（Chromium 取得）
node scrape.mjs      # データ取得 → STORES / LAST_UPDATED を更新
node recommend.mjs   # 似ているお店を再計算 → SIMILAR を更新
```
`scrape.mjs` は全件取得して `public/index.html` の `STORES`・`LAST_UPDATED` を更新し、
住所・電話を含む全項目を `scraper/stores-full.json` に保存する。
`recommend.mjs` はそのデータを元に類似店舗を再計算して `SIMILAR` を更新する（データ更新のたびに実行する）。

### 公開（デプロイ）する
Cloudflare Pages に `public/` をアップロードする。
```bash
# 初回のみ: 認証とプロジェクト作成
npx wrangler login
npx wrangler pages project create finding-ebinya --production-branch=main

# デプロイ（更新のたびに実行）
npx wrangler pages deploy public --project-name=finding-ebinya --branch=main
```

### 更新〜再公開のまとめ
```bash
cd scraper && node scrape.mjs && node recommend.mjs && cd ..
npx wrangler pages deploy public --project-name=finding-ebinya --branch=main
```

---

## データ出典

- 取扱店舗データ: 海老名市「えび〜にゃ商品券」取扱店舗一覧（Kintone 公開ビュー）
- 掲載情報は元データの更新により変動します。最新の使用可能店舗は海老名市の公式情報をご確認ください。
