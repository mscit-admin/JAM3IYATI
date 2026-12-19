import fs from 'node:fs';
import { createRequire } from 'node:module';
import { config } from '../config.js';
import { AppError } from './errors.js';

const require = createRequire(import.meta.url);
let fontCss: string | null = null;

/** Embeds the Cairo Arabic font so PDFs render identically regardless of host fonts. */
function arabicFontCss() {
  if (fontCss) return fontCss;
  const faces: string[] = [];
  for (const w of [400, 700]) {
    for (const subset of ['arabic', 'latin']) {
      const file = require.resolve(`@fontsource/cairo/files/cairo-${subset}-${w}-normal.woff2`);
      faces.push(`@font-face{font-family:'Cairo';font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(file).toString('base64')}) format('woff2');}`);
    }
  }
  fontCss = faces.join('\n');
  return fontCss;
}

export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function htmlDocument(title: string, body: string) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
${arabicFontCss()}
*{box-sizing:border-box} body{font-family:'Cairo',sans-serif;color:#0f172a;margin:0;padding:24px;font-size:12px}
h1{font-size:20px;margin:0 0 4px} .muted{color:#64748b} .brand{color:#0f766e;font-weight:700}
header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #0f766e;padding-bottom:12px;margin-bottom:16px}
table{width:100%;border-collapse:collapse;margin-top:8px} th,td{border:1px solid #e2e8f0;padding:6px 8px;text-align:right}
th{background:#f1f5f9;font-weight:700} tr:nth-child(even) td{background:#fafafa} .num{direction:ltr;text-align:left;font-variant-numeric:tabular-nums}
.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:12px 0} .card{border:1px solid #e2e8f0;border-radius:8px;padding:8px}
.card b{display:block;font-size:14px} footer{margin-top:24px;font-size:10px;color:#94a3b8;text-align:center}
</style></head><body>${body}</body></html>`;
}

/** Any Chromium installed by Playwright under PLAYWRIGHT_BROWSERS_PATH (version folders vary), newest first. */
function playwrightChromiums(): string[] {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  try {
    return fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
      .flatMap((d) => [`${root}/${d}/chrome-linux64/chrome`, `${root}/${d}/chrome-linux/chrome`]);
  } catch { return []; }
}

export async function renderPdf(html: string): Promise<Buffer> {
  const exe = config.chromiumPath || [...playwrightChromiums(), '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
  if (!exe) throw new AppError(503, 'PDF_UNAVAILABLE', 'خدمة إنشاء ملفات PDF غير مهيأة على الخادم (CHROMIUM_PATH)');
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    // No network access from the renderer: all assets are inline.
    await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
    await page.setContent(html, { waitUntil: 'load' });
    return await page.pdf({ format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' } });
  } finally {
    await browser.close();
  }
}
