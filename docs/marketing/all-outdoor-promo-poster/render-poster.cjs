// Render poster.html to Facebook-ready images without adding a build dependency.
// Run with Playwright resolvable on NODE_PATH. Set CHROMIUM_EXECUTABLE if the
// installed Playwright build does not match an available Chromium binary.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const dir = __dirname;
const root = path.resolve(dir, '../../..');
const outputBase = path.join(dir, 'all-outdoor-promo-poster-1080x1350');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  const file = path.join(root, pathname);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.CHROMIUM_EXECUTABLE }
      : {}),
  });
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1350 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(
    `http://127.0.0.1:${port}/docs/marketing/all-outdoor-promo-poster/poster.html`,
    { waitUntil: 'networkidle', timeout: 60_000 },
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images).map((image) =>
        image.complete
          ? null
          : new Promise((resolve) => {
              image.onload = resolve;
              image.onerror = resolve;
            }),
      ),
    );
  });
  await page.waitForTimeout(400);

  const audit = await page.evaluate(() => {
    const poster = document.querySelector('.poster').getBoundingClientRect();
    const clippedText = Array.from(
      document.querySelectorAll('.poster h1,.poster h2,.poster h3,.poster p,.poster span'),
    )
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.left < 0 || rect.right > 1080 || rect.top < 0 || rect.bottom > 1350;
      })
      .map((element) => element.textContent.trim());
    return {
      poster: { width: poster.width, height: poster.height },
      document: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      },
      fonts: Array.from(document.fonts).map((font) => ({
        family: font.family,
        status: font.status,
      })),
      brokenImages: Array.from(document.images)
        .filter((image) => !image.complete || image.naturalWidth === 0)
        .map((image) => image.getAttribute('src')),
      clippedText,
    };
  });

  if (
    audit.poster.width !== 1080 ||
    audit.poster.height !== 1350 ||
    audit.document.width !== 1080 ||
    audit.document.height !== 1350 ||
    audit.brokenImages.length > 0 ||
    audit.clippedText.length > 0 ||
    errors.length > 0
  ) {
    throw new Error(`Poster audit failed: ${JSON.stringify({ audit, errors })}`);
  }

  await page.screenshot({ path: `${outputBase}.png`, fullPage: false });
  await page.screenshot({
    path: `${outputBase}.jpg`,
    type: 'jpeg',
    quality: 92,
    fullPage: false,
  });
  console.log(JSON.stringify({ saved: [`${outputBase}.png`, `${outputBase}.jpg`], audit }, null, 2));

  await page.close();
  await browser.close();
  server.close();
})().catch((error) => {
  server.close();
  console.error(error.stack || error);
  process.exitCode = 1;
});
