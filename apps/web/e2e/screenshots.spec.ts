import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { login } from './helpers';

/**
 * Captures every main screen at desktop and mobile sizes into docs/screenshots.
 * Read-only: it navigates and opens dialogs but never submits a change.
 */
const OUT = '../../docs/screenshots';
const SIZES = [
  { name: 'desktop', viewport: { width: 1440, height: 900 } },
  { name: 'mobile', viewport: { width: 390, height: 844 } },
] as const;

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[data-page-loading], [data-slot="skeleton"]')).toHaveCount(0);
  await page.waitForTimeout(400); // let chart animations finish
}

async function shot(page: Page, size: string, name: string) {
  await settle(page);
  await page.screenshot({ path: `${OUT}/${size}/${name}.png`, fullPage: size === 'desktop' });
}

async function firstHref(page: Page, selector: string) {
  return page.locator(selector).first().getAttribute('href');
}

for (const size of SIZES) {
  test.describe(`screenshots ${size.name}`, () => {
    test.use({ viewport: size.viewport });
    test.beforeAll(() => mkdirSync(`${OUT}/${size.name}`, { recursive: true }));

    test('admin screens', async ({ page }) => {
      await page.goto('/login');
      await shot(page, size.name, '01-login');
      await login(page, 'admin');
      await shot(page, size.name, '02-dashboard-admin');
      await page.goto('/resources');
      await shot(page, size.name, '03-resources');
      await page.locator('a[href^="/resources/"]').first().click();
      await shot(page, size.name, '04-resource-detail');
      await page.goto('/calendar');
      await shot(page, size.name, '05-calendar-day');
      await page.goto('/calendar?view=week');
      await shot(page, size.name, '06-calendar-week');
      await page.goto('/approvals');
      await shot(page, size.name, '08-approvals');
      await page.goto('/conflicts');
      await shot(page, size.name, '09-conflicts');
      const review = await firstHref(page, 'a[href^="/conflicts/"]');
      if (review) {
        await page.goto(review);
        await shot(page, size.name, '10-override-review');
      }
      await page.goto('/bookings?status=DISPLACED');
      const displaced = await firstHref(
        page,
        'a[href^="/bookings/"][href$="0"], a[href^="/bookings/"]:not([href="/bookings/new"])',
      );
      if (displaced) {
        await page.goto(`${displaced}/reallocate`);
        await shot(page, size.name, '11-reallocation');
      }
      await page.goto('/bookings');
      await shot(page, size.name, '12-bookings-all');
      await page.goto('/users');
      await shot(page, size.name, '13-users');
      await page.goto('/analytics');
      await shot(page, size.name, '14-analytics');
      await page.goto('/notifications');
      await shot(page, size.name, '15-notifications');
      await page.goto('/audit');
      await shot(page, size.name, '16-audit-log');
      await page.goto('/settings');
      await shot(page, size.name, '17-settings');
    });

    test('coordinator and faculty screens', async ({ page }) => {
      await login(page, 'clubs');
      await shot(page, size.name, '18-dashboard-coordinator');
      await page.goto('/bookings/new');
      await shot(page, size.name, '07-new-booking');
      await page.goto('/bookings');
      await shot(page, size.name, '19-my-bookings');
      await page.context().clearCookies();
      await login(page, 'faculty');
      await shot(page, size.name, '20-dashboard-faculty');
    });
  });
}
