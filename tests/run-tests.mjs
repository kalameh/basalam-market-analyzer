// Test harness for basalam-market-analyzer v1.1.0.
// Part 1: the injected scraper against tests/fixture.html (known ground truth).
// Part 2: pure logic (normalize + n-grams) in Node.
// Part 3: the full popup flow over local HTTP with a stubbed chrome.* API.
// Run: node tests/run-tests.mjs   (fixture: python3 tests/make-fixture.py)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(
  process.env.HOME + '/workspace/tools/html-video/packages/adapter-hyperframes/node_modules/playwright/index.mjs'
);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(HERE, '..');
let pass = 0, total = 0;
const check = (name, ok, extra = '') => {
  total++; if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  [' + extra + ']' : ''}`);
};

// ---------- Part 1: scraper vs fixture ground truth
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.goto('file://' + path.join(HERE, 'fixture.html'));
const popupSrc = fs.readFileSync(path.join(EXT, 'popup.js'), 'utf8');
const scraperSrc = popupSrc.slice(
  popupSrc.indexOf('function scrapeBasalamPage()'),
  popupSrc.indexOf('\nfunction computeNgrams')
);
const scraped = await page.evaluate(
  (src) => eval('(' + src.replace(/^function scrapeBasalamPage/, 'function') + ')')(),
  scraperSrc
);
const prods = scraped.products || [];
check('scraper finds all 8 fixture products', prods.length === 8, `got ${prods.length}`);
const byId = {};
for (const p of prods) byId[p.url.split('/').pop()] = p;
check('P201 price exact', byId['201']?.price === 2450000, String(byId['201']?.price));
check('P201 rating with U+066B decimal separator parses (4.8)', byId['201']?.rating === 4.8, String(byId['201']?.rating));
check('P202 discounted card: final price wins over old price', byId['202']?.price === 2880000, String(byId['202']?.price));
check('P202 free shipping flag', byId['202']?.freeShipping === true);
check('P203 installment line no longer read as price (4750000, not 1187500)', byId['203']?.price === 4750000, String(byId['203']?.price));
check('P203 rating with dot separator still parses (4.5)', byId['203']?.rating === 4.5, String(byId['203']?.rating));
check('P204 price exact', byId['204']?.price === 950000, String(byId['204']?.price));
check('P204 title keeps literal <b> as page text', (byId['204']?.title || '').includes('<b>'), byId['204']?.title);
check('vendors identified (neutral names)', ['201', '203'].every((id) => (byId[id]?.vendor || '').includes('نمونه')) && (byId['205']?.vendor || '').includes('مهر'), byId['201']?.vendor);

// ---------- Part 2: pure logic in Node
const vm = await import('node:vm');
const sandbox = {
  console,
  navigator: { clipboard: { writeText: async () => {} } },
  document: { addEventListener: () => {}, getElementById: () => null, querySelectorAll: () => [] },
  chrome: { storage: { local: { get: async () => ({}), set: async () => {} } }, tabs: { query: async () => [] }, scripting: {} },
  URL, Blob
};
vm.createContext(sandbox);
vm.runInContext(popupSrc.replace(/document\.addEventListener\('DOMContentLoaded'[\s\S]*$/, ''), sandbox);
const grams = sandbox.computeNgrams(prods, 1);
const oilGram = grams.find((g) => g.term === 'روغن');
check('n-gram: «روغن» in 6/8 titles = 75%', !!oilGram && oilGram.percent === 75, JSON.stringify(grams.slice(0, 3)));
check('normalize: ZWNJ + Arabic ي/ك', sandbox.normalizePersian('مي‌شود كتاب') === 'می شود کتاب', sandbox.normalizePersian('مي‌شود كتاب'));
check('escapeHtml escapes all five metacharacters', sandbox.escapeHtml('<a href="x">&\'') === '&lt;a href=&quot;x&quot;&gt;&amp;&#39;', sandbox.escapeHtml('<a href="x">&\''));

// ---------- Part 3: full popup flow with a stubbed chrome.*
const server = http.createServer((req, res) => {
  const file = req.url === '/' ? '/popup.html' : req.url;
  const fp = path.join(EXT, file);
  if (!fs.existsSync(fp) || !fp.startsWith(EXT)) { res.writeHead(404); return res.end(); }
  const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
  res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
  res.end(fs.readFileSync(fp));
});
await new Promise((r) => server.listen(8937, r));

async function openPopup(fixtureProducts) {
  const pop = await browser.newPage();
  const errs = [];
  pop.on('pageerror', (e) => errs.push(e.message));
  await pop.addInitScript((products) => {
    window.chrome = {
      storage: { local: { get: async () => ({}), set: async () => {} } },
      tabs: { query: async () => [{ id: 1, url: 'https://basalam.com/s?q=test' }] },
      scripting: { executeScript: async () => [{ result: { pageTitle: 'fixture', url: 'https://basalam.com/s', products } }] },
    };
  }, fixtureProducts);
  await pop.goto('http://127.0.0.1:8937/popup.html');
  await pop.waitForTimeout(900);
  return { pop, errs };
}

const { pop, errs: popErrors } = await openPopup(prods);
const status = await pop.locator('#statusBar').textContent();
check('popup auto-scan consumes scraper output', /محصول/.test(status || ''), (status || '').trim());
const kpiCount = await pop.locator('#kpiCount').textContent();
check('overview KPI count = 8 کالا', (kpiCount || '').includes('۸'), (kpiCount || '').trim());
const kpiMedian = await pop.locator('#kpiMedian').textContent();
check('median uses fixed prices (۱٬۳۸۵٬۰۰۰ تومان)', (kpiMedian || '').includes('۱٬۳۸۵٬۰۰۰'), (kpiMedian || '').trim());

await pop.click('.tab[data-tab="keywords"]');
await pop.waitForTimeout(200);
const kwText = await pop.locator('#keywordsList').textContent();
check('keywords tab shows روغن', (kwText || '').includes('روغن'));

// Phrase miner (replaces the dead auto-suggest)
await pop.fill('#suggestInput', 'روغن');
await pop.click('#suggestBtn');
await pop.waitForTimeout(250);
const suggestText = await pop.locator('#suggestResults').textContent();
check('phrase miner lists phrases containing «روغن» (e.g. «روغن موتور»)', (suggestText || '').includes('روغن موتور'), (suggestText || '').trim().slice(0, 80));
const suggestStatus = await pop.locator('#suggestStatus').textContent();
check('phrase miner status reports matches', /عبارت پرتکرار/.test(suggestStatus || ''), (suggestStatus || '').trim());

await pop.click('.tab[data-tab="gap"]');
await pop.fill('#userTitleInput', 'روغن موتور نمونه چهار لیتری با کیفیت و گارانتی معتبر برای خودروهای سواری');
await pop.waitForTimeout(250);
const score = await pop.locator('#titleScoreBadge').textContent();
check('gap analysis scores the title', /امتیاز/.test(score || '') && !/—/.test(score || ''), (score || '').trim());

await pop.click('.tab[data-tab="products"]');
await pop.waitForTimeout(200);
check('products tab lists 8 items', (await pop.locator('.prod-item').count()) === 8);
const injectedB = await pop.locator('#productsList b').count();
check('XSS: literal <b> in a title renders as text, no <b> element injected', injectedB === 0, `${injectedB} <b> elements`);
const listText = await pop.locator('#productsList').textContent();
check('XSS: the literal text "<b>" is visible as text', (listText || '').includes('<b>'));

const [dl] = await Promise.all([pop.waitForEvent('download', { timeout: 4000 }).catch(() => null), pop.click('#exportCsvBtn')]);
let csvOk = false;
if (dl) {
  const p = '/tmp/basalam-analyzer-test.csv';
  await dl.saveAs(p);
  const csv = fs.readFileSync(p, 'utf8');
  csvOk = csv.charCodeAt(0) === 0xFEFF && csv.includes('روغن موتور نمونه');
}
check('CSV export downloads with BOM + Persian rows', csvOk);
check('popup zero page errors', popErrors.length === 0, popErrors.join(' | ').slice(0, 200));
await pop.close();

// Phrase miner before any scan: must ask for a scan first
const { pop: pop2 } = await openPopup([]);
await pop2.click('.tab[data-tab="keywords"]');
await pop2.fill('#suggestInput', 'روغن');
await pop2.click('#suggestBtn');
await pop2.waitForTimeout(200);
const noScanStatus = await pop2.locator('#suggestStatus').textContent();
check('phrase miner with no scan data asks to scan first', /اسکن/.test(noScanStatus || ''), (noScanStatus || '').trim());
await pop2.close();

await browser.close();
server.close();
console.log(`\n${pass}/${total} passed`);
