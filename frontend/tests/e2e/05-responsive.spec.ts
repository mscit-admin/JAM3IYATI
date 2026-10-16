import { test, expect } from '@playwright/test';
import { authFile, expectNoHorizontalOverflow, friendsAssociation, apiJson } from './helpers';

// Width checks run once (pixel-7 project) to stay within the backend rate limits.
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'pixel-7', 'runs once'); });

for (const width of [360, 390, 412]) {
  test.describe(`no horizontal overflow at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test('public pages', async ({ page }) => {
      for (const p of ['/', '/login', '/register', '/forgot']) {
        await page.goto(p);
        await expect(page.locator('main')).toBeVisible();
        await expectNoHorizontalOverflow(page);
      }
    });

    test.describe('member', () => {
      test.use({ storageState: authFile('member') });
      test('key member pages', async ({ page }) => {
        const a = await friendsAssociation(page.request);
        const draws = await apiJson<{ sessions: { id: string }[] }>(page.request, `/api/associations/${a.id}/draws`);
        const pages = ['/associations', `/associations/${a.id}`, `/associations/${a.id}/my/contributions`, `/associations/${a.id}/schedule`, '/notifications', '/profile'];
        if (draws.sessions[0]) pages.push(`/associations/${a.id}/draws/${draws.sessions[0].id}`);
        for (const p of pages) {
          await page.goto(p);
          await expect(page.locator('main h1').first()).toBeVisible();
          await page.waitForTimeout(300);
          await expectNoHorizontalOverflow(page);
        }
      });
    });
  });
}
