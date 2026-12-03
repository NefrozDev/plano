import { expect, test } from '@playwright/test';
import { openScreen, screens } from './support/screens';

// Screens outside the signed-in shell: the sign-in.
const OUTSIDE_SHELL = /^sign-in\b/;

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

test.describe('on a wide computer screen', () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

  test('the overviews use the width: more cards side by side', async ({ page }) => {
    await openScreen(page, { name: 'lists', url: '/lists' });
    const main = await page.locator('main.shell-screen app-lists').boundingBox();
    // Wider than the former 68rem column (1088px).
    expect(main!.width).toBeGreaterThan(1100);
  });

  test('an open entry sits beside its list, which stays usable', async ({ page }) => {
    await openScreen(page, { name: 'list, chatting on an entry', url: '/lists/list-1?entry=milk' });
    const panel = page.locator('app-list-detail .entry-details');
    await expect(panel.getByRole('heading', { name: 'Discussion' })).toBeVisible();

    const [list, details] = await Promise.all([page.locator('app-list-detail .detail-content').boundingBox(), panel.boundingBox()]);
    expect(details!.x).toBeGreaterThanOrEqual(list!.x + list!.width - 1);
    // The list is not covered: another entry opens from it directly.
    await expect(page.locator('app-list-detail .list-page')).not.toHaveAttribute('inert');
    const name = panel.locator('.entry-name-editor textarea');
    const before = await name.inputValue();
    await page.locator('app-list-detail .list-page .entry-name').nth(1).click();
    await expect(name).not.toHaveValue(before);
  });
});
