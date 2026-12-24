// Browser E2E smoke/demo flow using the locally installed Edge via playwright-core.
// Usage: node scripts/e2e-test.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:3000';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const SHOTS = path.resolve('.tmp-shots');
fs.mkdirSync(SHOTS, { recursive: true });

const errors = [];
function attachLogs(page, label) {
  page.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const t = m.text();
      if (/favicon|Failed to load resource.*404|AudioContext|autoplay/i.test(t)) return;
      errors.push(`[${label}] console: ${t}`);
    }
  });
}

async function shot(page, name, full = false) {
  try {
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full });
    console.log(`  shot ${name}.png`);
  } catch (e) {
    console.log(`  (screenshot ${name} failed: ${e.message})`);
  }
}

async function main() {
  const browser = await chromium.launch({
    executablePath: EDGE,
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
  });

  // ── 1. landing desktop + mobile ──
  console.log('step: landing');
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const host = await hostCtx.newPage();
  attachLogs(host, 'host');
  host.on('dialog', (d) => d.accept());
  await host.goto(BASE + '/', { waitUntil: 'networkidle' });
  await host.waitForTimeout(500);
  await shot(host, '01-landing-desktop');
  await host.screenshot({ path: path.join(SHOTS, '01-landing-full.png'), fullPage: true });

  const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const mob = await mobCtx.newPage();
  attachLogs(mob, 'mobile');
  await mob.goto(BASE + '/', { waitUntil: 'networkidle' });
  await mob.waitForTimeout(400);
  await shot(mob, '02-landing-mobile');
  await mob.close();
  await mobCtx.close();

  // ── 2. demo login ──
  console.log('step: login demo');
  await host.goto(BASE + '/login?demo=1', { waitUntil: 'networkidle' });
  await host.waitForURL('**/app', { timeout: 15000 });
  await host.waitForTimeout(900);
  await shot(host, '03-dashboard');

  // ── 3. quizzes + import CSV ──
  console.log('step: quizzes + import');
  await host.goto(BASE + '/app/quizzes', { waitUntil: 'networkidle' });
  await host.waitForTimeout(500);
  await shot(host, '04-quizzes');
  const csv = 'Question,Correct Answer,Wrong Answer 1,Wrong Answer 2,Wrong Answer 3\n' +
    'What is the largest planet in our solar system?,Jupiter,Saturn,Neptune,Earth\n' +
    'Which gas do humans need to breathe?,Oxygen,Nitrogen,Helium,Argon\n' +
    'How many continents are there on Earth?,7,5,6,8\n' +
    'What is the boiling point of water at sea level in Celsius?,100,90,80,110\n';
  fs.writeFileSync('.tmp-e2e-questions.csv', csv);
  await host.getByRole('button', { name: /Import Excel/i }).click();
  await host.waitForSelector('.dropzone');
  await host.setInputFiles('.modal-card input[type=file]', '.tmp-e2e-questions.csv');
  await host.waitForSelector('.import-summary', { timeout: 8000 });
  await host.waitForTimeout(300);
  await shot(host, '05-import-preview');
  await host.locator('.modal-card .btn-primary').click();
  await host.waitForURL('**/app/quizzes/**', { timeout: 10000 });
  await host.waitForTimeout(700);
  await shot(host, '06-quiz-editor-imported');

  // ── 4. custom studio ──
  console.log('step: custom studio');
  await host.goto(BASE + '/app/custom/new', { waitUntil: 'networkidle' });
  await host.waitForTimeout(400);
  await host.getByRole('button', { name: /Validate/i }).click();
  await host.waitForSelector('.validate-card.ok', { timeout: 10000 });
  await host.waitForTimeout(300);
  await shot(host, '07-custom-studio');
  await host.locator('.editor-top .btn-primary').click();
  await host.waitForURL(/\/app\/custom\/cg_/, { timeout: 10000 });
  await host.waitForTimeout(600);

  // ── 5. host a Snowbrawl lobby ──
  console.log('step: host lobby');
  await host.goto(BASE + '/host', { waitUntil: 'networkidle' });
  await host.waitForSelector('.host-game');
  // make sure World Geography is chosen & Snowbrawl selected
  await host.locator('.quiz-pick', { hasText: 'World Geography' }).click().catch(() => {});
  await host.locator('.host-game', { hasText: 'Snowbrawl' }).click();
  await host.waitForTimeout(300);
  await shot(host, '08-host-setup');
  await host.locator('.summary-card .btn-primary').click();
  await host.waitForURL(/\/room\/[A-Z0-9]{5}/, { timeout: 10000 });
  const code = host.url().split('/').pop();
  console.log('  room code', code);
  await host.waitForSelector('.lobby-panel', { timeout: 10000 });
  await host.waitForTimeout(900);
  await shot(host, '09-lobby-host');

  // ── 6. player joins from mobile ──
  console.log('step: player joins (mobile)');
  const p1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p1 = await p1Ctx.newPage();
  attachLogs(p1, 'player-mobile');
  await p1.goto(BASE + `/join/${code}`, { waitUntil: 'networkidle' });
  await p1.waitForSelector('.skin-pick');
  await p1.waitForTimeout(800);
  await shot(p1, '10-join-mobile');
  await p1.locator('.skin-pick').nth(1).click();
  await p1.locator('input[placeholder]').nth(1).fill('Faisal');
  await p1.locator('form .btn-primary').click();
  await p1.waitForURL(/\/room\//, { timeout: 10000 });
  await p1.waitForSelector('.lobby-player-card', { timeout: 10000 });
  await p1.waitForTimeout(1200);
  await shot(p1, '11-lobby-player-mobile');

  // second player on desktop for keyboard tests
  const p2Ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p2 = await p2Ctx.newPage();
  attachLogs(p2, 'player-desktop');
  await p2.goto(BASE + `/join/${code}`, { waitUntil: 'networkidle' });
  await p2.waitForSelector('.skin-pick');
  await p2.waitForTimeout(400);
  await p2.locator('input[placeholder]').nth(1).fill('Omar');
  await p2.locator('.skin-pick').nth(2).click();
  await p2.locator('form .btn-primary').click();
  await p2.waitForURL(/\/room\//, { timeout: 10000 });
  await p2.waitForSelector('.canvas-2d, .stage-2d', { timeout: 10000 }).catch(() => {});
  await p2.waitForTimeout(900);
  await shot(p2, '12-lobby-player-desktop');

  // Player walks around in the lobby (keyboard)
  await p2.keyboard.down('KeyD');
  await p2.waitForTimeout(700);
  await p2.keyboard.down('KeyS');
  await p2.waitForTimeout(500);
  await p2.keyboard.up('KeyD');
  await p2.keyboard.up('KeyS');
  await p2.waitForTimeout(300);

  // ── 7. host adds bots + start ──
  console.log('step: start game');
  await host.bringToFront();
  await host.locator('.bot-row .bt').nth(1).click();
  await host.waitForTimeout(400);
  await host.locator('.bot-row .bt').nth(2).click();
  await host.waitForTimeout(500);
  await shot(host, '13-lobby-host-bots');
  await host.locator('.start-btn').click();
  await host.waitForSelector('.room-playing', { timeout: 12000 });
  console.log('  playing');
  await host.waitForTimeout(1800);
  await shot(host, '14-game-host-spectating');
  // host overview
  await host.locator('.hb-chip.overview').click();
  await host.waitForTimeout(800);
  await shot(host, '15-game-host-overview');
  // host follows a player again
  await host.locator('.hb-chip').nth(1).click();
  await host.waitForTimeout(600);
  await shot(host, '16-game-host-follow');

  // Player 2 desktop: move + attack + dash + question
  await p2.bringToFront();
  await p2.waitForSelector('.room-playing', { timeout: 8000 });
  await p2.waitForTimeout(400);
  await p2.keyboard.down('KeyA');
  await p2.waitForTimeout(450);
  await p2.keyboard.up('KeyA');
  await p2.keyboard.down('KeyD');
  await p2.keyboard.down('KeyJ');
  await p2.waitForTimeout(900);
  await p2.keyboard.up('KeyJ');
  await p2.keyboard.up('KeyD');
  await p2.keyboard.press('KeyK');
  await p2.waitForTimeout(350);
  await p2.keyboard.press('Space');
  await p2.waitForTimeout(500);
  await shot(p2, '17-game-player-desktop');
  // question modal
  await p2.keyboard.press('KeyQ');
  await p2.waitForSelector('.q-card', { timeout: 5000 });
  await p2.waitForTimeout(350);
  await shot(p2, '18-question-modal');
  await p2.locator('.q-opt').first().click();
  await p2.waitForSelector('.q-feedback', { timeout: 5000 });
  await p2.waitForTimeout(350);
  await shot(p2, '19-question-feedback');
  await p2.locator('.q-foot .btn-ghost').click();
  await p2.waitForTimeout(300);

  // Player 1 mobile: joystick drag + action buttons
  await p1.bringToFront();
  await p1.waitForSelector('.room-playing', { timeout: 8000 });
  await p1.waitForTimeout(300);
  const jz = await p1.locator('.joy-zone').boundingBox();
  if (jz) {
    const cx = jz.x + jz.width / 2;
    const cy = jz.y + jz.height / 2;
    await p1.mouse.move(cx, cy);
    await p1.mouse.down();
    await p1.mouse.move(cx + 40, cy - 25, { steps: 6 });
    await p1.waitForTimeout(900);
    await shot(p1, '20-game-player-mobile');
    await p1.mouse.up();
  } else {
    await shot(p1, '20-game-player-mobile-nojoy');
  }
  await p1.locator('.act-attack').click({ force: true }).catch(() => {});
  await p1.waitForTimeout(400);
  await shot(p1, '21-game-player-mobile-2');

  // host: end game
  console.log('step: end game + results');
  await host.bringToFront();
  await host.locator('.hud-top-right .hud-round-btn').last().click();
  await host.waitForSelector('.pause-card', { timeout: 5000 });
  await host.waitForTimeout(250);
  await shot(host, '22-pause-menu');
  await host.locator('.pause-host .btn-outline').first().click();
  await host.waitForSelector('.results-card', { timeout: 8000 });
  await host.waitForTimeout(900);
  await shot(host, '23-results-host');
  await shot(p2, '24-results-player').catch(() => {});

  // back to lobby
  await host.locator('.res-actions .btn-outline').click();
  await host.waitForSelector('.lobby-panel', { timeout: 8000 });
  await host.waitForTimeout(700);

  // ── 8. switch to a 3D game (Crown Keepers) ──
  console.log('step: 3D game flow');
  await host.locator('.lp-head .btn').click();
  await host.waitForSelector('.picker-grid');
  await host.waitForTimeout(300);
  await shot(host, '25-game-picker');
  await host.locator('.picker-card', { hasText: 'Crown Keepers' }).click();
  await host.waitForSelector('.engine-3d', { timeout: 8000 });
  await host.waitForTimeout(2200);
  await shot(host, '26-lobby-host-3d');
  await p2.bringToFront();
  await p2.waitForTimeout(1500);
  await shot(p2, '27-lobby-player-3d');
  await host.bringToFront();
  await host.locator('.start-btn').click();
  await host.waitForSelector('.room-playing', { timeout: 12000 });
  await host.waitForTimeout(2500);
  await shot(host, '28-game-3d-host');
  await p2.bringToFront();
  await p2.waitForTimeout(1200);
  await p2.keyboard.down('KeyW');
  await p2.waitForTimeout(900);
  await p2.keyboard.down('KeyJ');
  await p2.waitForTimeout(500);
  await p2.keyboard.up('KeyJ');
  await p2.keyboard.press('Space');
  await p2.waitForTimeout(600);
  await p2.keyboard.up('KeyW');
  await p2.waitForTimeout(400);
  await shot(p2, '29-game-3d-player');

  const summary = {
    ok: errors.length === 0,
    errors,
  };
  fs.writeFileSync(path.join(SHOTS, 'e2e-summary.json'), JSON.stringify(summary, null, 2));
  console.log('E2E done. errors:', errors.length);
  for (const e of errors.slice(0, 30)) console.log('  ', e);
  await browser.close();
}

main().catch((e) => {
  console.error('E2E FATAL', e);
  console.log('errors so far:', errors.slice(0, 20));
  process.exit(1);
});
