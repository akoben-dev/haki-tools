import { expect, test } from '@playwright/test';

// `npm test` builds with Cloudflare's always-pass test site key. Its script is stubbed here
// so the tests never depend on the network: render() drops in a dummy token, like the real one.
const TURNSTILE_STUB = `window.turnstile = {
  render(el, o) {
    window.__tsOpts = o;
    const i = Object.assign(document.createElement('input'), { type: 'hidden', name: o['response-field-name'] });
    el.append(i);
    setTimeout(() => { i.value = 'XXXX.DUMMY.TOKEN.XXXX'; o.callback(i.value); }, 50);
    return 'w0';
  },
  reset() { window.__tsResets = (window.__tsResets || 0) + 1; },
  getResponse() {},
};`;
let turnstileLoads = 0;
test.beforeEach(async ({ page }) => {
  turnstileLoads = 0;
  await page.route('https://challenges.cloudflare.com/**', (route) => {
    turnstileLoads++;
    return route.fulfill({ contentType: 'text/javascript', body: TURNSTILE_STUB });
  });
});

const fill = async (page: import('@playwright/test').Page) => {
  await page.fill('#f-name', 'Test Person');
  await page.fill('#f-email', 'test@example.com');
  await page.fill('#f-business', 'Test Co');
  await page.fill('#f-description', 'Testing the contact form end to end.');
};

test('inline validation blocks an empty submission', async ({ page }) => {
  await page.goto('/?motion=static#contact');
  await page.locator('[data-contact-form] button[type=submit]').click();
  await expect(page.locator('[data-error-for="email"]')).toHaveText('Please enter a valid email address.');
  await expect(page.locator('#f-name')).toBeFocused();
});

test('JS submission posts JSON and shows the success state', async ({ page }) => {
  let body: Record<string, string> = {};
  await page.route('**/api/contact', async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto('/?motion=static#contact');
  await fill(page);
  await page.locator('[data-contact-form] button[type=submit]').click();
  await expect(page.locator('[data-form-success]')).toBeVisible();
  expect(body).toMatchObject({ name: 'Test Person', email: 'test@example.com', business_name: 'Test Co', company_website: '' });
  expect(Number(body.started_at)).toBeGreaterThan(0);
  expect(body['cf-turnstile-response']).toBe('XXXX.DUMMY.TOKEN.XXXX');
});

test('Turnstile loads lazily, near the form, in managed interaction-only mode', async ({ page }) => {
  await page.goto('/?motion=static');
  await page.waitForTimeout(500);
  expect(turnstileLoads).toBe(0); // not while the visitor is on the hero
  await page.locator('#contact').scrollIntoViewIfNeeded();
  await expect.poll(() => turnstileLoads).toBe(1);
  const opts = await page.waitForFunction(() => (window as any).__tsOpts).then((h) => h.jsonValue());
  expect(opts).toMatchObject({ sitekey: '1x00000000000000000000AA', action: 'contact', appearance: 'interaction-only', theme: 'light' }); // live theme (tide-gold) is light
});

test('a missing Turnstile token from the server is shown next to the check', async ({ page }) => {
  await page.route('**/api/contact', (route) =>
    route.fulfill({ status: 400, json: { ok: false, errors: { turnstile: 'Please complete the verification check above the button.' } } }),
  );
  await page.goto('/?motion=static#contact');
  await fill(page);
  await page.locator('[data-contact-form] button[type=submit]').click();
  await expect(page.locator('[data-error-for="turnstile"]')).toHaveText('Please complete the verification check above the button.');
  await expect.poll(() => page.evaluate(() => (window as any).__tsResets)).toBeGreaterThan(0); // fresh token for the retry
});

test('a failed send keeps the form and offers an email fallback', async ({ page }) => {
  await page.route('**/api/contact', (route) => route.fulfill({ status: 500, json: { ok: false } }));
  await page.goto('/?motion=static#contact');
  await fill(page);
  await page.locator('[data-contact-form] button[type=submit]').click();
  await expect(page.locator('[data-form-status] a[href^="mailto:"]')).toBeVisible();
  await expect(page.locator('[data-contact-form]')).toBeVisible();
});

test('without JavaScript the form still posts natively', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  let posted = '';
  await page.route('**/api/contact', async (route) => {
    posted = route.request().postData() ?? '';
    await route.fulfill({ status: 303, headers: { location: '/contact/thanks' } });
  });
  await page.goto('/#contact');
  await fill(page);
  await page.locator('[data-contact-form] button[type=submit]').click();
  await expect(page.locator('h1')).toHaveText("You're in.");
  expect(posted).toContain('email=test%40example.com');
  await ctx.close();
});
