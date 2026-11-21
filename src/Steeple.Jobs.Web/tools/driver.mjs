// What every browser tool here shares: finding Puppeteer, the frame sizes, and
// the guard that keeps a driven page from opening the mail app. Read
// tools/HARNESS.md first.

import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
const require = createRequire(import.meta.url);

// The venue site already carries puppeteer; this project does not add a second copy.
export function loadPuppeteer() {
  for (const from of [ROOT, path.resolve(ROOT, '../Steeple.Web.v2')]) {
    try {
      return require(require.resolve('puppeteer', { paths: [from] }));
    } catch { /* try the next place */ }
  }
  throw new Error('puppeteer not found: run npm install in src/Steeple.Web.v2');
}

export const FRAMES = {
  desktop: { width: 1440, height: 900, mobile: false },
  laptop: { width: 1024, height: 768, mobile: false },
  phone: { width: 390, height: 844, mobile: true },
  narrow: { width: 360, height: 740, mobile: true },
};

export function frameOf(name) {
  if (FRAMES[name]) return FRAMES[name];
  const custom = /^(\d+)x(\d+)$/.exec(name);
  if (custom) return { width: Number(custom[1]), height: Number(custom[2]), mobile: Number(custom[1]) <= 860 };
  throw new Error(`unknown frame: ${name}`);
}

// A signed-out page asks for a session once and is told there is none
// (data/session.js in the venue project). That 401 is the answer, not a fault.
export const EXPECTED_401 = /\/api\/v1\/auth\/refresh$/;

// Headless Chrome hands mailto:/tel:/sms: links to the OS, which opens real drafts in the
// owner's mail app. Block them before any page script runs.
export async function blockExternalProtocols(page) {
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
