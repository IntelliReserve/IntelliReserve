import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Demo@12345';
export const ACCOUNTS = {
  admin: 'admin@intellireserve.dev',
  placement: 'placement@intellireserve.dev',
  clubs: 'clubs@intellireserve.dev',
  faculty: 'faculty@intellireserve.dev',
} as const;

export async function login(page: Page, who: keyof typeof ACCOUNTS) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(ACCOUNTS[who]);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    /Good (morning|afternoon|evening)/,
  );
}

export async function logout(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}
