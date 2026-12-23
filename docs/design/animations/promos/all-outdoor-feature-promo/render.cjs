#!/usr/bin/env node
/*
 * Renders the promo from its deterministic HTML timeline.
 *
 *   node docs/design/animations/promos/all-outdoor-feature-promo/render.cjs
 *
 * Needs Playwright (resolved from the repo's .dsh/browser-test install) and
 * ffmpeg on PATH. Frames are written to the OS temp folder, not the repo.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFileSync } = require('child_process');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../../..');
const WIDTH = 1920;
const HEIGHT = 1080;
const FPS = 30;
const DURATION = 44;
const TOTAL_FRAMES = DURATION * FPS;
const OUT = path.join(ROOT, 'frontend/public/help/animations/all-outdoor-feature-promo');
const FRAMES = path.join(os.tmpdir(), 'alloutdoor-feature-promo-frames');
const PLAYWRIGHT = process.env.PLAYWRIGHT_MODULE || path.join(ROOT, '.dsh/browser-test/node_modules/playwright');
const CHROME =
  process.env.PROMO_CHROME ||
  path.join(
    process.env.LOCALAPPDATA || '',
    'ms-playwright',
    'chromium-1223',
    'chrome-win64',
    'chrome.exe',
  );

const { chromium } = require(PLAYWRIGHT);

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(FRAMES, { recursive: true, force: true });
  fs.mkdirSync(FRAMES, { recursive: true });

  const browser = await chromium.launch({
    headless: true,
    executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
  });
  const page = await browser.newPage({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
  });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') pageErrors.push(message.text());
  });

  await page.goto(`${pathToFileURL(path.join(HERE, 'index.html')).href}?capture=1&t=0`);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() =>
    Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))),
  );

  const layout = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    fonts: document.fonts.status,
    total: window.__PROMO_TOTAL__,
  }));
  if (layout.width !== WIDTH || layout.height !== HEIGHT || layout.total !== DURATION) {
    throw new Error(`Unexpected stage ${JSON.stringify(layout)}`);
  }

  for (let frame = 0; frame < TOTAL_FRAMES; frame += 1) {
    await page.evaluate((t) => window.__renderAt(t), frame / FPS);
    await page.screenshot({
      path: path.join(FRAMES, `frame-${String(frame).padStart(5, '0')}.jpg`),
      type: 'jpeg',
      quality: 94,
    });
    if (frame % 150 === 0) process.stdout.write(`frame ${frame}/${TOTAL_FRAMES}\n`);
  }

  // Poster: the settled intro composition, before any text enters the scene transition.
  await page.evaluate(() => window.__renderAt(3.55));
  await page.waitForTimeout(100);
  await page.screenshot({
    path: path.join(OUT, 'poster.jpg'),
    type: 'jpeg',
    quality: 94,
  });
  await browser.close();

  if (pageErrors.length) throw new Error(`Page errors: ${pageErrors.join(' | ')}`);

  const input = ['-y', '-framerate', String(FPS), '-start_number', '0', '-i', path.join(FRAMES, 'frame-%05d.jpg')];
  execFileSync(
    'ffmpeg',
    [
      ...input,
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '18',
      '-profile:v',
      'high',
      '-vf',
      'scale=in_range=full:out_range=tv,format=yuv420p',
      '-pix_fmt',
      'yuv420p',
      '-color_range',
      'tv',
      '-movflags',
      '+faststart',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-colorspace',
      'bt709',
      path.join(OUT, 'final.mp4'),
    ],
    { stdio: 'inherit' },
  );
  execFileSync(
    'ffmpeg',
    [
      ...input,
      '-c:v',
      'libvpx-vp9',
      '-crf',
      '32',
      '-b:v',
      '0',
      '-deadline',
      'good',
      '-cpu-used',
      '2',
      '-row-mt',
      '1',
      '-pix_fmt',
      'yuv420p',
      path.join(OUT, 'final.webm'),
    ],
    { stdio: 'inherit' },
  );
  console.log(`Rendered ${TOTAL_FRAMES} frames → ${OUT}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
