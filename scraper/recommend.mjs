// 店舗情報をベクトル化し、各店舗に似ている店舗トップNを事前計算する。
// transformers.js（多言語埋め込みモデル）をローカル実行（APIキー不要・追加コストなし）。
// 結果は public/index.html の `const SIMILAR = ...;` 行に埋め込む。
//
// 使い方:  node recommend.mjs
//   ※ scrape.mjs の後に実行する（STORES と stores-full.json が最新である前提）
import { pipeline } from '@xenova/transformers';
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dir = dirname(fileURLToPath(import.meta.url));
const TOP_K = 6;                       // 各店舗あたりの類似店舗数
const MODEL = 'Xenova/multilingual-e5-small'; // 多言語対応の軽量埋め込みモデル(384次元)

// index.html の STORES を読み出す（フロントと同じ順序を保つため）
const htmlPath = join(__dir, '..', 'public', 'index.html');
const html = readFileSync(htmlPath, 'utf-8');
const m = html.match(/const STORES = (\[[\s\S]*?\]);/);
if (!m) throw new Error('index.html に const STORES が見つかりません');
const stores = JSON.parse(m[1]);
console.log(`対象店舗数: ${stores.length}`);

// 各店舗を1つのテキストに（店名・業種・地域を意味の手がかりに）
// e5 系は "passage: " 接頭辞を付けるのが推奨
const texts = stores.map(
  (s) => `passage: ${s.shopName}。業種:${s.category}。地域:${s.area}`
);

console.log(`モデル読込中: ${MODEL}（初回はダウンロードに時間がかかります）...`);
const extractor = await pipeline('feature-extraction', MODEL);

// 埋め込み生成（mean pooling + 正規化済みベクトルを得る）
console.log('ベクトル化中...');
const vectors = [];
for (let i = 0; i < texts.length; i++) {
  const out = await extractor(texts[i], { pooling: 'mean', normalize: true });
  vectors.push(Array.from(out.data));
  if ((i + 1) % 100 === 0 || i + 1 === texts.length) {
    process.stdout.write(`\r  ${i + 1}/${texts.length}`);
  }
}
console.log('');

// コサイン類似度（正規化済みなので内積でOK）→ 各店舗のトップK
function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

console.log('類似度計算中...');
const similar = vectors.map((vi, i) => {
  const scores = [];
  for (let j = 0; j < vectors.length; j++) {
    if (i === j) continue;
    if (stores[j].category !== stores[i].category) continue; // 業種が一致する店舗のみ
    scores.push([j, dot(vi, vectors[j])]);
  }
  scores.sort((a, b) => b[1] - a[1]);
  return scores.slice(0, TOP_K).map(([j]) => j);
});

// index.html へ SIMILAR を埋め込む（STORES と同じインデックス体系）
const lines = html.split('\n');
const storesIdx = lines.findIndex((l) => l.trimStart().startsWith('const STORES ='));
const indent = lines[storesIdx].match(/^\s*/)[0];
const simLine = `${indent}const SIMILAR = ${JSON.stringify(similar)};`;
const simIdx = lines.findIndex((l) => l.trimStart().startsWith('const SIMILAR ='));
if (simIdx !== -1) {
  lines[simIdx] = simLine;
} else {
  lines.splice(storesIdx + 1, 0, simLine); // STORES の直後に挿入
}
writeFileSync(htmlPath, lines.join('\n'));

console.log(`\n✅ レコメンド生成完了`);
console.log(`   ${stores.length}店舗 × 上位${TOP_K}件の類似店舗を index.html(SIMILAR) に埋め込み`);
