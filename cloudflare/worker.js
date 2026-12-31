// Point d'entrée Cloudflare : API, pages SEO et fichiers du site.
import { api, publicRest } from './backend.js';
const product = require('./ssr/product');
const shop = require('./ssr/shop');
const sitemap = require('./ssr/sitemap');

const SECURITY = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), payment=(), usb=(), geolocation=(self)',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://maps.googleapis.com https://maps.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; worker-src 'self' blob:; connect-src 'self' https://api.emailjs.com https://maps.googleapis.com https://*.googleapis.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
};
const LEGAL = {
  '/mentions-legales': '/legal/mentions-legales.html',
  '/conditions': '/legal/conditions.html',
  '/confidentialite': '/legal/confidentialite.html'
};

function secure(response) {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY)) r.headers.set(k, v);
  return r;
}

// Fait tourner une page écrite au format (req, res)
async function runPage(handler, request, url, query) {
  const headers = new Headers();
  let body = null;
  const res = {
    statusCode: 200,
    setHeader: (k, v) => headers.set(k, v),
    end: (b) => { body = b === undefined ? null : b; }
  };
  await handler({ headers: { host: url.host }, query }, res);
  if (request.method === 'HEAD' || res.statusCode === 301) body = null;
  return new Response(body, { status: res.statusCode, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.startsWith('/api/')) return secure(await api(request, env));
    globalThis.__REST = (query) => publicRest(env.DB, query);
    const asset = (p) => env.ASSETS.fetch(new Request(new URL(p, url), request));

    if (path === '/index.html') return secure(new Response(null, { status: 308, headers: { Location: '/' } }));
    if (path === '/') return secure(await asset('/index.html'));
    if (LEGAL[path]) return secure(await asset(LEGAL[path]));

    const m = path.match(/^\/(p|boutique)\/([^/]+)\/?$/);
    if (m || path === '/sitemap.xml') {
      const page = await env.ASSETS.fetch(new URL('/index.html', url));
      globalThis.__INDEX_HTML = await page.text();
      const handler = !m ? sitemap : m[1] === 'p' ? product : shop;
      return secure(await runPage(handler, request, url, m ? { slug: decodeURIComponent(m[2]) } : {}));
    }
    return secure(await env.ASSETS.fetch(request));
  }
};
