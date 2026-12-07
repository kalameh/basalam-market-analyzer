const $ = (id) => document.getElementById(id);

const PERSIAN_STOPWORDS = new Set([
  'و', 'در', 'به', 'از', 'که', 'این', 'است', 'را', 'با', 'های', 'برای', 'آن', 'یک',
  'شود', 'شده', 'خود', 'ها', 'می', 'تا', 'کند', 'بر', 'بود', 'گفت', 'نیز', 'وی',
  'هم', 'کنند', 'دارد', 'ما', 'کرد', 'یا', 'اما', 'باید', 'هر', 'شد', 'نیست',
  'تومان', 'ریال', 'خرید', 'فروش', 'قیمت', 'ارسال', 'رایگان', 'باسلام', 'غرفه',
  'عدد', 'بسته', 'مدل', 'طرح', 'رنگ', 'سایز', 'کد', 'نوع', 'فوق', 'العاده', 'عالی'
]);

let state = {
  products: [],
  ngramSize: 1,
  topKeywords: []
};

function setStatus(msg) {
  $('statusBar').textContent = msg;
}

function toFaNum(num) {
  if (num === null || num === undefined || Number.isNaN(num)) return '—';
  return Number(num).toLocaleString('fa-IR');
}

// هر مقداری که از صفحه یا شبکه می‌آید قبل از رفتن داخل innerHTML باید از
// اینجا رد شود تا متن صفحه نتواند در پاپ‌آپ افزونه مارک‌آپ تزریق کند.
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizePersian(str = '') {
  return String(str)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/\u200c/g, ' ')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// تابعی که روی تب فعال باسلام اجرا می‌شود و کارت‌های محصول را استخراج می‌کند
function scrapeBasalamPage() {
  const toEnDigits = (s) =>
    String(s || '')
      .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
      .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
      // جداکننده اعشار عربی (٫) به نقطه تبدیل می‌شود تا امتیازهایی مثل ۴٫۸ خوانده شوند
      .replace(/٫/g, '.');

  const links = Array.from(document.querySelectorAll('a[href*="/product/"]'));
  const seenUrls = new Set();
  const products = [];

  for (const a of links) {
    const href = a.href;
    if (!href || seenUrls.has(href)) continue;

    // بالا رفتن تا کارت محصول
    let card = a;
    for (let i = 0; i < 4; i++) {
      if (card.parentElement && card.parentElement.innerText.length < 450) {
        card = card.parentElement;
      } else {
        break;
      }
    }

    const rawText = (card.innerText || '').trim();
    if (rawText.length < 10) continue;

    // استخراج عنوان
    const titleEl =
      card.querySelector('h2, h3, h4, [class*="title"], [class*="name"]') || a;
    let title = (titleEl.innerText || a.getAttribute('title') || '').trim();
    title = title.split('\n')[0].trim();
    if (!title || title.length < 3) continue;

    // استخراج قیمت (تومان) — خط‌به‌خط: خطی «کاندید قیمت» است که «تومان» و یک
    // عدد در بازه معتبر داشته باشد و خط قسط/ماهانه/ارسال نباشد. آخرین خط کاندید
    // برنده است (قیمت قبلی خط‌خورده اول می‌آید و قیمت نهایی بعد از آن).
    const PRICE_EXCLUDED_WORDS = ['قسط', 'ماهانه', 'ارسال'];
    const lastValidNumber = (text) => {
      const nums = text.match(/\b(\d{4,9})\b/g) || [];
      const valid = nums
        .map((n) => parseInt(n, 10))
        .filter((n) => n >= 1000 && n <= 500000000);
      return valid.length ? valid[valid.length - 1] : 0;
    };
    const enText = toEnDigits(rawText).replace(/,/g, '').replace(/٬/g, '');
    const enLines = enText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    let price = 0;
    for (const line of enLines) {
      if (!line.includes('تومان')) continue;
      if (PRICE_EXCLUDED_WORDS.some((w) => line.includes(w))) continue;
      const n = lastValidNumber(line);
      if (n) price = n;
    }
    if (!price) {
      // بازگشتی: قاعدهٔ قبلی (آخرین عدد کل کارت)، ولی روی متنی که خطوط
      // قسط و ارسال از آن حذف شده‌اند تا مبلغ قسط قیمت خوانده نشود.
      const cleanedText = enLines
        .filter((l) => !PRICE_EXCLUDED_WORDS.some((w) => l.includes(w)))
        .join(' ');
      price = lastValidNumber(cleanedText);
    }

    // استخراج امتیاز (مثلاً 4.8)
    const ratingMatch = enText.match(/\b([1-5]\.[0-9])\b/);
    const rating = ratingMatch ? parseFloat(ratingMatch[1]) : null;

    // تشخیص ارسال رایگان
    const freeShipping = rawText.includes('ارسال رایگان');

    // استخراج نام غرفه
    let vendor = 'نامشخص';
    const vendorLink = card.querySelector('a[href*="/vendor/"], [class*="vendor"]');
    if (vendorLink && vendorLink.innerText.trim()) {
      vendor = vendorLink.innerText.trim().split('\n')[0];
    } else {
      const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);
      const vLine = lines.find((l) => l.includes('غرفه'));
      if (vLine) vendor = vLine.replace('غرفه', '').trim() || 'نامشخص';
    }

    seenUrls.add(href);
    products.push({ title, price, rating, freeShipping, vendor, url: href });
  }

  return {
    pageTitle: document.title,
    url: location.href,
    products
  };
}

function computeNgrams(products, n = 1) {
  const counts = new Map();
  const total = products.length || 1;

  for (const p of products) {
    const words = normalizePersian(p.title)
      .split(' ')
      .filter((w) => w.length > 1 && !PERSIAN_STOPWORDS.has(w) && !/^\d+$/.test(w));

    const uniqueInTitle = new Set();
    for (let i = 0; i <= words.length - n; i++) {
      const gram = words.slice(i, i + n).join(' ');
      uniqueInTitle.add(gram);
    }
    for (const gram of uniqueInTitle) {
      counts.set(gram, (counts.get(gram) || 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([term, count]) => ({
      term,
      count,
      percent: Math.round((count / total) * 100)
    }))
    .filter((item) => item.count >= 2 || products.length < 8)
    .sort((a, b) => b.count - a.count)
    .slice(0, 30);
}

function renderOverview() {
  const prods = state.products;
  $('prodCountTab').textContent = toFaNum(prods.length);
  $('kpiCount').textContent = toFaNum(prods.length) + ' کالا';

  if (prods.length === 0) return;

  const prices = prods.map((p) => p.price).filter((p) => p > 0).sort((a, b) => a - b);
  if (prices.length > 0) {
    const avg = Math.round(prices.reduce((a, b) => a + b, 0) / prices.length);
    const mid = Math.floor(prices.length / 2);
    const median = prices.length % 2 ? prices[mid] : Math.round((prices[mid - 1] + prices[mid]) / 2);

    $('kpiAvg').textContent = toFaNum(avg) + ' تومان';
    $('kpiMedian').textContent = toFaNum(median) + ' تومان';
    $('priceRangeMeta').textContent = `${toFaNum(prices[0])} تا ${toFaNum(prices[prices.length - 1])}`;

    // نمودار توزیع قیمت در ۴ بازه
    const min = prices[0];
    const max = prices[prices.length - 1];
    const step = Math.max(1, Math.ceil((max - min) / 4));
    const buckets = [0, 1, 2, 3].map((i) => ({
      from: min + i * step,
      to: min + (i + 1) * step,
      count: 0
    }));
    for (const pr of prices) {
      const idx = Math.min(3, Math.floor((pr - min) / step));
      buckets[idx].count++;
    }
    const maxBucket = Math.max(...buckets.map((b) => b.count), 1);
    $('priceChart').innerHTML = buckets
      .map((b) => {
        const w = Math.round((b.count / maxBucket) * 100);
        const label = `${Math.round(b.from / 1000)} تا ${Math.round(b.to / 1000)} هزار`;
        return `<div class="bar-row">
          <span>${label}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${w}%"></div></div>
          <span>${toFaNum(b.count)}</span>
        </div>`;
      })
      .join('');
  }

  const freeCount = prods.filter((p) => p.freeShipping).length;
  $('kpiFreeShip').textContent = toFaNum(Math.round((freeCount / prods.length) * 100)) + '٪';

  // غرفه‌های مسلط
  const vendorMap = new Map();
  for (const p of prods) {
    if (p.vendor && p.vendor !== 'نامشخص') {
      vendorMap.set(p.vendor, (vendorMap.get(p.vendor) || 0) + 1);
    }
  }
  const topVendors = Array.from(vendorMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  $('vendorsList').innerHTML = topVendors.length
    ? topVendors
        .map(
          ([name, cnt]) =>
            `<div class="list-row"><span>${escapeHtml(name)}</span><strong>${toFaNum(cnt)} محصول</strong></div>`
        )
        .join('')
    : '<p class="empty">نام غرفه‌ها در این نما قابل تشخیص نبود.</p>';
}

function renderKeywords() {
  const list = computeNgrams(state.products, state.ngramSize);
  state.topKeywords = computeNgrams(state.products, 1).slice(0, 20);

  if (!list.length) {
    $('keywordsList').innerHTML = '<p class="empty">کلمه پرتکراری یافت نشد.</p>';
    return;
  }

  $('keywordsList').innerHTML = list
    .map(
      (k) => `<span class="tag clickable" data-term="${escapeHtml(k.term)}">
        ${escapeHtml(k.term)} <span class="tag-count">${toFaNum(k.percent)}٪</span>
      </span>`
    )
    .join('');

  $('keywordsList').querySelectorAll('.tag').forEach((el) => {
    el.addEventListener('click', () => {
      navigator.clipboard.writeText(el.dataset.term);
      setStatus(`عبارت «${el.dataset.term}» کپی شد.`);
    });
  });

  renderGapAnalysis();
}

function renderGapAnalysis() {
  const userTitle = $('userTitleInput').value.trim();
  const normTitle = normalizePersian(userTitle);
  const len = userTitle.length;
  $('titleLenMeta').textContent = `طول عنوان: ${toFaNum(len)} کاراکتر (ایده‌آل: ۳۵ تا ۷۵)`;

  if (!state.topKeywords.length) return;

  const matched = [];
  const missing = [];

  for (const kw of state.topKeywords) {
    if (normTitle.includes(kw.term)) {
      matched.push(kw);
    } else {
      missing.push(kw);
    }
  }

  // محاسبه امتیاز عنوان (از ۱۰۰)
  const kwScore = Math.min(70, Math.round((matched.length / Math.min(8, state.topKeywords.length)) * 70));
  const lenScore = len >= 35 && len <= 75 ? 30 : len >= 20 ? 18 : len > 0 ? 8 : 0;
  $('titleScoreBadge').textContent = `امتیاز: ${toFaNum(kwScore + lenScore)} از ۱۰۰`;

  $('missingKeywords').innerHTML = missing.length
    ? missing
        .slice(0, 14)
        .map(
          (k) => `<span class="tag missing clickable" data-term="${escapeHtml(k.term)}">+ ${escapeHtml(k.term)}</span>`
        )
        .join('')
    : '<p class="empty">عالی! تمام کلمات کلیدی اصلی در عنوان شما هست.</p>';

  $('matchedKeywords').innerHTML = matched.length
    ? matched.map((k) => `<span class="tag matched">✓ ${escapeHtml(k.term)}</span>`).join('')
    : '<p class="empty">هنوز کلمه کلیدی مشترکی وارد نشده است.</p>';

  $('missingKeywords').querySelectorAll('.tag').forEach((el) => {
    el.addEventListener('click', () => {
      const cur = $('userTitleInput').value.trim();
      $('userTitleInput').value = cur ? `${cur} ${el.dataset.term}` : el.dataset.term;
      renderGapAnalysis();
    });
  });
}

function renderProducts() {
  const q = normalizePersian($('productSearch').value);
  const onlyFree = $('filterFreeShip').checked;

  const filtered = state.products.filter((p) => {
    if (onlyFree && !p.freeShipping) return false;
    if (q && !normalizePersian(p.title + ' ' + p.vendor).includes(q)) return false;
    return true;
  });

  if (!filtered.length) {
    $('productsList').innerHTML = '<p class="empty">محصولی با این فیلتر یافت نشد.</p>';
    return;
  }

  $('productsList').innerHTML = filtered
    .map(
      (p) => `<div class="prod-item">
        <a class="prod-title" href="${escapeHtml(p.url)}" target="_blank">${escapeHtml(p.title)}</a>
        <div class="prod-meta">
          <span>${p.price ? toFaNum(p.price) + ' تومان' : 'قیمت نامشخص'} ${p.rating ? '• ★ ' + toFaNum(p.rating) : ''}</span>
          ${p.freeShipping ? '<span class="badge-free">ارسال رایگان</span>' : `<span>${escapeHtml(p.vendor)}</span>`}
        </div>
      </div>`
    )
    .join('');
}

// استخراج عبارت‌های پرتکرار شامل یک کلمه پایه، فقط از عنوان محصولاتِ همین
// صفحهٔ اسکن‌شده (کاملاً محلی؛ باسلام API عمومیِ تکمیل خودکار ندارد).
function mineLocalPhrases() {
  const seed = normalizePersian($('suggestInput').value.trim());
  $('suggestResults').innerHTML = '';

  if (!seed) {
    $('suggestStatus').textContent = 'ابتدا یک کلمه پایه بنویسید.';
    return;
  }
  if (!state.products.length) {
    $('suggestStatus').textContent = 'هنوز صفحه‌ای اسکن نشده است؛ اول یک صفحهٔ باسلام را اسکن کنید.';
    return;
  }

  const phrases = [...computeNgrams(state.products, 2), ...computeNgrams(state.products, 3)]
    .filter((g) => g.term.includes(seed))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  if (phrases.length > 0) {
    $('suggestStatus').textContent = `${toFaNum(phrases.length)} عبارت پرتکرار شامل «${seed}» پیدا شد (برای کپی کلیک کنید):`;
    $('suggestResults').innerHTML = phrases
      .map(
        (g) => `<span class="tag clickable" data-term="${escapeHtml(g.term)}">${escapeHtml(g.term)} <span class="tag-count">${toFaNum(g.count)}</span></span>`
      )
      .join('');
    $('suggestResults').querySelectorAll('.tag').forEach((el) => {
      el.addEventListener('click', () => {
        navigator.clipboard.writeText(el.dataset.term);
        setStatus(`عبارت «${el.dataset.term}» کپی شد.`);
      });
    });
  } else {
    $('suggestStatus').textContent = 'عبارت پرتکراری شامل این کلمه در عنوان‌های اسکن‌شده پیدا نشد.';
  }
}

function exportCsv() {
  if (!state.products.length) return;
  const headers = ['عنوان محصول', 'قیمت (تومان)', 'امتیاز', 'ارسال رایگان', 'غرفه', 'لینک'];
  const rows = state.products.map((p) => [
    `"${(p.title || '').replace(/"/g, '""')}"`,
    p.price || '',
    p.rating || '',
    p.freeShipping ? 'بله' : 'خیر',
    `"${(p.vendor || '').replace(/"/g, '""')}"`,
    p.url
  ]);
  const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'basalam-market-analysis.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function runScan() {
  try {
    setStatus('در حال اسکن محصولات صفحه باسلام...');
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab.url || !tab.url.includes('basalam.com')) {
      setStatus('لطفاً ابتدا یک صفحه از سایت basalam.com را باز کنید.');
      return;
    }

    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scrapeBasalamPage
    });

    const data = res[0]?.result;
    if (!data || !data.products || data.products.length === 0) {
      setStatus('محصولی در این صفحه پیدا نشد. کمی صفحه را اسکرول کنید و دوباره بزنید.');
      return;
    }

    state.products = data.products;
    setStatus(`${toFaNum(data.products.length)} محصول با موفقیت تحلیل شد.`);
    renderOverview();
    renderKeywords();
    renderProducts();
  } catch (err) {
    setStatus('خطا در اسکن صفحه: ' + err.message);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const { darkTheme } = await chrome.storage.local.get('darkTheme');
  if (darkTheme) document.body.classList.add('dark');

  $('themeToggle').addEventListener('click', async () => {
    document.body.classList.toggle('dark');
    await chrome.storage.local.set({ darkTheme: document.body.classList.contains('dark') });
  });

  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $('tab-' + btn.dataset.tab).classList.add('active');
    });
  });

  document.querySelectorAll('.pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      state.ngramSize = Number(pill.dataset.ngram);
      renderKeywords();
    });
  });

  $('scanBtn').addEventListener('click', runScan);
  $('suggestBtn').addEventListener('click', mineLocalPhrases);
  $('userTitleInput').addEventListener('input', renderGapAnalysis);
  $('productSearch').addEventListener('input', renderProducts);
  $('filterFreeShip').addEventListener('change', renderProducts);
  $('exportCsvBtn').addEventListener('click', exportCsv);

  $('copyKeywordsBtn').addEventListener('click', () => {
    const list = computeNgrams(state.products, state.ngramSize).map((k) => k.term).join('، ');
    if (list) {
      navigator.clipboard.writeText(list);
      setStatus('لیست کلمات کلیدی کپی شد.');
    }
  });

  $('copyUserTitleBtn').addEventListener('click', () => {
    const val = $('userTitleInput').value.trim();
    if (val) {
      navigator.clipboard.writeText(val);
      setStatus('عنوان محصول کپی شد.');
    }
  });

  // اسکن خودکار در صورت باز بودن باسلام
  runScan();
});
