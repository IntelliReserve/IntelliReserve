import { addDays, dayOfWeek, todayIst } from '@intellireserve/shared';
import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, login, logout, PASSWORD } from './helpers';

/**
 * User journeys against a freshly seeded database (`npm run seed -- --force`).
 * The specs run in order and build on each other, mirroring docs/DEMO_GUIDE.md.
 */
test.describe.configure({ mode: 'serial' });

function scenarioDate() {
  let d = addDays(todayIst(), 2);
  while (dayOfWeek(d) === 0 || dayOfWeek(d) === 6) d = addDays(d, 1);
  return d;
}

async function resourceId(page: Page, code: string) {
  const res = await page.request.get(`/api/resources?q=${code}`);
  const body = (await res.json()) as { data: Array<{ id: string; code: string }> };
  return body.data.find((r) => r.code === code)!.id;
}

test('rejects a wrong password without revealing which field was wrong', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(ACCOUNTS.admin);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'That email and password combination is not correct.',
  );
  await expect(page).toHaveURL(/\/login/);
});

test('redirects to sign-in and back to the requested page', async ({ page }) => {
  await page.goto('/resources');
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel('Email').fill(ACCOUNTS.faculty);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/resources$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Resources' })).toBeVisible();
});

test('faculty see schedules but cannot book', async ({ page }) => {
  await login(page, 'faculty');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Availability' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'New booking' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Approvals' })).toHaveCount(0);

  await page.goto('/calendar');
  await expect(page.getByText('Read-only view of room schedules')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Book / })).toHaveCount(0);

  await page.goto('/bookings/new');
  await expect(page.getByText("You don't have access to this page")).toBeVisible();

  // The API enforces the same rule independently of the UI.
  const res = await page.request.post('/api/bookings', {
    headers: { 'X-IntelliReserve-CSRF': '1' },
    data: {},
  });
  expect(res.status()).toBe(403);
  await logout(page);
});

test('guided scenario: admin authorises the placement override atomically', async ({ page }) => {
  await login(page, 'admin');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Conflicts' })
    .click();
  const row = page.getByRole('listitem').filter({ hasText: 'Pre-placement talk' });
  await row.getByRole('link', { name: 'Review' }).click();

  await expect(page.getByRole('heading', { name: 'Review priority override' })).toBeVisible();
  await expect(page.getByText('Will be displaced (1)')).toBeVisible();
  await expect(page.getByText('Coding Club — Hackathon Kickoff')).toBeVisible();

  const authorise = page.getByRole('button', { name: /Authorise and displace 1/ });
  await expect(authorise).toBeDisabled(); // needs a reason and explicit confirmation
  await page
    .getByLabel('Reason')
    .fill('Recruiter availability is fixed; club offered an equivalent hall.');
  await expect(authorise).toBeDisabled();
  await page.getByRole('checkbox').check();
  await authorise.click();

  await expect(page.getByText('Override authorised')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: /Pre-placement talk/ })).toBeVisible();
  await expect(page.getByText('Approved').first()).toBeVisible();

  // The decision is in the audit log with the reason.
  await page.goto('/audit');
  await expect(page.getByText('BOOKING_OVERRIDE_AUTHORIZED').first()).toBeVisible();
  await expect(page.getByText('Recruiter availability is fixed').first()).toBeVisible();
  await logout(page);
});

test('guided scenario: the displaced club accepts the top-ranked alternative', async ({ page }) => {
  await login(page, 'clubs');
  await expect(page.getByText('An event of yours was displaced')).toBeVisible();
  await page.getByRole('link', { name: 'Compare alternatives' }).click();

  await expect(page.getByRole('heading', { name: 'Compare alternatives' })).toBeVisible();
  const best = page.getByRole('article').first();
  await expect(best.getByText('Best match')).toBeVisible();
  await expect(best.getByRole('link', { name: /AB2-SH3/ })).toBeVisible();
  // The score breakdown is visible as numbers, not only as a coloured bar.
  await expect(best.getByText('Capacity fit')).toBeVisible();

  await best.getByRole('button', { name: 'Move event here' }).click();
  await page.getByRole('button', { name: 'Confirm move' }).click();
  await expect(page.getByText(/Moved to AB2-SH3/)).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Coding Club — Hackathon Kickoff' }),
  ).toBeVisible();
  await expect(page.getByText('Created by reallocation from')).toBeVisible();
  await expect(page.getByText('Approved').first()).toBeVisible(); // approval carried over
  await logout(page);
});

test('a conflicting request is refused and a free room can be chosen instead', async ({ page }) => {
  const date = scenarioDate();
  await page.goto('/login');
  await page.getByLabel('Email').fill('ece.coord@intellireserve.dev');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good/);

  const sh1 = await resourceId(page, 'AB1-SH1');
  await page.goto(`/bookings/new?resource=${sh1}&date=${date}&start=10:00&end=11:00`);
  await page.getByLabel('Title').fill('Robotics society demo');
  await page
    .getByLabel('Purpose')
    .fill('Live demonstration of student-built robots for first years.');
  await page.getByLabel('Expected attendees').fill('60');
  await page.getByRole('button', { name: 'Submit request' }).click();

  const alert = page.getByRole('alert').filter({ hasText: 'overlaps an existing reservation' });
  await expect(alert).toBeVisible();

  // Pick the first room the live availability search offers for the same window.
  const free = page.getByRole('region', { name: 'Free for this time' }).getByRole('button').first();
  await free.click();
  await page.getByRole('button', { name: 'Submit request' }).click();
  await expect(page.getByText(/slot is held while it awaits approval/)).toBeVisible();
  await expect(page.getByText('Pending').first()).toBeVisible();
  const bookingUrl = page.url();
  await logout(page);

  // An administrator approves it.
  await login(page, 'admin');
  await page.goto(bookingUrl);
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText(/Approved “Robotics society demo”/)).toBeVisible();
  await logout(page);
});

test('notifications reach the displaced organiser', async ({ page }) => {
  await login(page, 'clubs');
  await page.goto('/notifications');
  await expect(page.getByText(/Coding Club — Hackathon Kickoff/).first()).toBeVisible();
});
