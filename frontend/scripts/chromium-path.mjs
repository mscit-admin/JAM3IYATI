// Locates a Playwright-installed Chromium (version folder names vary between machines).
import fs from 'node:fs';
export function chromiumPath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  try {
    for (const d of fs.readdirSync(root).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse()) {
      for (const sub of ['chrome-linux64', 'chrome-linux']) { const p = `${root}/${d}/${sub}/chrome`; if (fs.existsSync(p)) return p; }
    }
  } catch { /* fall through */ }
  return undefined;
}
