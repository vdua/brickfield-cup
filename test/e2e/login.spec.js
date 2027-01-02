// Login pages (issue #95). Uses the demo logins seeded by test/dev-server.mjs: parent parent@example.com /
// brickfield-demo, kid 1's PIN 1234. A kid PIN works only on a device a parent set up in that browser.
import { test, expect } from '@playwright/test';

const EMAIL = 'parent@example.com';
const PASSWORD = 'brickfield-demo';
const KID_PIN = '1234';

async function enterPin(page, pin) {
	for (const d of pin) await page.locator(`#pad button[data-k="${d}"]`).click();
	await page.locator('#pad button[data-k="Go"]').click();
}

async function openLogin(page, path) {
	await page.goto(path);
	await expect(page.getByRole('heading', { name: 'The Brickfield Cup' })).toBeVisible();
}

async function parentSignIn(page, password = PASSWORD) {
	await openLogin(page, '/parent-login');
	await page.getByLabel('Email', { exact: true }).fill(EMAIL);
	await page.getByLabel('Password', { exact: true }).fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
}

// the parent signs in on this browser, sets it up for the kid, then signs out to the player login
async function setUpThisDevice(page) {
	await parentSignIn(page);
	await expect(page).toHaveURL(/\/parent$/);
	await page.goto('/parent#settings');
	await page.getByRole('button', { name: /^Set up this device for / }).click();
	await expect(page.locator('#dev-done')).toContainText('now opens');
	await page.getByRole('button', { name: 'Sign out and open the player login' }).click();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.locator('#pad')).toBeVisible();
}

test.beforeEach(async ({ page, baseURL }) => {
	// Block external requests (Google Fonts) so tests are fast and offline-safe.
	await page.route((url) => url.origin !== new URL(baseURL).origin, (route) => route.abort());
});

test('a fresh browser is not set up: no keypad, a message and the parent link', async ({ page }) => {
	await openLogin(page, '/');
	await expect(page.locator('#not-set-up')).toBeVisible();
	await expect(page.locator('#not-set-up')).toContainText("This device isn't set up yet");
	await expect(page.locator('#pin-area')).toBeHidden();
	await page.getByRole('link', { name: 'Parent? Sign in here' }).click();
	await expect(page).toHaveURL(/\/parent-login$/);
	await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Back to the player login' }).click();
	await expect(page).toHaveURL(/\/$/);
});

test('parent signs in with email and password and logs out', async ({ page }) => {
	await parentSignIn(page);
	await expect(page).toHaveURL(/\/parent$/);
	await expect(page.locator('#who')).toHaveText('Parent dashboard');
	await page.locator('#logout').click();
	await expect(page).toHaveURL(/\/parent-login$/);
	await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
});

test('wrong password shows an error and stays on the sign-in page', async ({ page }) => {
	await parentSignIn(page, 'not-the-password');
	await expect(page.locator('#err')).toHaveText('Wrong email or password');
	await expect(page).toHaveURL(/\/parent-login$/);
});

test('after the parent sets up the device, the kid PIN works and logs out', async ({ page }) => {
	await setUpThisDevice(page);
	await expect(page.locator('#greet')).toContainText('Hi ');
	await enterPin(page, KID_PIN);
	await expect(page).toHaveURL(/\/kid$/);
	await expect(page.locator('#bar')).toContainText('Log out');
	await page.locator('#logout').click();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.locator('#pad')).toBeVisible(); // the device stays set up after a logout
});

test('on a set-up device: keyboard PIN, wrong PIN error, signed-in redirect', async ({ page }) => {
	await setUpThisDevice(page);
	await enterPin(page, '0000');
	await expect(page.locator('#err')).toHaveText('Wrong PIN');
	await expect(page).toHaveURL(/\/$/);
	await page.keyboard.type(KID_PIN);
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\/kid$/);
	await page.goto('/');
	await expect(page).toHaveURL(/\/kid$/);
});

test('unauthenticated /kid and /parent bounce to login', async ({ page }) => {
	await page.goto('/kid');
	await expect(page).toHaveURL(/\/$/);
	await page.goto('/parent');
	await expect(page).toHaveURL(/\/parent-login$/);
});
