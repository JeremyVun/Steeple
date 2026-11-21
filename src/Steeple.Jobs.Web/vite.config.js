// The dev server stands in for nginx (nginx.conf): /api goes to the API, a
// listed role's address gets the API's page for it, the other addresses in
// core/router.js get the app, and the two legal pages come from the venue
// site's copies. One thing is not mirrored: an address with nothing behind it
// (unknown, or a role that is not listed) gets the app here and a 404 from
// nginx, which is the authority on that.

import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const venue = resolve(here, '../Steeple.Web.v2');
const target = process.env.STEEPLE_API_ORIGIN ?? 'http://localhost:5300';

// The same text the venue site serves: one copy to keep current.
const LEGAL = ['terms.html', 'privacy.html'];

function legalPages() {
  let outDir = null;
  const serve = (server) => {
    server.middlewares.use((req, res, next) => {
      const name = (req.url ?? '').split('?')[0].slice(1);
      if (!LEGAL.includes(name)) return next();
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(readFileSync(resolve(venue, 'public', name)));
    });
  };
  return {
    name: 'steeple-legal-pages',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    configureServer: serve,
    closeBundle() {
      mkdirSync(outDir, { recursive: true });
      for (const name of LEGAL) copyFileSync(resolve(venue, 'public', name), resolve(outDir, name));
    },
  };
}

// The API's role page names the built entry files. Here they are the source.
const ENTRIES = {
  '/app.js': ['text/javascript', 'import "/src/main.js";\n'],
  '/app.css': ['text/css', '@import "/src/styles/main.css";\n'],
};

// nginx.conf's role location. Only the API's page for a listed role is passed
// on; any other answer leaves the address to the app, as before.
function rolePages() {
  return {
    name: 'steeple-role-pages',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const [path] = (req.url ?? '').split('?');
        if (ENTRIES[path]) {
          res.setHeader('content-type', ENTRIES[path][0] + '; charset=utf-8');
          res.end(ENTRIES[path][1]);
          return;
        }
        if (req.method !== 'GET' || !/^\/role\/[^/]+$/.test(path)) { next(); return; }
        try {
          const answer = await fetch(target + req.url, { redirect: 'manual' });
          const type = answer.headers.get('content-type') ?? '';
          if (answer.status !== 200 || !type.startsWith('text/html')) { next(); return; }
          res.setHeader('content-type', type);
          res.setHeader('cache-control', 'no-cache');
          res.end(await answer.text());
        } catch {
          next();
        }
      });
    },
  };
}

export default defineConfig({
  base: '/',
  resolve: {
    alias: { '@steeple-data': resolve(venue, 'src/data') },
  },
  plugins: [legalPages(), rolePages()],
  server: {
    port: 5174,
    strictPort: true,
    fs: { allow: [here, resolve(venue, 'src/data')] },
    proxy: {
      '/api': { target, changeOrigin: false },
      '^/(robots\\.txt|sitemap\\.xml)(\\?|$)': { target, changeOrigin: false },
    },
  },
  preview: {
    port: 5174,
    strictPort: true,
    proxy: { '/api': { target, changeOrigin: false } },
  },
  build: {
    // nginx.conf and the API-rendered role page name these two files, so their
    // names are fixed; everything else is hashed under /assets.
    rollupOptions: {
      output: {
        entryFileNames: 'app.js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: (asset) => (asset.names?.some((name) => name === 'index.css' || name === 'app.css')
          ? 'app.css' : 'assets/[name]-[hash][extname]'),
      },
    },
  },
});
