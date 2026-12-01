import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { sitemapText, robotsText } from './build-seo.mjs';
const routes = JSON.parse(await readFile(new URL('../seo/routes.json', import.meta.url), 'utf8'));
const origin='https://www.abzalinnovation.com';
const escape = s => s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
for (const route of routes) {
  const html=await readFile(`dist/${route.path==='/' ? 'index.html' : route.file}`, 'utf8');
  const head=html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];
  assert(head, route.path);
  assert.equal((head.match(/<title\b/g)||[]).length,1,route.path+' title count');
  assert(head.includes(`<title>${escape(route.title)}</title>`),route.path+' title');
  assert.equal((head.match(/rel="canonical"/g)||[]).length,1,route.path+' canonical count');
  assert(head.includes(`rel="canonical" href="${origin+route.path}"`),route.path+' canonical');
  for(const key of ['description','robots','og:title','og:description','og:url','og:image','twitter:card','twitter:title','twitter:description','twitter:image']) {
    assert.equal((head.match(new RegExp(`(?:name|property)="${key}"`,'g'))||[]).length,1,route.path+' '+key);
  }
  assert(head.includes('content="index,follow"'),route.path+' robots');
  const schemas=[...head.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1]));
  assert(schemas.some(s=>s.url===origin+route.path),route.path+' page JSON-LD');
  if(route.path==='/studio-kids') {
    const book=schemas.find(s=>s.hasPart?.['@type']==='Book')?.hasPart;
    assert(book?.author?.name==='Nayeem Abzal');
    assert(book?.sameAs==='https://www.amazon.com/dp/B0H8DYCHCF');
    assert(html.includes('id="kindle"') && html.includes(book.sameAs),'Book schema must match visible content');
    assert(html.includes('enchanted-paintbrushes-kindle.webp'),'Book cover');
  }
}
for(const file of ['404.html','legacy-shell.html']) {
  const html=await readFile('dist/'+file,'utf8');
  const head=html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)[1];
  assert(head.includes('content="noindex,follow"'));
  assert(!head.includes('rel="canonical"'));
}
assert.equal(await readFile('dist/sitemap.xml','utf8'),sitemapText());
assert.equal(await readFile('dist/robots.txt','utf8'),robotsText);
console.log(`PASS: ${routes.length} route heads, Book JSON-LD, crawl files, and noindex fallback.`);
