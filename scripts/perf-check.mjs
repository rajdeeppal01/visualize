// SPEC §6's two browser health checks, measured rather than asserted in prose:
// LCP under 2.5s at p75, and zero layout shift from image loading.
//
//   npm run perf                              # five cold loads, desktop and mobile
//   npm run perf -- --runs 9 --scroll 5
//   npm run perf -- --viewport desktop --net fast3g
//   npm run perf -- --base https://…          # against a hosted app
//   npm run perf -- --control unreserved      # take the reserved boxes away
//   npm run perf -- --control textshift       # move something that is not an image
//
// Each run is a throwaway browser profile with the cache disabled, because the
// number that matters is the one a first visit pays, not the one a warm tab
// enjoys. The visitor id is deliberately not browser-shaped so these loads stay
// out of the replay's sample of real people, and each run resets and calibrates
// that visitor first: an uncalibrated uid opens on the 18-image onboarding grid,
// whose LCP is not the feed's, and a uid that is never reset exhausts the corpus
// and ends up timing out on an honest empty feed instead of a slow one.
//
// The shift rail measures geometry, not the browser's CLS, because Chrome cannot
// see the failure it is supposed to catch. A layout shift is only attributed to
// a node that carries no CSS animation, and every card here does (`pin-rise`
// with `both` fill, so the animation stays attached after it ends). Proved on
// the page: a control that resized picture boxes by 82px inside the window, at
// every scroll position, at 1.6Mbps and unthrottled, in a fresh context and in
// the default one, produced zero `layout-shift` entries while the same observer
// on a plain page with one paragraph reported one. So the harness samples the
// boxes itself, in `offsetTop`/`offsetHeight` — layout coordinates that a
// compositor transform cannot fake — and charges a jump to the pictures only
// when a frame that holds one changed height while a visitor had it on screen.
//
// The browser's own CLS is still collected and printed as a second witness, and
// still fails the run when Chrome itself blames a picture box.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const arg = (name, fallback) => {
  const index = process.argv.indexOf('--' + name);
  const value = process.argv[index + 1];
  return index > -1 && value && !value.startsWith('--') ? value : fallback;
};

const BASE = arg('base', 'http://localhost:3010');
const CHROME = arg('chrome', process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe');
const RUNS = Math.max(3, Number.parseInt(arg('runs', '5'), 10) || 5);
const SCROLL = Math.max(0, Number.parseInt(arg('scroll', '3'), 10) || 3);
const LCP_BUDGET = Number.parseInt(arg('lcp', '2500'), 10) || 2500;

// Nothing is throttled by default because the dev server answers from the same
// machine; a throttled pass is the one that resembles a visitor on a phone.
const NETWORKS = {
  none: null,
  fast3g: { latency: 150, download: (1.6 * 1024 * 1024) / 8, upload: (750 * 1024) / 8 },
  slow3g: { latency: 2000, download: (400 * 1024) / 8, upload: (400 * 1024) / 8 }
};
const NETWORK_NAME = arg('net', 'none');
const NETWORK = NETWORKS[NETWORK_NAME];
if (NETWORK_NAME !== 'none' && !NETWORK) {
  throw new Error(`unknown network profile '${NETWORK_NAME}' — use none, fast3g or slow3g`);
}

const VIEWPORTS =
  arg('viewport', 'both') === 'desktop'
    ? [{ name: 'desktop', width: 1440, height: 1000 }]
    : arg('viewport', 'both') === 'mobile'
      ? [{ name: 'mobile', width: 390, height: 844 }]
      : [
          { name: 'desktop', width: 1440, height: 1000 },
          { name: 'mobile', width: 390, height: 844 }
        ];

// A rail nobody has seen fail is a claim, not a check. `--control` breaks the
// page on purpose in the two directions that matter, so the attribution is
// proved both ways instead of asserted. Both were written against probes rather
// than guesses: collapsing a frame to *zero* height moves nothing (an invisible
// box has no previous rect and nothing to push), hiding the landing to drag the
// grid into the window rewrites LCP, and a margin on the wordmark is absorbed by
// the landing that centres it. So the picture control makes the box visible but
// the wrong size until the picture arrives, and the text control pushes cards
// down from inside their own column, where a visitor can see them move.
const CONTROLS = {
  unreserved: `
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '.pin-frame{aspect-ratio:auto!important;height:140px!important}' +
        '.pin-card.is-loaded .pin-frame{height:auto!important}' +
        '.pin-media{position:static!important}' +
        '.pin-media img{opacity:1!important;transform:none!important;width:100%!important;height:auto!important}';
      document.head.appendChild(style);
      // Two reservations sit under the promise — the frame's aspect-ratio and
      // the img's width/height attributes — and either one alone keeps the box
      // honest. Both have to go for the grid to jump.
      setInterval(() => {
        for (const img of document.querySelectorAll('.pin-media img')) {
          img.removeAttribute('width');
          img.removeAttribute('height');
        }
      }, 50);
    });
  `,
  // The other direction: something that is not an image moving the grid while a
  // visitor is looking at it. A banner is inserted inside each column, so the
  // cards below it slide — a real, visible jump that no picture caused, which
  // the rail has to name and must not charge to image loading. Inserted into
  // the column rather than above the grid, because the landing is its own
  // viewport: a block before the grid moves the grid below the fold, where no
  // shift is anyone's business, and the wordmark cannot be moved at all — the
  // landing centres it, so margins on it or on its h1 are absorbed.
  textshift: `
    document.addEventListener('DOMContentLoaded', () => {
      const insert = () => {
        const cols = [...document.querySelectorAll('.masonry-col')];
        if (!cols.length) {
          // The page renders after boot; a push attempted on an empty shell
          // would prove nothing at all.
          if (performance.now() < 20000) setTimeout(insert, 150);
          return;
        }
        for (const col of cols) {
          const bar = document.createElement('div');
          bar.textContent = 'a banner that has nothing to do with images';
          bar.style.cssText = 'height:260px;background:#c00;color:#fff';
          col.insertBefore(bar, col.firstChild);
        }
      };
      setTimeout(insert, 1400);
      // The harness scrolls on its own schedule, so insert again until a pass
      // lands with the grid in the window.
      setTimeout(insert, 2600);
      setTimeout(insert, 3800);
    });
  `
};
const CONTROL_NAME = arg('control', '');
const CONTROL = CONTROL_NAME ? CONTROLS[CONTROL_NAME] : '';
if (CONTROL_NAME && !CONTROL) {
  throw new Error(`unknown control '${CONTROL_NAME}' — use unreserved or textshift`);
}

// Runs before the app's own code, so the first paint is inside the window.
// Buffered observers are what make this readable after the load instead of only
// during it.
const COLLECTOR = `
  window.__perf = { lcp: 0, lcpWhat: '', firstImage: 0, shifts: [], jumps: [], other: [] };

  const label = (node) => {
    if (!node) return 'unknown';
    if (node.nodeType !== 1) return '#' + (node.nodeName || 'node');
    const cls = String(node.className || '').trim().split(/\\s+/).filter(Boolean).slice(0, 2).join('.');
    return node.tagName.toLowerCase() + (cls ? '.' + cls : '');
  };

  new PerformanceObserver((list) => {
    const entry = list.getEntries().pop();
    if (!entry) return;
    window.__perf.lcp = entry.startTime;
    window.__perf.lcpWhat = entry.element ? label(entry.element) : entry.url ? entry.url.split('/').pop() : 'unknown';
  }).observe({ type: 'largest-contentful-paint', buffered: true });

  // The browser's LCP is whatever painted largest, and on this page that is the
  // landing wordmark: the grid starts below the fold. The number a visual feed
  // cares about is when a picture was actually on screen, so watch for that too.
  const imagePainted = () => {
    const onScreen = [...document.querySelectorAll('.pin-card.is-loaded img')].find((node) => {
      const box = node.getBoundingClientRect();
      return node.naturalWidth > 0 && box.top < window.innerHeight && box.bottom > 0;
    });
    if (onScreen) {
      window.__perf.firstImage = performance.now();
      return;
    }
    requestAnimationFrame(imagePainted);
  };
  requestAnimationFrame(imagePainted);

  // Second witness: what Chrome itself charges the page for. Attribution here is
  // limited by the animation rule above, so a zero from this rail is not proof —
  // but a non-zero that names a picture box is.
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.value <= 0) continue;
      const sources = (entry.sources || []).map((source) => {
        const node = source.node;
        const holdsPicture = Boolean(
          node && node.nodeType === 1 && node.matches('img, .pin-media, .pin-frame, .pin-card')
        );
        const resized = Math.round(source.previousRect.height) !== Math.round(source.newRect.height);
        return {
          what: label(node),
          fromImages: holdsPicture && resized,
          moved: Math.round(source.previousRect.top) + '->' + Math.round(source.newRect.top),
          height: Math.round(source.previousRect.height) + '->' + Math.round(source.newRect.height)
        };
      });
      window.__perf.shifts.push({
        value: entry.value,
        at: entry.startTime,
        duringInput: entry.hadRecentInput,
        sources: sources.slice(0, 6)
      });
    }
  }).observe({ type: 'layout-shift', buffered: true });

  // The gated rail. Every 100ms, read the boxes in layout coordinates and
  // compare them with what the same box measured on the previous sample while
  // the visitor could see it.
  //
  //   offsetHeight of a .pin-frame growing  = a picture arrived into a box that
  //                                          was not its size, and everything
  //                                          below it in that column moved;
  //                                          this is the failure SPEC §6 names.
  //   offsetTop of a card or of the grid or the wordmark moving, with no frame
  //   growing in the same sample            = something else reflowed — a font,
  //                                          a header, a string of text. Named,
  //                                          reported, and never charged to the
  //                                          images.
  //
  // A box that was off screen on either sample is nobody's shift, and a box seen
  // for the first time only gets its baseline recorded.
  const RESIZE_PX = 4;
  const MOVE_PX = 24;
  const memory = new Map();
  const SENTINELS = '.landing-word, .landing-mark, .masonry';

  const onScreen = (node, rect) => {
    const box = rect || node.getBoundingClientRect();
    return box.height > 8 && box.bottom > 8 && box.top < window.innerHeight - 8;
  };

  const note = (kind, at, px, what) => {
    const list = kind === 'image' ? window.__perf.jumps : window.__perf.other;
    list.push({ at, px, what });
  };

  const sample = () => {
    const at = Math.round(performance.now());
    let imagePx = 0;
    let imageCount = 0;
    let movedPx = 0;
    let movedCount = 0;

    for (const card of document.querySelectorAll('.pin-card')) {
      const rect = card.getBoundingClientRect();
      const visible = onScreen(card, rect);
      const frame = card.querySelector('.pin-frame');
      const previous = memory.get(card);
      if (previous && previous.visible && visible) {
        if (frame) {
          const grew = frame.offsetHeight - previous.frameHeight;
          if (Math.abs(grew) > RESIZE_PX) {
            imageCount += 1;
            imagePx = Math.max(imagePx, Math.abs(grew));
          }
        }
        // A card that slid down its own column while no frame grew was pushed by
        // something that is not a picture. Report it, but never as image loading.
        const slid = Math.abs(card.offsetTop - previous.top);
        if (slid > RESIZE_PX) {
          movedCount += 1;
          movedPx = Math.max(movedPx, slid);
        }
      }
      memory.set(card, {
        visible,
        top: card.offsetTop,
        frameHeight: frame ? frame.offsetHeight : 0
      });
    }

    if (imagePx) note('image', at, imagePx, imageCount + ' picture box(es) resized while on screen');

    for (const node of document.querySelectorAll(SENTINELS)) {
      if (!onScreen(node)) {
        memory.set(node, { visible: false, top: node.offsetTop });
        continue;
      }
      const previous = memory.get(node);
      // Only the top edge of a sentinel is a shift. The grid getting taller is
      // the next page arriving below the fold, which moved nothing anyone was
      // looking at.
      if (previous && previous.visible && Math.abs(node.offsetTop - previous.top) > MOVE_PX) {
        note('other', at, Math.abs(node.offsetTop - previous.top), label(node) + ' moved');
      }
      memory.set(node, { visible: true, top: node.offsetTop });
    }

    if (!imagePx && movedCount) {
      note('other', at, movedPx, 'cards slid with no picture box resizing');
    }
  };
  setInterval(sample, 100);
`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const percentile = (values, fraction) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.round(fraction * (sorted.length - 1)))];
};

const CALIBRATION_PICKS = JSON.parse(
  readFileSync(path.join(process.cwd(), 'data', 'calibration.json'), 'utf8')
).pinIds.slice(0, 3);

const POST = (route, body) =>
  fetch(BASE + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });

// Every run starts from the same first visit: calibrated, nothing seen yet.
async function prepare(uid) {
  const cleared = await POST('/api/reset', { uid });
  if (!cleared.ok) throw new Error(`could not clear the ${uid} perf profile: ${cleared.status}`);
  const calibrated = await POST('/api/calibrate', { uid, pinIds: CALIBRATION_PICKS });
  if (!calibrated.ok) throw new Error(`could not calibrate the ${uid} perf profile: ${calibrated.status}`);
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const lines = [];
const failures = [];
const unreserved = [];

try {
  for (const viewport of VIEWPORTS) {
    const lcp = [];
    const firstImage = [];
    let cards = 0;
    let grew = 0;
    let lcpWhat = '';
    let jumpRuns = 0;
    let worstJump = 0;
    let cls = 0;
    let clsImages = 0;
    let followingInput = 0;
    const otherCauses = new Map();

    for (let run = 1; run <= RUNS; run++) {
      await prepare(`perf_${viewport.name}`);
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      let before = 0;
      let measured;

      try {
        await page.setViewport({ width: viewport.width, height: viewport.height });
        // A warm cache hides the cost of the thing this product is made of.
        await page.setCacheEnabled(false);
        if (NETWORK) {
          const cdp = await page.createCDPSession();
          await cdp.send('Network.enable');
          await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: NETWORK.latency,
            downloadThroughput: NETWORK.download,
            uploadThroughput: NETWORK.upload
          });
        }
        await page.evaluateOnNewDocument(
          (uid, collector, control) => {
            localStorage.setItem('visualize.uid', uid);
            localStorage.setItem('visualize.theme', 'light');
            // eslint-disable-next-line no-eval
            (0, eval)(collector);
            // eslint-disable-next-line no-eval
            if (control) (0, eval)(control);
          },
          `perf_${viewport.name}`,
          COLLECTOR,
          CONTROL
        );

        await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.pin-card', { timeout: 30000 });
        // The first page has to be on screen before the number is comparable.
        await page.waitForFunction(
          () => document.querySelectorAll('.pin-card.is-loaded').length >= 6,
          { timeout: 30000 }
        );
        before = await page.evaluate(() => document.querySelectorAll('.pin-card').length);

        for (let step = 0; step < SCROLL; step++) {
          await page.evaluate(() => window.scrollBy(0, window.innerHeight * 2));
          await sleep(1200);
        }

        measured = await page.evaluate(() => ({
          lcp: window.__perf.lcp,
          lcpWhat: window.__perf.lcpWhat,
          firstImage: window.__perf.firstImage,
          shifts: window.__perf.shifts,
          jumps: window.__perf.jumps,
          other: window.__perf.other,
          cards: document.querySelectorAll('.pin-card').length,
          // The reason a feed of images can promise no shift: every frame
          // reserves its own box before a byte of the picture arrives. If that
          // stops being true, this is the first rail to know.
          unreserved: [...document.querySelectorAll('.pin-card')].filter((card) => {
            const frame = card.querySelector('.pin-frame');
            const img = card.querySelector('img');
            if (!frame || !img) return true;
            const ratio = getComputedStyle(frame).aspectRatio;
            return ratio === 'auto' || ratio === 'normal' || !img.getAttribute('width') || !img.getAttribute('height');
          }).length
        }));
      } catch (error) {
        // A run that never got its first page is a failure to report, not a
        // stack trace that hides the four runs that did.
        failures.push(`${viewport.name} run ${run}: ${String(error.message ?? error).split('\n')[0]}`);
      } finally {
        await page.close().catch(() => undefined);
        await context.close().catch(() => undefined);
      }
      if (!measured) continue;

      lcp.push(measured.lcp);
      if (measured.firstImage > 0) firstImage.push(measured.firstImage);
      lcpWhat = measured.lcpWhat;
      cards = measured.cards;
      grew = measured.cards - before;

      for (const jump of measured.jumps) {
        jumpRuns += 1;
        worstJump = Math.max(worstJump, jump.px);
        lines.push(
          `  ${viewport.name} run ${run}: grid jumped ${jump.px}px from image loading at ${jump.at}ms — ${jump.what}`
        );
      }
      for (const move of measured.other) {
        otherCauses.set(move.what, Math.max(otherCauses.get(move.what) ?? 0, move.px));
      }

      for (const entry of measured.shifts) {
        // A shift that follows an input within 500ms is the visitor moving the
        // page, not the feed serving it, and the web-vitals definition leaves it
        // out. These runs scroll programmatically, so this stays honest for the
        // hosted pass where a tap can land mid-load.
        if (entry.duringInput) {
          followingInput += 1;
          continue;
        }
        cls += entry.value;
        const imageCaused = entry.sources.filter((source) => source.fromImages);
        if (imageCaused.length) {
          clsImages += entry.value;
          lines.push(
            `  ${viewport.name} run ${run}: Chrome charges ${entry.value.toFixed(4)} to image loading at ` +
              `${Math.round(entry.at)}ms — ${imageCaused.map((s) => `${s.what} height ${s.height}`).join(', ')}`
          );
        }
      }

      if (measured.unreserved > 0) {
        unreserved.push(`${viewport.name} run ${run}: ${measured.unreserved} cards without a reserved box`);
      }
    }

    if (!lcp.length) {
      failures.push(`${viewport.name}: none of the ${RUNS} cold loads reached a loaded page`);
      continue;
    }

    const p75 = percentile(lcp, 0.75);
    const named = [...otherCauses.entries()].sort((a, b) => b[1] - a[1]);
    lines.push(
      `  ${viewport.name.padEnd(7)} ${RUNS} cold loads (${NETWORK_NAME}) · LCP median ${percentile(lcp, 0.5).toFixed(0)}ms, ` +
        `p75 ${p75.toFixed(0)}ms, slowest ${Math.max(...lcp).toFixed(0)}ms · largest element: ${lcpWhat || 'unknown'}`
    );
    lines.push(
      firstImage.length
        ? `  ${viewport.name.padEnd(7)} first picture on screen: median ${percentile(firstImage, 0.5).toFixed(0)}ms, ` +
            `p75 ${percentile(firstImage, 0.75).toFixed(0)}ms, slowest ${Math.max(...firstImage).toFixed(0)}ms · ` +
            `${cards} cards on the page after ${grew} more loaded past the fold`
        : `  ${viewport.name.padEnd(7)} a cold load never put a picture in the window`
    );
    lines.push(
      `  ${viewport.name.padEnd(7)} jump from image loading: ${jumpRuns ? `${jumpRuns} sample(s), worst ${worstJump}px` : 'none'} · ` +
        (named.length
          ? `not from images: ${named.slice(0, 4).map(([what, px]) => `${what} ${px}px`).join(', ')}`
          : 'nothing else on screen moved') +
        ` · Chrome CLS ${cls.toFixed(4)}${clsImages ? `, ${clsImages.toFixed(4)} charged to pictures` : ''}` +
        (followingInput ? ` (${followingInput} excluded as following input)` : '')
    );

    if (p75 >= LCP_BUDGET) failures.push(`${viewport.name}: LCP p75 ${p75.toFixed(0)}ms over the ${LCP_BUDGET}ms budget`);
    if (!firstImage.length) failures.push(`${viewport.name}: a cold load never put a picture in the window`);
    if (jumpRuns) {
      failures.push(
        `${viewport.name}: the grid jumped ${worstJump}px from image loading on ${jumpRuns} sample(s), budget is no jump at all`
      );
    }
    if (clsImages > 0) {
      failures.push(`${viewport.name}: Chrome attributed ${clsImages.toFixed(4)} of CLS to a picture box`);
    }
  }

  if (unreserved.length) {
    failures.push(`${unreserved.length} run(s) served cards with no reserved box: ${unreserved.join(' | ')}`);
  }
} finally {
  await browser.close();
}

// Leave no perf visitor behind in the store.
try {
  for (const viewport of VIEWPORTS) await POST('/api/reset', { uid: `perf_${viewport.name}` });
} catch {
  // A reset that failed leaves a test profile behind, not a broken run.
}

console.log(
  '\nperf: ' +
    BASE +
    (NETWORK ? ` · ${NETWORK_NAME}` : ' · unthrottled') +
    (CONTROL_NAME ? ` · control: ${CONTROL_NAME}` : '')
);
console.log(lines.join('\n'));
console.log(
  failures.length
    ? "\nFAIL — SPEC §6's browser health checks did not hold.\n" + failures.map((line) => '  ' + line).join('\n') + '\n'
    : `\nPASS — LCP under ${LCP_BUDGET}ms at p75, a picture on screen every run, no reserved box missing, and no jump from image loading.\n`
);
// Not process.exit(): on Windows, leaving the loop while a socket or a browser
// handle is still closing aborts inside libuv after the report has printed.
process.exitCode = failures.length ? 1 : 0;
