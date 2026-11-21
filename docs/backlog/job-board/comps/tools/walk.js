#!/usr/bin/env node
/*
 * Blind walkthrough driver: use a prototype the way a person would, by looking at the
 * screen and pressing things, without reading its code.
 *
 *   node tools/walk.js --proto d --frame phone --session walk/d-task1.json
 *
 * The session file is a JSON array of actions. Every run opens the prototype fresh at its
 * arrival screen and replays the whole array, so to take one more step, append one action
 * and run again.
 *
 *   {"click": [x, y]}        press at a point (a tap on phone frames); CSS pixels
 *   {"type": "some text"}    type into whatever has focus
 *   {"key": "Enter"}         press a key (Enter, Escape, Tab, Backspace, ArrowDown ...)
 *   {"scroll": [x, y, dy]}   scroll by dy pixels with the pointer at x,y (dy > 0 is down)
 *   {"back": true}           the browser's back button
 *   {"wait": 800}            wait
 *
 * If a press opens a file picker, a sample résumé PDF is chosen for you.
 *
 * Output: a 1x screenshot at walk/<session-name>-<number of actions>.png, what your last
 * press landed on, and the visible things a person could press, with their centres.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const puppeteer = require('/Users/jeremy/projects/steeple/src/Steeple.Web.v2/node_modules/puppeteer');

const ROOT = path.resolve(__dirname, '..');
const FRAMES = {
  desktop: { width: 1440, height: 900, mobile: false },
  phone: { width: 390, height: 844, mobile: true },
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

function args() {
  const out = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, '')] = argv[i + 1];
  return out;
}

function describeAt(x, y) {
  let el = document.elementFromPoint(x, y);
  if (!el) return 'nothing';
  const pressable = el.closest('a[href], button, [role="button"], [role="tab"], [role="option"], input, select, textarea, label, summary, [tabindex]');
  const target = pressable || el;
  const text = (target.innerText || target.value || target.getAttribute('aria-label') || target.getAttribute('placeholder') || '')
    .trim().replace(/\s+/g, ' ').slice(0, 70);
  return `${pressable ? target.tagName.toLowerCase() : 'plain ' + target.tagName.toLowerCase()}${text ? ` "${text}"` : ''}`;
}

function visibleControls() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const seen = new Set();
  const out = [];
  const selector = 'a[href], button, [role="button"], [role="tab"], [role="option"], input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
  for (const el of document.querySelectorAll(selector)) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0 || el.disabled) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) continue;
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    if (cx < 0 || cy < 0 || cx > vw || cy > vh) continue;
    const top = document.elementFromPoint(cx, cy);
    if (!top || !(el === top || el.contains(top) || top.contains(el))) continue;
    let label = (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '')
      .trim().replace(/\s+/g, ' ').slice(0, 70);
    if (!label) continue;
    const kind = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? 'field' : el.tagName === 'SELECT' ? 'menu' : el.tagName === 'A' ? 'link' : 'button';
    const key = `${label}@${cx},${cy}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`${kind} "${label}" at (${cx}, ${cy})`);
  }
  const scroller = document.scrollingElement;
  return {
    controls: out.slice(0, 70),
    more: Math.max(0, out.length - 70),
    pageScroll: `${Math.round(scroller.scrollTop)} of ${Math.max(0, scroller.scrollHeight - vh)}`,
    focus: document.activeElement && document.activeElement !== document.body
      ? `${document.activeElement.tagName.toLowerCase()} "${(document.activeElement.getAttribute('placeholder') || document.activeElement.getAttribute('aria-label') || document.activeElement.innerText || '').trim().slice(0, 50)}"`
      : 'nothing',
  };
}

async function main() {
  const a = args();
  const frame = FRAMES[a.frame];
  if (!frame) throw new Error('--frame must be desktop or phone');
  if (!['d', 'e', 's'].includes(a.proto)) throw new Error('--proto must be d, e or s');
  const sessionPath = path.resolve(ROOT, a.session);
  const actions = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
  const name = path.basename(sessionPath, '.json');
  const outDir = path.join(ROOT, 'walk');
  fs.mkdirSync(outDir, { recursive: true });

  const resume = path.join(ROOT, 'tools', 'sample-resume.pdf');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'steeple-walk-profile-'));
  let browser;
  try {
    browser = await puppeteer.launch({ headless: true, userDataDir: profile, args: ['--allow-file-access-from-files', '--hide-scrollbars'] });
    const page = await browser.newPage();
    const notes = [];
    await blockExternalProtocols(page);
    page.on('dialog', async (dialog) => { notes.push(`a ${dialog.type()} box appeared: "${dialog.message().slice(0, 120)}" (accepted)`); await dialog.accept().catch(() => {}); });
    page.on('pageerror', (err) => notes.push(`page error: ${String(err.message).slice(0, 120)}`));
    await page.setViewport({ width: frame.width, height: frame.height, deviceScaleFactor: 1, isMobile: frame.mobile, hasTouch: frame.mobile });
    const base = process.env.STEEPLE_COMP_BASE;
    const start = base ? `${base.replace(/\/$/, '')}/${a.proto}/index.html` : pathToFileURL(path.join(ROOT, a.proto, 'index.html')).href;
    await page.goto(start, { waitUntil: 'load', timeout: 30000 });
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 8000 }).catch(() => {});

    let landed = 'no press yet';
    for (const action of actions) {
      if (action.click) {
        const [x, y] = action.click;
        landed = await page.evaluate(describeAt, x, y);
        const chooser = page.waitForFileChooser({ timeout: 700 }).catch(() => null);
        if (frame.mobile) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
        const picked = await chooser;
        if (picked) { await picked.accept([resume]); notes.push('a file picker opened; sample-resume.pdf was chosen'); }
        await new Promise((r) => setTimeout(r, 450));
      } else if (action.type !== undefined) {
        await page.keyboard.type(String(action.type), { delay: 10 });
        await new Promise((r) => setTimeout(r, 300));
      } else if (action.key) {
        await page.keyboard.press(action.key);
        await new Promise((r) => setTimeout(r, 300));
      } else if (action.scroll) {
        const [x, y, dy] = action.scroll;
        await page.mouse.move(x, y);
        await page.mouse.wheel({ deltaY: dy });
        await new Promise((r) => setTimeout(r, 350));
      } else if (action.back) {
        await page.goBack({ waitUntil: 'load', timeout: 5000 }).catch(() => notes.push('back did nothing'));
        await new Promise((r) => setTimeout(r, 400));
      } else if (action.wait) {
        await new Promise((r) => setTimeout(r, Number(action.wait)));
      } else {
        throw new Error(`unknown action: ${JSON.stringify(action)}`);
      }
    }
    await page.waitForNetworkIdle({ idleTime: 400, timeout: 5000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 900));

    const shot = path.join(outDir, `${name}-${actions.length}.png`);
    await page.screenshot({ path: shot });
    const state = await page.evaluate(visibleControls);
    console.log(`screenshot: ${shot}`);
    console.log(`frame: ${a.frame} ${frame.width}x${frame.height}; actions replayed: ${actions.length}`);
    console.log(`your last press landed on: ${landed}`);
    console.log(`focus is on: ${state.focus}; page scrolled ${state.pageScroll}`);
    for (const note of notes) console.log(`note: ${note}`);
    console.log('things you can press right now:');
    for (const line of state.controls) console.log(`  ${line}`);
    if (state.more) console.log(`  ... and ${state.more} more`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

main().catch((err) => { console.error(`FAILED: ${err.message}`); process.exit(1); });
