import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const ORIGIN = 'https://www.abzalinnovation.com';
const manifest = JSON.parse(await readFile(new URL('../seo/routes.json', import.meta.url), 'utf8'));
const book = {
  '@type': 'Book',
  '@id': `${ORIGIN}/studio-kids#kindle`,
  url: `${ORIGIN}/studio-kids#kindle`,
  name: 'The Kingdom of Living Colors: Amaya & Amelia’s Adventures in a World of Color',
  author: { '@type': 'Person', name: 'Nayeem Abzal' },
  description: 'Two sisters discover enchanted paintbrushes and step into a world where colors come alive.',
  isPartOf: { '@type': 'BookSeries', name: 'The Enchanted Paintbrushes' },
  bookEdition: 'Kindle edition',
  bookFormat: 'https://schema.org/EBook',
  inLanguage: 'en',
  image: `${ORIGIN}/showcase/enchanted-paintbrushes-kindle.webp`,
  sameAs: 'https://www.amazon.com/dp/B0H8DYCHCF',
};
const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const jsonLd = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const tag = (attr, key, value) => `<meta ${attr}="${key}" content="${escapeHtml(value)}">`;
const managedMeta = /^(?:description|robots|og:.*|twitter:.*)$/i;
function stripHead(head) {
  // Keep CSS, scripts, charset, viewport, icons, theme-color and existing organization/site schema.
  return head.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\b[^>]*>/gi, markup => {
      const key = markup.match(/\b(?:name|property)\s*=\s*["']([^"']+)["']/i)?.[1];
      return key && managedMeta.test(key) ? '' : markup;
    })
    .replace(/<link\b[^>]*>/gi, markup => /\brel\s*=\s*["']canonical["']/i.test(markup) ? '' : markup);
}
function changeHead(html, fn) {
  let count = 0;
  const result = html.replace(/(<head\b[^>]*>)([\s\S]*?)(<\/head>)/gi, (_, open, head, close) => {
    count++;
    return open + fn(stripHead(head)) + close;
  });
  assert.equal(count, 1, 'Expected exactly one head');
  return result;
}
function pageMarkup(route) {
  const url = ORIGIN + route.path;
  const image = ORIGIN + (route.image ?? '/abzal-logo.jpg');
  const alt = route.imageAlt ?? 'Abzal Innovation logo';
  const schema = {
    '@context': 'https://schema.org',
    '@type': route.path === '/contact' || route.path === '/one-better/support' ? 'ContactPage' : 'WebPage',
    '@id': url + '#webpage',
    url, name: route.title, description: route.description,
    isPartOf: { '@type': 'WebSite', name: 'Abzal Innovation', url: ORIGIN + '/' },
    ...(route.path === '/studio-kids' ? { hasPart: book } : {}),
  };
  return '\n' + [
    `<title>${escapeHtml(route.title)}</title>`,
    tag('name', 'description', route.description),
    tag('name', 'robots', 'index,follow'),
    `<link rel="canonical" href="${escapeHtml(url)}">`,
    tag('property', 'og:type', 'website'),
    tag('property', 'og:site_name', 'Abzal Innovation'),
    tag('property', 'og:locale', 'en_US'),
    tag('property', 'og:title', route.title),
    tag('property', 'og:description', route.description),
    tag('property', 'og:url', url),
    tag('property', 'og:image', image),
    tag('property', 'og:image:alt', alt),
    ...(route.imageWidth ? [tag('property', 'og:image:width', route.imageWidth), tag('property', 'og:image:height', route.imageHeight)] : []),
    tag('name', 'twitter:card', 'summary'),
    tag('name', 'twitter:title', route.title),
    tag('name', 'twitter:description', route.description),
    tag('name', 'twitter:image', image),
    tag('name', 'twitter:image:alt', alt),
    `<script type="application/ld+json" data-seo-static="true"${route.schemaId ? ` data-page-schema="${escapeHtml(route.schemaId)}"` : ''}>${jsonLd(schema)}</script>`,
  ].join('\n') + '\n';
}
export function sitemapText() {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    manifest.map(route => `  <url><loc>${escapeHtml(ORIGIN + route.path)}</loc></url>\n`).join('') + '</urlset>\n';
}
export const robotsText = `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`;

export async function buildSeo(dist = 'dist') {
  assert.equal(new Set(manifest.map(r => r.path)).size, manifest.length, 'Duplicate canonical paths');
  assert.equal(new Set(manifest.map(r => r.title)).size, manifest.length, 'Duplicate titles');
  assert.equal(new Set(manifest.map(r => r.file)).size, manifest.length, 'Duplicate output files');
  assert.equal(manifest.filter(r => r.path === '/').length, 1, 'Missing root');
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const router = await readFile(new URL('../src/router.ts', import.meta.url), 'utf8');
  const pathsInRouter = router.match(/const DOCUMENT_ROUTES = new Set\(\[([\s\S]*?)\]\);/)?.[1] ?? '';
  assert(!config.rewrites.some(r => r.source === '/(.*)'), 'Unrestricted legacy rewrite would create soft 404s');
  for (const route of manifest) {
    assert(pathsInRouter.includes(JSON.stringify(route.path)), `Missing document navigation: ${route.path}`);
    assert(route.path === '/' || config.rewrites.some(r => r.source === route.path && r.destination === '/' + route.file), `Missing rewrite: ${route.path}`);
    assert(/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(route.path), 'Invalid path');
    assert(/^(?:showcase|seo-pages)\/[a-z0-9-]+\.html$/.test(route.file), 'Invalid output filename');
    await access(join(dist, (route.image ?? '/abzal-logo.jpg').slice(1)));
  }
  // Compare generated crawl files with tracked copies; fail closed on drift.
  assert.equal(await readFile(new URL('../public/sitemap.xml', import.meta.url), 'utf8'), sitemapText(), 'Regenerate public/sitemap.xml from manifest');
  assert.equal(await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8'), robotsText, 'robots.txt mismatch');
  const shell = await readFile(join(dist, 'legacy-shell.html'), 'utf8');
  for (const route of manifest) {
    const dest = join(dist, route.file);
    const original = route.kind === 'showcase' ? await readFile(dest, 'utf8') : shell;
    const html = changeHead(original, head => head + pageMarkup(route));
    assert.equal(html.slice(html.indexOf('</head>') + 7), original.slice(original.indexOf('</head>') + 7), `Body modified: ${route.path}`);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, html);
  }
  // Direct access to the generic shell is not indexable. Vercel uses 404.html for unknown paths.
  const missing = changeHead(shell, head => head + '\n<title>Page not found | Abzal Innovation</title>\n' + tag('name','robots','noindex,follow') + '\n');
  await writeFile(join(dist, 'legacy-shell.html'), missing);
  await writeFile(join(dist, '404.html'), missing);
  await writeFile(join(dist, 'robots.txt'), robotsText);
  await writeFile(join(dist, 'sitemap.xml'), sitemapText());
  console.log(`SEO: ${manifest.length} canonical heads; crawl files and noindex 404 prepared.`);
}
