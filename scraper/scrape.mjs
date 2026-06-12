// 海老名市 えび〜にゃ商品券 取扱店舗データ スクレイパー
// kViewer(ToyoKumo)の公開ビューからJSON APIで全件取得し、
// ../index.html の STORES と ./stores-full.json を更新する。
//
// 使い方:  node scrape.mjs
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dir = dirname(fileURLToPath(import.meta.url));
const TOKEN = '0000043273c1682f7ea36822bd797a327ce65e77505c8121579146eb5c33bb6a';
const SUBDOMAIN = 'b578b508';
const BASE = `https://${SUBDOMAIN}.viewer.kintoneapp.com`;
const URL = `${BASE}/public/${TOKEN}`;
const API = `${BASE}/internal/public/api/view/${TOKEN}/records`;
const PAGE_SIZE = 100;
const REQUEST_INTERVAL_MS = 1000; // サーバー負荷軽減のためリクエスト間隔を空ける

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// kViewerの券種表記 → フロントが使う共/個/共・個 へ正規化
function normalizeCoupon(value) {
  const hasCommon = value.includes('共通');
  const hasLimited = value.includes('個店');
  if (hasCommon && hasLimited) return '共・個';
  if (hasLimited) return '個';
  return '共'; // 既定は共通券
}

// 表示項目 "地域 ／ 店舗名　【券種】" から地域を取り出す
function extractArea(displayValue, shopName) {
  if (displayValue && displayValue.includes('／')) {
    return displayValue.split('／')[0].trim();
  }
  return '';
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  console.log('ページを開いて待ち室を通過中...');
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForURL(/\/public\//, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(4000);

  // ブラウザコンテキスト内でAPIをページングしながら全件取得
  const fetchPage = (after) => page.evaluate(async ({ api, after }) => {
    const url = after > 0 ? `${api}?after=${after}` : api;
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    return await r.json();
  }, { api: API, after });

  const all = [];
  let after = 0;
  let total = null;
  while (true) {
    const data = await fetchPage(after);
    total = data.totalCount;
    all.push(...data.records);
    process.stdout.write(`\r取得: ${all.length}/${total}件`);
    if (!data.hasNextPage) break;
    after = data.endCursor;
    await sleep(REQUEST_INTERVAL_MS); // 次ページ取得まで1秒待機
  }
  console.log('');
  await browser.close();

  // レコードを整形
  const getV = (rec, code) => (rec[code] && rec[code].value != null ? rec[code].value : '');
  const full = all.map((rec) => {
    const shopName = getV(rec, '店舗名');
    const display = getV(rec, '表示項目');
    const building = getV(rec, '建物名');
    const address = getV(rec, '店舗所在地住所');
    return {
      area: extractArea(display, shopName),
      shopName,
      category: getV(rec, '業種'),
      couponType: normalizeCoupon(getV(rec, '使用可能な券種')),
      address: building ? `${address} ${building}` : address,
      phone: getV(rec, '店舗電話番号'),
      id: getV(rec, '$id'),
    };
  }).filter((s) => s.shopName);

  // 並び順: 地域→店舗名
  full.sort((a, b) => a.area.localeCompare(b.area, 'ja') || a.shopName.localeCompare(b.shopName, 'ja'));

  // フロント用スキーマ（住所・電話を含む）
  const stores = full.map(({ area, shopName, category, couponType, address, phone }) => ({ area, shopName, category, couponType, address, phone }));

  // 1) 全項目（住所・電話含む）をバックアップ保存
  writeFileSync(join(__dir, 'stores-full.json'), JSON.stringify(full, null, 2));

  // 2) index.html の STORES 行と LAST_UPDATED 行を差し替え
  const htmlPath = join(__dir, '..', 'public', 'index.html');
  const html = readFileSync(htmlPath, 'utf-8');
  const lines = html.split('\n');
  const idx = lines.findIndex((l) => l.trimStart().startsWith('const STORES ='));
  if (idx === -1) throw new Error('index.html に const STORES の行が見つかりません');
  const indent = lines[idx].match(/^\s*/)[0];
  lines[idx] = `${indent}const STORES = ${JSON.stringify(stores)};`;

  // 取得時刻（JST）を ISO 形式で記録
  const nowJst = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().replace('Z', '+09:00');
  const luIdx = lines.findIndex((l) => l.trimStart().startsWith('const LAST_UPDATED ='));
  if (luIdx !== -1) {
    lines[luIdx] = `${indent}const LAST_UPDATED = ${JSON.stringify(nowJst)};`;
  } else {
    // 行が無ければ STORES の直後に挿入
    lines.splice(idx + 1, 0, `${indent}const LAST_UPDATED = ${JSON.stringify(nowJst)};`);
  }
  writeFileSync(htmlPath, lines.join('\n'));

  // サマリ
  const areas = [...new Set(stores.map((s) => s.area))];
  console.log(`\n✅ 更新完了`);
  console.log(`   店舗数: ${stores.length}件 / 地域数: ${areas.length}`);
  console.log(`   index.html を更新、scraper/stores-full.json に住所・電話付き全項目を保存`);
}

main().catch((e) => {
  console.error('エラー:', e);
  process.exit(1);
});
