// Visual QA: boots every native mode (+ Star Rush custom) as host with bots and
// captures follow-view, overview and results screenshots.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3000';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const SHOTS = path.resolve('.tmp-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const MODES = ['Snowbrawl', 'Knockback', 'Tag: Domination', 'Capture the Flag', 'Battle Royale', 'Floor is Lava', 'Vault Heist', 'Fuse Frenzy', 'Overdrive', 'Crown Keepers', 'Skyball', 'Sky Sprint', 'Star Rush'];

const errors = [];
async function main() {
  const browser = await chromium.launch({
    executablePath: EDGE,
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Failed to load resource|AudioContext/i.test(m.text())) errors.push(`[console] ${m.text()}`);
  });
  await page.goto(BASE + '/login?demo=1', { waitUntil: 'networkidle' });
  await page.waitForURL('**/app', { timeout: 15000 });

  for (const name of MODES) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    try {
      await page.goto(BASE + '/host', { waitUntil: 'networkidle' });
      await page.waitForSelector('.host-game', { timeout: 10000 });
      await page.locator('.quiz-pick', { hasText: 'World Geography' }).click().catch(() => {});
      const card = page.locator('.host-game', { hasText: name }).first();
      await card.click();
      await page.waitForTimeout(250);
      await page.locator('.summary-card .btn-primary').click();
      await page.waitForURL(/\/room\/[A-Z0-9]{5}/, { timeout: 10000 });
      await page.waitForSelector('.lobby-panel', { timeout: 10000 });
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(SHOTS, `mode-${slug}-lobby.png`) });
      await page.locator('.start-btn').click();
      await page.waitForSelector('.room-playing', { timeout: 12000 });
      await page.waitForTimeout(name === 'Vault Heist' || name === 'Sky Sprint' ? 6500 : 5200);
      await page.screenshot({ path: path.join(SHOTS, `mode-${slug}-follow.png`) });
      await page.locator('.hb-chip.overview').click();
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(SHOTS, `mode-${slug}-overview.png`) });
      // follow a player again for a moment
      await page.locator('.hb-chip').nth(1).click();
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(SHOTS, `mode-${slug}-follow2.png`) });
      // end game
      await page.locator('.hud-top-right .hud-round-btn').last().click();
      await page.waitForSelector('.pause-card', { timeout: 5000 });
      await page.locator('.pause-host .btn-outline').first().click();
      await page.waitForSelector('.results-card', { timeout: 8000 });
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(SHOTS, `mode-${slug}-results.png`) });
      console.log('ok', name);
    } catch (e) {
      console.log('FAIL', name, String(e).slice(0, 200));
      await page.screenshot({ path: path.join(SHOTS, `mode-${slug}-fail.png`) }).catch(() => {});
      errors.push(`[${name}] ${String(e).slice(0, 200)}`);
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' }).catch(() => {});
    }
  }
  console.log('modes done, errors:', errors.length);
  errors.slice(0, 20).forEach((e) => console.log(' ', e));
  await browser.close();
}
main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
