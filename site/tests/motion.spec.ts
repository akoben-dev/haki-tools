import { expect, test } from '@playwright/test';

const motion = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__hakiMotion);
const scrollToFraction = (page: import('@playwright/test').Page, f: number) =>
  page.evaluate((f) => window.scrollTo(0, f * (document.documentElement.scrollHeight - innerHeight)), f);

test('animated tier: particles start as the logo and end as the logo at the contact section', async ({ page }, info) => {
  await page.goto(info.project.name === 'mobile' ? '/?motion=low' : '/');
  await expect(page.locator('html')).toHaveClass(/particles-ready/);
  await expect.poll(async () => (await motion(page)).display, { timeout: 8000 }).toBeGreaterThan(0.98); // logo formed
  expect((await motion(page)).stage).toBe(1);
  await expect(page.locator('.hero-mark')).toBeHidden();
  await scrollToFraction(page, 1);
  await expect.poll(async () => (await motion(page)).stage, { timeout: 8000 }).toBe(11);
});

test('full tier on desktop pins the services lanes and morphs one formation per lane', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'pinning is desktop-only');
  await page.goto('/?motion=full');
  await expect(page.locator('html')).toHaveClass(/services-pinned/);
  const lanes = page.locator('[data-lane]');
  await lanes.first().scrollIntoViewIfNeeded();
  // Walk to each lane through the pin and check the particle stage matches it.
  for (let i = 0; i < 4; i++) {
    await page.evaluate((i) => window.scrollTo(0, (window as any).__hakiLaneStops()[i]), i);
    await expect.poll(async () => Math.round((await motion(page)).stage * 100) / 100, { timeout: 8000 }).toBe(4 + i);
  }
});

test('low tier stacks the lanes (no pin) and still morphs', async ({ page }) => {
  await page.goto('/?motion=low');
  await expect(page.locator('html')).toHaveClass(/particles-ready/);
  await expect(page.locator('html')).not.toHaveClass(/services-pinned/);
  await page.locator('#lane-automate').scrollIntoViewIfNeeded();
  await expect.poll(async () => (await motion(page)).stage, { timeout: 8000 }).toBeGreaterThan(5.5);
});

for (const tier of ['reduced', 'static'] as const) {
  test(`${tier} tier: no particles, no smooth scroll, logo SVG and all content visible`, async ({ page }) => {
    await page.goto(`/?motion=${tier}`);
    await expect(page.locator('html')).toHaveAttribute('data-motion', tier);
    await expect(page.locator('#particles')).toBeHidden();
    await expect(page.locator('html')).not.toHaveClass(/lenis/);
    await expect(page.locator('.hero-mark svg')).toBeVisible();
    await expect(page.locator('h1')).toBeVisible();
    await page.locator('#faq').scrollIntoViewIfNeeded();
    await expect(page.getByText('How does pricing work?')).toBeVisible();
  });
}

test('prefers-reduced-motion is detected without an override', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await ctx.close();
});

test('no WebGL falls back to the static tier', async ({ page }) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    // @ts-expect-error test shim
    HTMLCanvasElement.prototype.getContext = function (type: string, ...rest: unknown[]) {
      return /webgl/.test(type) ? null : orig.call(this, type, ...rest);
    };
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'static');
  await expect(page.locator('.hero-mark svg')).toBeVisible();
});

test('without JavaScript every section is readable', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  for (const id of ['#services', '#why-it-matters', '#process', '#faq', '#contact']) await expect(page.locator(id)).toBeVisible();
  await expect(page.locator('#lane-launch h3')).toBeVisible();
  await ctx.close();
});

test('statement: every word is fully lit while the text is still pinned', async ({ page }, info) => {
  await page.goto(info.project.name === 'mobile' ? '/?motion=low' : '/?motion=full');
  await expect(page.locator('html')).toHaveClass(/particles-ready/);
  // Scroll to the last moment of the sticky hold: the section's bottom is one pixel below the viewport's.
  await page.evaluate(() => {
    const s = document.querySelector<HTMLElement>('[data-words]')!;
    const top = s.getBoundingClientRect().top + scrollY;
    window.scrollTo(0, top + s.offsetHeight - innerHeight - 1);
  });
  const state = () =>
    page.evaluate(() => {
      const s = document.querySelector<HTMLElement>('[data-words]')!;
      const words = [...s.querySelectorAll<HTMLElement>('.word')].map((w) => Number(getComputedStyle(w).opacity));
      return { min: Math.min(...words), stickyTop: Math.round(s.querySelector('.statement-sticky')!.getBoundingClientRect().top) };
    });
  await expect.poll(async () => (await state()).min, { timeout: 8000 }).toBe(1);
  expect((await state()).stickyTop).toBe(0); // still pinned
  // ...and it was already fully lit with a good stretch of the hold left (half a screen on desktop, a full one on phones).
  const lead = info.project.name === 'mobile' ? 0.95 : 0.45;
  await page.evaluate((lead) => {
    const s = document.querySelector<HTMLElement>('[data-words]')!;
    const top = s.getBoundingClientRect().top + scrollY;
    window.scrollTo(0, top + s.offsetHeight - innerHeight - lead * innerHeight);
  }, lead);
  await expect.poll(async () => (await state()).min, { timeout: 8000 }).toBe(1);
});

test('phones: particles only form the hero logo, then fade out and stop drawing', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'phone-only behaviour');
  await page.goto('/?motion=low');
  await expect(page.locator('html')).toHaveClass(/particles-ready/);
  await expect.poll(async () => (await motion(page)).display, { timeout: 8000 }).toBeGreaterThan(0.98);
  expect((await motion(page)).idle).toBe(false);
  await expect(page.locator('#particles')).toBeVisible();
  // Every section after the hero: nothing drawn, canvas hidden.
  for (const sel of ['[data-words]', '#services', '#lane-automate', '#why-it-matters', '#process', '#faq', '#contact']) {
    await page.locator(sel).scrollIntoViewIfNeeded();
    await expect.poll(async () => (await motion(page)).idle, { timeout: 8000 }).toBe(true);
    await expect(page.locator('#particles')).toBeHidden();
  }
  // Back at the top the logo comes back.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(async () => (await motion(page)).idle, { timeout: 8000 }).toBe(false);
  await expect(page.locator('#particles')).toBeVisible();
});

test('desktop: the lane formations and contact logo still draw', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'desktop-only behaviour');
  await page.goto('/?motion=full');
  await expect(page.locator('html')).toHaveClass(/services-pinned/);
  await page.locator('[data-lane]').first().scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, (window as any).__hakiLaneStops()[1]));
  await expect.poll(async () => Math.round((await motion(page)).display * 100) / 100, { timeout: 8000 }).toBe(5);
  expect((await motion(page)).idle).toBe(false);
  await scrollToFraction(page, 1);
  await expect.poll(async () => (await motion(page)).display, { timeout: 8000 }).toBeGreaterThan(10.9);
  expect((await motion(page)).idle).toBe(false);
  await expect(page.locator('#particles')).toBeVisible();
});
