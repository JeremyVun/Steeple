#!/usr/bin/env node
/*
 * Comp screenshot instrument.
 *
 *   node tools/shoot.js <page.html> --name d-browse-list --frame desktop \
 *        [--query "s=browse-list"] [--do "click:#map-toggle | wait:400"] \
 *        [--count ".jd-row"] [--full]
 *   node tools/shoot.js --batch shots.json
 *
 * Batch file: [{ "file": "d/index.html", "name": "d-browse-list", "frame": "desktop",
 *                "query": "s=browse-list", "do": "...", "count": ".jd-row", "full": false }]
 * Relative files resolve against the workshop root.
 *
 * Steps (--do), separated by " | ":
 *   click:<selector>      real mouse click      tap:<selector>   real touch tap
 *   type:<selector>=<text>                      press:<Key>
 *   scroll:<selector>=<y> (selector "window" scrolls the page)
 *   waitfor:<selector>    wait:<ms>             eval:<javascript>
 *   back:1                the browser's back button
 *
 * Saves shots/<name>--<frame>.png at 2x and appends one line to shots/report.jsonl.
 * Refuses to save if the viewport does not match the frame. Exit code 1 on any refusal
 * or failed step.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const puppeteer = require('/Users/jeremy/projects/steeple/src/Steeple.Web.v2/node_modules/puppeteer');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'shots');
const MIN_TAP = 44;

const FRAMES = {
  desktop: { width: 1440, height: 900, mobile: false },
  phone: { width: 390, height: 844, mobile: true },
  narrow: { width: 360, height: 740, mobile: true },
};

// Headless Chrome hands mailto:/tel:/sms: links to the OS, which opens real drafts in the
// owner's mail app. Block them before any page script runs.
async function blockExternalProtocols(page) {
  await page.evaluateOnNewDocument(() => {
    const external = /^(mailto|tel|sms):/i;
    document.addEventListener('click', (event) => {
      const link = event.target && event.target.closest && event.target.closest('a[href]');
      if (link && external.test(link.getAttribute('href') || '')) {
        event.preventDefault();
        window.__blockedExternal = (window.__blockedExternal || 0) + 1;
      }
    }, true);
    if (window.navigation) {
      window.navigation.addEventListener('navigate', (event) => {
        if (external.test(event.destination.url) && event.cancelable) {
          event.preventDefault();
          window.__blockedExternal = (window.__blockedExternal || 0) + 1;
        }
      });
    }
    const open = window.open;
    window.open = function (url, ...rest) {
      if (external.test(String(url || ''))) { window.__blockedExternal = (window.__blockedExternal || 0) + 1; return null; }
      return open.call(window, url, ...rest);
    };
  });
}

function parseArgs(argv) {
  const job = {};
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--full') job.full = true;
    else if (arg.startsWith('--')) { job[arg.slice(2)] = argv[i + 1]; i += 1; }
    else rest.push(arg);
  }
  if (rest[0]) job.file = rest[0];
  return job;
}

function parseSteps(text) {
  if (!text) return [];
  return text.split(' | ').map((raw) => {
    const step = raw.trim();
    const colon = step.indexOf(':');
    const action = step.slice(0, colon);
    const body = step.slice(colon + 1);
    if (action === 'type' || action === 'scroll') {
      const eq = body.indexOf('=');
      return { action, selector: body.slice(0, eq), value: body.slice(eq + 1) };
    }
    return { action, selector: body, value: body };
  });
}

async function runStep(page, step) {
  switch (step.action) {
    case 'click':
      await page.waitForSelector(step.selector, { visible: true, timeout: 5000 });
      await page.click(step.selector);
      break;
    case 'tap':
      await page.waitForSelector(step.selector, { visible: true, timeout: 5000 });
      await page.tap(step.selector);
      break;
    case 'type':
      await page.waitForSelector(step.selector, { visible: true, timeout: 5000 });
      await page.type(step.selector, step.value);
      break;
    case 'press':
      await page.keyboard.press(step.value);
      break;
    case 'scroll':
      await page.evaluate((selector, y) => {
        const target = selector === 'window' ? document.scrollingElement : document.querySelector(selector);
        if (!target) throw new Error(`scroll target not found: ${selector}`);
        target.scrollTop = y === 'end' ? target.scrollHeight : Number(y);
      }, step.selector, step.value);
      break;
    case 'waitfor':
      await page.waitForSelector(step.selector, { visible: true, timeout: 8000 });
      break;
    case 'wait':
      await new Promise((resolve) => setTimeout(resolve, Number(step.value)));
      break;
    case 'back':
      await page.goBack({ waitUntil: 'load', timeout: 5000 }).catch(() => { throw new Error('browser back went nowhere'); });
      break;
    case 'eval':
      await page.evaluate(step.value);
      break;
    default:
      throw new Error(`unknown step: ${step.action}`);
  }
}

function probe(minTap, countSelector) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const describe = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim()
      ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
    const text = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()}${id}${cls}${text ? ` "${text}"` : ''}`;
  };

  const visible = (el) => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
  };

  const clippedByAncestor = (el) => {
    const rect = el.getBoundingClientRect();
    for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {
        const box = node.getBoundingClientRect();
        if (rect.right > box.right + 1 || rect.left < box.left - 1) return true;
      }
    }
    return false;
  };

  const inMap = (el) => !!el.closest('.leaflet-pane, .leaflet-control-attribution');

  const offRight = [];
  const smallTaps = [];
  const spill = [];
  const ellipsis = [];

  for (const el of document.body.querySelectorAll('*')) {
    if (!visible(el) || inMap(el)) continue;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);

    if (rect.right > vw + 1 && !clippedByAncestor(el) && offRight.length < 12) {
      offRight.push(`${describe(el)} right=${Math.round(rect.right)}`);
    }

    const hasOwnText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (hasOwnText && el.scrollWidth > el.clientWidth + 1 && /(hidden|clip)/.test(style.overflowX)) {
      const entry = `${describe(el)} ${el.scrollWidth}>${el.clientWidth}`;
      if (style.textOverflow === 'ellipsis') { if (ellipsis.length < 12) ellipsis.push(entry); }
      else if (spill.length < 12) spill.push(entry);
    }
  }

  const tappable = 'a[href], button, [role="button"], [role="tab"], [role="option"], input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
  for (const el of document.body.querySelectorAll(tappable)) {
    if (!visible(el) || el.closest('.leaflet-control-attribution')) continue;
    const style = getComputedStyle(el);
    if (style.pointerEvents === 'none' || el.disabled) continue;
    if (el.tagName === 'A' && style.display === 'inline' && el.parentElement
      && [...el.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const rect = el.getBoundingClientRect();
    if ((rect.width < minTap - 0.5 || rect.height < minTap - 0.5) && smallTaps.length < 16) {
      smallTaps.push(`${describe(el)} ${Math.round(rect.width)}x${Math.round(rect.height)}`);
    }
  }

  let count = null;
  if (countSelector) {
    const all = [...document.querySelectorAll(countSelector)].filter((el) => {
      const s = getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden';
    });
    const aboveFold = all.filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.height > 0 && rect.top >= 0 && rect.bottom <= vh && rect.left >= 0 && rect.right <= vw;
    });
    count = { selector: countSelector, total: all.length, fullyAboveFold: aboveFold.length };
  }

  return {
    viewport: { width: vw, height: vh, dpr: window.devicePixelRatio },
    pageOverflowX: document.documentElement.scrollWidth - vw,
    scrollY: Math.round(window.scrollY),
    offRight,
    smallTaps,
    spill,
    ellipsis,
    count,
    custom: typeof window.__probe === 'function' ? window.__probe() : null,
  };
}

async function shoot(browser, job) {
  const frame = FRAMES[job.frame || 'desktop'];
  if (!frame) throw new Error(`unknown frame: ${job.frame}`);
  if (!job.file || !job.name) throw new Error('each shot needs a file and a name');

  const file = path.isAbsolute(job.file) ? job.file : path.join(ROOT, job.file);
  // OpenStreetMap serves an "Access blocked" tile to pages with no referrer, which is every
  // file:// page. Set STEEPLE_COMP_BASE (e.g. http://127.0.0.1:8765) to load over http.
  const base = process.env.STEEPLE_COMP_BASE;
  const pageUrl = base ? `${base.replace(/\/$/, '')}/${path.relative(ROOT, file)}` : pathToFileURL(file).href;
  const url = pageUrl + (job.query ? `?${job.query}` : '');
  const page = await browser.newPage();
  const consoleErrors = [];
  await blockExternalProtocols(page);
  const failedRequests = [];

  try {
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 200)); });
    page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${String(err.message).slice(0, 200)}`));
    page.on('requestfailed', (req) => {
      if (!/tile\.openstreetmap\.org/.test(req.url())) failedRequests.push(req.url().slice(0, 160));
    });

    await page.setViewport({
      width: frame.width,
      height: frame.height,
      deviceScaleFactor: 2,
      isMobile: frame.mobile,
      hasTouch: frame.mobile,
    });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: job.motion ? 'no-preference' : 'reduce' }]);
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 8000 }).catch(() => {});
    await page.evaluate(() => document.fonts.ready);

    const steps = parseSteps(job.do);
    for (const step of steps) {
      try { await runStep(page, step); } catch (err) {
        throw new Error(`step "${step.action}:${step.selector}" failed: ${err.message}`);
      }
    }
    if (steps.length) {
      await page.waitForNetworkIdle({ idleTime: 400, timeout: 6000 }).catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    const report = await page.evaluate(probe, MIN_TAP, job.count || null);
    if (report.viewport.width !== frame.width || report.viewport.height !== frame.height) {
      throw new Error(`viewport is ${report.viewport.width}x${report.viewport.height}, wanted ${frame.width}x${frame.height}; not saved`);
    }

    const out = path.join(SHOTS, `${job.name}--${job.frame || 'desktop'}.png`);
    await page.screenshot({ path: out, fullPage: !!job.full, captureBeyondViewport: !!job.full });

    const line = {
      name: job.name, frame: job.frame || 'desktop', file: path.relative(ROOT, file), query: job.query || '',
      steps: job.do || '', shot: path.relative(ROOT, out), ...report, consoleErrors, failedRequests,
    };
    fs.appendFileSync(path.join(SHOTS, 'report.jsonl'), `${JSON.stringify(line)}\n`);
    return line;
  } finally {
    await page.close().catch(() => {});
  }
}

function summarize(line) {
  const flags = [];
  if (line.pageOverflowX > 0) flags.push(`page overflows right by ${line.pageOverflowX}px`);
  if (line.offRight.length) flags.push(`${line.offRight.length} past right edge`);
  if (line.smallTaps.length) flags.push(`${line.smallTaps.length} tap targets under ${MIN_TAP}`);
  if (line.spill.length) flags.push(`${line.spill.length} text spills`);
  if (line.consoleErrors.length) flags.push(`${line.consoleErrors.length} console errors`);
  if (line.failedRequests.length) flags.push(`${line.failedRequests.length} failed requests`);
  const count = line.count ? ` · ${line.count.fullyAboveFold}/${line.count.total} ${line.count.selector} above fold` : '';
  return `${line.name}--${line.frame}: ${flags.length ? flags.join('; ') : 'clean'}${count}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const jobs = args.batch
    ? JSON.parse(fs.readFileSync(path.resolve(args.batch), 'utf8'))
    : [args];

  fs.mkdirSync(SHOTS, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'steeple-comp-profile-'));
  let browser;
  let failed = 0;
  try {
    browser = await puppeteer.launch({
      headless: true,
      userDataDir: profile,
      args: ['--allow-file-access-from-files', '--hide-scrollbars'],
    });
    for (const job of jobs) {
      try {
        const line = await shoot(browser, job);
        console.log(summarize(line));
        for (const key of ['offRight', 'smallTaps', 'spill', 'consoleErrors', 'failedRequests']) {
          for (const item of line[key]) console.log(`    ${key}: ${item}`);
        }
      } catch (err) {
        failed += 1;
        console.error(`${job.name || job.file}--${job.frame || 'desktop'}: FAILED ${err.message}`);
      }
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
  process.exit(failed ? 1 : 0);
}

main();
