import { expect, test } from '@playwright/test';
import { openScreen, screens } from './support/screens';

// Screens outside the signed-in shell: sign-in, welcome, terms, and the group pages (app-auth-shell).
const OUTSIDE_SHELL = /^(sign-in|welcome|terms|groups|group)\b/;

test.describe('on a computer, every signed-in screen keeps the side bar beside it', () => {
  test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });

  for (const screen of screens.filter((s) => !OUTSIDE_SHELL.test(s.name))) {
    test(screen.name, async ({ page }) => {
      await openScreen(page, screen);
      const sideBar = page.locator('app-side-nav');
      const main = page.locator('main.shell-screen');

      await expect(sideBar.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible();
      // The tab bar of the phone gives way: one main navigation only.
      await expect(page.locator('app-bottom-nav')).toBeHidden();
      // The screen sits to the right of the side bar, never under it, without scrolling sideways.
      const [bar, content] = await Promise.all([sideBar.boundingBox(), main.boundingBox()]);
      expect(content!.x).toBeGreaterThanOrEqual(bar!.x + bar!.width);
      const widths = await page.evaluate(() => ({
        content: document.documentElement.scrollWidth,
        viewport: document.documentElement.clientWidth,
      }));
      expect(widths.content).toBeLessThanOrEqual(widths.viewport);
    });
  }
});

test('the home section titles lead to their tabs', async ({ page }) => {
  await openScreen(page, { name: 'home', url: '/' });

  await page.getByRole('link', { name: 'Mes objectifs' }).click();
  await expect(page).toHaveURL(/\/objectives$/);
  await expect(page.locator('app-side-nav [aria-current="page"]')).toHaveAttribute('href', '/objectives');
});
