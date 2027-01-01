// Render video.html at a deterministic 30 fps and mux the original soundtrack.
//
// Requires Node, ffmpeg/ffprobe on PATH, Playwright resolvable on NODE_PATH,
// and a Chromium build. If the Playwright version does not match its bundled
// browser, pass CHROMIUM_EXECUTABLE (the poster renderer uses the same switch).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { once } = require('events');
const { chromium } = require('playwright');

const dir = __dirname;
const root = path.resolve(dir, '../../..');
const pageFile = path.join(dir, 'video.html');
const audioFile = path.join(dir, 'all-outdoor-promo-ad-20s-audio.wav');
const outputFile = path.join(dir, 'all-outdoor-promo-ad-20s-1080x1350.mp4');
const FPS = 30;
const DURATION = 20;
const FRAME_COUNT = FPS * DURATION;
const WIDTH = 1080;
const HEIGHT = 1350;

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

function ffprobeJson(file) {
  const out = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration,size,bit_rate:stream=index,codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels',
      '-of',
      'json',
      file,
    ],
    { encoding: 'utf8' },
  );
  return JSON.parse(out);
}

(async () => {
  if (!fs.existsSync(audioFile)) throw new Error(`Missing audio: ${audioFile}`);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.CHROMIUM_EXECUTABLE }
      : {}),
  });
  const page = await browser.newPage({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
  });
  const pageErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') pageErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto(`http://127.0.0.1:${port}/docs/marketing/all-outdoor-promo-video/video.html`, {
    waitUntil: 'networkidle',
    timeout: 60_000,
  });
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

  const preflight = await page.evaluate(() => ({
    duration: window.VIDEO_DURATION,
    fonts: Array.from(document.fonts).map((font) => ({
      family: font.family,
      status: font.status,
    })),
    brokenImages: Array.from(document.images)
      .filter((image) => !image.complete || image.naturalWidth === 0)
      .map((image) => image.getAttribute('src')),
    stage: (() => {
      const rect = document.querySelector('.stage').getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    })(),
  }));
  if (
    preflight.duration !== DURATION ||
    preflight.stage.width !== WIDTH ||
    preflight.stage.height !== HEIGHT ||
    preflight.brokenImages.length ||
    preflight.fonts.some((font) => font.status !== 'loaded') ||
    pageErrors.length
  ) {
    throw new Error(`Preflight failed: ${JSON.stringify({ preflight, pageErrors })}`);
  }

  // Sample the middle of each scene (after the entrance motion settles).
  const settledTimes = [1.5, 4.9, 6.65, 9.1, 12.0, 15.5, 19.2];
  const layoutAudit = [];
  for (const time of settledTimes) {
    await page.evaluate((value) => window.seekVideoTime(value), time);
    layoutAudit.push(
      await page.evaluate((value) => {
        const visible = Array.from(document.querySelectorAll('.scene'))
          .filter((scene) => getComputedStyle(scene).visibility === 'visible')
          .filter((scene) => Number(getComputedStyle(scene).opacity) > 0.9);
        const scene = visible[visible.length - 1];
        if (!scene) return { time: value, error: 'No visible scene' };
        const clipped = Array.from(scene.querySelectorAll('h1,h2,h3,p,.story-line,.hook-line,.cta-url'))
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && (rect.left < -1 || rect.right > 1081 || rect.top < -1 || rect.bottom > 1351);
          })
          .map((element) => element.textContent.trim().replace(/\s+/g, ' ').slice(0, 60));
        return { time: value, scene: scene.dataset.scene, clipped };
      }, time),
    );
  }
  const clippedFrames = layoutAudit.filter((entry) => entry.error || entry.clipped.length);
  if (clippedFrames.length) {
    throw new Error(`Layout audit failed: ${JSON.stringify(clippedFrames)}`);
  }

  console.log('Preflight OK:', JSON.stringify(preflight));
  console.log('Rendering', FRAME_COUNT, 'frames at', FPS, 'fps...');

  const ffmpeg = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'warning',
      '-y',
      '-f',
      'image2pipe',
      '-framerate',
      String(FPS),
      '-i',
      'pipe:0',
      '-i',
      audioFile,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '17',
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(FPS),
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      String(DURATION),
      '-movflags',
      '+faststart',
      '-metadata',
      'title=ALL Outdoor — Gear up. Get outside.',
      '-metadata',
      'comment=20 second Facebook promo video for ALL Outdoor.',
      outputFile,
    ],
    { stdio: ['pipe', 'ignore', 'pipe'] },
  );
  let ffmpegError = '';
  ffmpeg.stderr.on('data', (chunk) => {
    ffmpegError += chunk.toString();
  });

  const started = Date.now();
  for (let frame = 0; frame < FRAME_COUNT; frame += 1) {
    await page.evaluate((time) => window.seekVideoTime(time), frame / FPS);
    const png = await page.screenshot({ type: 'png', fullPage: false, caret: 'hide' });
    if (!ffmpeg.stdin.write(png)) await once(ffmpeg.stdin, 'drain');
    if (frame > 0 && frame % 60 === 0) {
      const elapsed = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`  ${frame}/${FRAME_COUNT} frames (${elapsed}s)`);
    }
  }
  ffmpeg.stdin.end();
  const [exitCode] = await once(ffmpeg, 'close');
  if (exitCode !== 0) throw new Error(`ffmpeg failed (${exitCode}): ${ffmpegError}`);
  if (pageErrors.length) throw new Error(`Page errors: ${JSON.stringify(pageErrors)}`);

  await page.close();
  await browser.close();
  server.close();

  const info = ffprobeJson(outputFile);
  const video = info.streams.find((stream) => stream.codec_type === 'video');
  const audio = info.streams.find((stream) => stream.codec_type === 'audio');
  if (
    !video ||
    !audio ||
    video.width !== WIDTH ||
    video.height !== HEIGHT ||
    Math.abs(Number(info.format.duration) - DURATION) > 0.08
  ) {
    throw new Error(`Output check failed: ${JSON.stringify(info)}`);
  }

  console.log(
    JSON.stringify(
      {
        saved: outputFile,
        bytes: fs.statSync(outputFile).size,
        duration: Number(info.format.duration),
        video: {
          codec: video.codec_name,
          width: video.width,
          height: video.height,
          frameRate: video.r_frame_rate,
        },
        audio: {
          codec: audio.codec_name,
          sampleRate: audio.sample_rate,
          channels: audio.channels,
        },
        renderSeconds: Number(((Date.now() - started) / 1000).toFixed(1)),
      },
      null,
      2,
    ),
  );
})().catch((error) => {
  server.close();
  console.error(error.stack || error);
  process.exitCode = 1;
});
