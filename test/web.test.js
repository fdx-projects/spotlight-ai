'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseFeed, fromBing, fromGoogle, mergeNews } = require('../src/web');

const BING = `<?xml version="1.0"?><rss xmlns:News="https://www.bing.com/news/search"><channel><title>x</title>
<item><title>Storm closes the harbour &amp; the bridge</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;url=https%3a%2f%2fexample.org%2fnews%2fstorm&amp;c=1</link><description>High winds closed the harbour on Friday &#8211; ferries are &lt;b&gt;cancelled&lt;/b&gt;.</description><pubDate>Sat, 12 Dec 2026 06:20:00 GMT</pubDate><News:Source>Example Daily</News:Source></item>
<item><title>No address here</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss</link><description>d</description><pubDate>not a date</pubDate><News:Source>Other</News:Source></item>
<item><title>Bad address</title><link>http://www.bing.com/news/apiclick.aspx?url=javascript%3aalert(1)</link><description>d</description><pubDate>Sat, 12 Dec 2026 06:20:00 GMT</pubDate></item>
</channel></rss>`;

const GOOGLE = `<rss><channel>
<item><title>Storm closes the harbour and the bridge - Wire Service</title><link>https://news.google.com/rss/articles/abc</link><pubDate>Sat, 12 Dec 2026 09:18:01 GMT</pubDate><description>&lt;a href="https://news.google.com/rss/articles/abc"&gt;Storm&lt;/a&gt;</description><source url="https://wire.example">Wire Service</source></item>
<item><title><![CDATA[Ferries cancelled after storm - Coast Radio]]></title><link>https://news.google.com/rss/articles/def</link><pubDate>Fri, 11 Dec 2026 20:00:00 GMT</pubDate><source url="https://coast.example">Coast Radio</source></item>
</channel></rss>`;

test('the Bing news feed: the real address, plain text, source and date', () => {
  const items = fromBing(parseFeed(BING));
  assert.strictEqual(items.length, 3);
  assert.deepStrictEqual(items[0], {
    title: 'Storm closes the harbour & the bridge',
    url: 'https://example.org/news/storm',
    source: 'Example Daily',
    date: Date.parse('Sat, 12 Dec 2026 06:20:00 GMT'),
    snippet: 'High winds closed the harbour on Friday – ferries are cancelled .',
  });
  assert.strictEqual(items[1].url, ''); // no article address: kept as a headline
  assert.strictEqual(items[1].date, 0);
  assert.strictEqual(items[2].url, ''); // only http and https addresses are passed on
});

test('the Google news feed: headline without the source, no address', () => {
  const items = fromGoogle(parseFeed(GOOGLE));
  assert.deepStrictEqual(items.map((r) => [r.title, r.source, r.url]), [
    ['Storm closes the harbour and the bridge', 'Wire Service', ''],
    ['Ferries cancelled after storm', 'Coast Radio', ''],
  ]);
});

test('both feeds as one list: readable articles first, the same story once', () => {
  const merged = mergeNews(fromBing(parseFeed(BING)), fromGoogle(parseFeed(GOOGLE)));
  assert.deepStrictEqual(merged.map((r) => r.title), ['Storm closes the harbour & the bridge', 'No address here', 'Bad address', 'Storm closes the harbour and the bridge', 'Ferries cancelled after storm']);
  const many = Array.from({ length: 30 }, (_, i) => ({ title: `Story number ${i}`, url: '', source: '', date: 0, snippet: '' }));
  assert.strictEqual(mergeNews(many.slice(0, 15), many.slice(15)).length, 10);
  assert.strictEqual(mergeNews([many[0], many[0]], [many[0]]).length, 1);
});

test('a feed that is not a feed gives nothing', () => {
  assert.deepStrictEqual(parseFeed('<html><body>Sign in</body></html>'), []);
  assert.deepStrictEqual(fromBing(parseFeed('')), []);
});

test('search services: Brave and Tavily are asked in their own way and give the same kind of result', async () => {
  const http = require('node:http');
  const web = require('../src/web');
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, brave: req.headers['x-subscription-token'], bearer: req.headers.authorization, body });
      const key = req.headers['x-subscription-token'] || String(req.headers.authorization || '').replace('Bearer ', '');
      if (key === 'bad') { res.writeHead(401); return res.end('{}'); }
      if (key === 'spent') { res.writeHead(432); return res.end('{}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(req.method === 'POST'
        ? JSON.stringify({ results: [{ title: 'Harbour shop', url: 'https://example.org/shop', content: 'Rope and <b>anchors</b> in stock.', score: 0.9 }, { title: 'No address', url: 'ftp://x' }] })
        : JSON.stringify({ web: { results: [{ title: 'Harbour <strong>guide</strong>', url: 'https://example.org/guide', description: 'Opening hours &amp; prices.' }] } }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.SPOTLIGHT_AI_SEARCH_URL = `http://127.0.0.1:${server.address().port}/search`;
  try {
    assert.deepStrictEqual(await web.searchWeb('harbour rope', 'k1', null, 'brave'), [{ title: 'Harbour guide', url: 'https://example.org/guide', snippet: 'Opening hours & prices.' }]);
    assert.strictEqual(seen[0].method, 'GET');
    assert.strictEqual(seen[0].brave, 'k1');
    assert.match(seen[0].url, /q=harbour%20rope/);

    assert.deepStrictEqual(await web.searchWeb('harbour rope', 'tvly-k2', null, 'tavily'), [{ title: 'Harbour shop', url: 'https://example.org/shop', snippet: 'Rope and anchors in stock.' }]);
    assert.strictEqual(seen[1].method, 'POST');
    assert.strictEqual(seen[1].bearer, 'Bearer tvly-k2');
    assert.strictEqual(seen[1].brave, undefined);
    assert.strictEqual(JSON.parse(seen[1].body).query, 'harbour rope');

    const all = await web.search('harbour rope', { key: 'tvly-k2', service: 'tavily' });
    assert.strictEqual(all.covered, 'web');
    assert.strictEqual(all.results[0].url, 'https://example.org/shop');

    await assert.rejects(web.searchWeb('x', 'bad', null, 'tavily'), /rejected the key/);
    await assert.rejects(web.searchWeb('x', 'spent', null, 'tavily'), /request limit/);
  } finally {
    delete process.env.SPOTLIGHT_AI_SEARCH_URL;
    server.close();
  }
  // a Tavily key says what it is, whatever the form says; other keys follow the choice
  assert.strictEqual(web.serviceFor('tvly-abc', 'brave'), 'tavily');
  assert.strictEqual(web.serviceFor('BSAabc', 'brave'), 'brave');
  assert.strictEqual(web.serviceFor('abc', 'tavily'), 'tavily');
  assert.strictEqual(web.serviceFor('abc', 'nonsense'), 'brave');
});

test('reading a page: a short "are you a robot" page is not passed off as the page', () => {
  const { isRobotCheck } = require('../src/web');
  assert.strictEqual(isRobotCheck('Robot or human?', 'Robot or human?\nActivate and hold the button to confirm that you’re human. Thank You!\nTerms of Use'), true);
  assert.strictEqual(isRobotCheck('Just a moment...', 'Checking your browser before accessing the shop.'), true);
  assert.strictEqual(isRobotCheck('Harbour rope, 10 m', 'Harbour rope, 10 m. In stock. 12.50. Free delivery over 50.'), false);
  // a long article that mentions the word is a real page
  assert.strictEqual(isRobotCheck('How CAPTCHA works', 'A captcha is a test. '.repeat(120)), false);
});

test('pictures: found through the search service or Wikimedia Commons, and only real pictures from the open web are fetched', async () => {
  const http = require('node:http');
  const web = require('../src/web');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const seen = [];
  let base = '';
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    seen.push({ method: req.method, path: url.pathname, q: url.searchParams.get('q') || url.searchParams.get('gsrsearch'), brave: req.headers['x-subscription-token'], agent: req.headers['user-agent'] });
    const send = (type, body, status = 200) => { res.writeHead(status, { 'Content-Type': type }); res.end(body); };
    if (url.pathname === '/a.png') return send('image/png', png);
    if (url.pathname === '/page.html') return send('text/html', '<p>not a picture</p>');
    if (url.pathname === '/drawing.svg') return send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>');
    if (url.pathname === '/big.png') return send('image/png', Buffer.alloc(5000));
    if (url.pathname === '/gone.png') return send('image/png', png, 404);
    if (req.headers['x-subscription-token'] === 'bad') return send('application/json', '{}', 401);
    if (req.headers['x-subscription-token'] === 'small-plan') return send('application/json', '{"error":{"code":"OPTION_NOT_IN_PLAN"}}', 400);
    if (req.headers['x-subscription-token']) {
      return send('application/json', JSON.stringify({ results: [
        { title: 'Blue <b>estate</b> car', url: 'https://cars.example/blue', thumbnail: { src: `${base}/a.png` }, properties: { url: `${base}/a.png?full` } },
        { title: 'On this PC', url: 'https://cars.example/x', thumbnail: { src: 'http://127.0.0.1:9/a.png' }, properties: { url: 'http://127.0.0.1:9/a.png' } },
        { title: 'A file', url: 'https://cars.example/y', thumbnail: { src: 'file:///C:/x.png' }, properties: { url: 'file:///C:/x.png' } },
        { title: 'Same again', url: 'https://cars.example/blue2', thumbnail: { src: `${base}/a.png` }, properties: { url: `${base}/a.png?full` } },
      ] }));
    }
    // Wikimedia Commons
    const width = url.searchParams.get('iiurlwidth');
    return send('application/json', JSON.stringify({ query: { pages: {
      2: { pageid: 2, index: 2, title: 'File:Grey_estate_car.jpg', imageinfo: [{ mime: 'image/jpeg', thumburl: `${base}/a.png?w=${width}&n=2`, url: `${base}/original.jpg`, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Grey_estate_car.jpg' }] },
      1: { pageid: 1, index: 1, title: 'File:Red estate car.png', imageinfo: [{ mime: 'image/png', thumburl: `${base}/a.png?w=${width}&n=1`, url: `${base}/original.png`, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Red_estate_car.png' }] },
      3: { pageid: 3, index: 3, title: 'File:Brochure.pdf', imageinfo: [{ mime: 'application/pdf', thumburl: `${base}/a.png?n=3`, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Brochure.pdf' }] },
      4: { pageid: 4, index: 4, title: 'File:Logo.svg', imageinfo: [{ mime: 'image/svg+xml', thumburl: `${base}/a.png?n=4`, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Logo.svg' }] },
    } } }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  process.env.SPOTLIGHT_AI_IMAGES_URL = `${base}/search`;
  try {
    // with a key: the search service, asked with the key; addresses on this PC and files are dropped, doubles too
    const keyed = await web.searchImages('estate car', { key: 'k1', service: 'brave' });
    assert.strictEqual(keyed.from, 'Brave Search');
    assert.deepStrictEqual(keyed.images, [{ title: 'Blue estate car', page: 'https://cars.example/blue', thumb: `${base}/a.png`, full: `${base}/a.png?full`, host: 'cars.example' }]);
    assert.deepStrictEqual([seen[0].q, seen[0].brave], ['estate car', 'k1']);
    await assert.rejects(web.searchImages('estate car', { key: 'bad', service: 'brave' }), /rejected the key/);
    assert.strictEqual((await web.searchImages('estate car', { key: 'small-plan', service: 'brave' })).from, 'Wikimedia Commons'); // a key whose plan has no picture search
    // without one: Wikimedia Commons, in its own order, pictures only, a small and a large address each
    seen.length = 0;
    const free = await web.searchImages('estate car', {});
    assert.strictEqual(free.from, 'Wikimedia Commons');
    assert.deepStrictEqual(free.images.map((p) => [p.title, p.thumb.split('?')[1], p.full.split('?')[1], p.host]), [['Red estate car', 'w=480&n=1', 'w=1600&n=1', 'commons.wikimedia.org'], ['Grey estate car', 'w=480&n=2', 'w=1600&n=2', 'commons.wikimedia.org']]);
    assert.ok(seen.every((s) => s.q === 'estate car' && /SpotlightAI/.test(s.agent))); // Wikimedia asks programs to say what they are
    // fetching: a picture comes back as a data address; anything else comes back empty
    assert.strictEqual(await web.fetchPicture(`${base}/a.png`), `data:image/png;base64,${png.toString('base64')}`);
    for (const not of ['/page.html', '/drawing.svg', '/gone.png']) assert.strictEqual(await web.fetchPicture(`${base}${not}`), '', not);
    assert.strictEqual(await web.fetchPicture(`${base}/big.png`, 1000), ''); // larger than allowed
    assert.strictEqual(await web.fetchPicture(`${base}/big.png`, 6000).then((d) => d.length > 100), true);
  } finally {
    delete process.env.SPOTLIGHT_AI_IMAGES_URL;
    await new Promise((ok) => server.close(ok));
  }
  // the open web only: https and a real host name
  for (const ok of ['https://upload.wikimedia.org/a.jpg', 'https://imgs.search.brave.com/x']) assert.strictEqual(web.publicAddress(ok), true, ok);
  for (const no of ['http://example.org/a.jpg', 'https://localhost/a.jpg', 'https://127.0.0.1/a.jpg', 'https://192.168.1.10/a.jpg', 'https://[::1]/a.jpg', 'https://nas.local/a.jpg', 'https://printer/a.jpg', 'file:///C:/a.jpg', 'data:image/png;base64,AAAA', 'javascript:alert(1)', '']) assert.strictEqual(web.publicAddress(no), false, no);
  assert.strictEqual(await web.fetchPicture(`${base}/a.png`), ''); // the stand-in is gone: an address on this PC is not fetched
});

// ---- look-alike pictures (picture search returns the same poster from many sites)
const { pictureHash, hashDistance, distinctPictures } = require('../src/web');
/** A 9x8 bitmap drawn by f(x, y) -> brightness 0..255, as Electron's toBitmap gives it (blue, green, red, alpha). */
const drawn = (f) => Buffer.from(Array.from({ length: 72 }, (_, i) => { const v = Math.max(0, Math.min(255, Math.round(f(i % 9, Math.floor(i / 9))))); return [v, v, v, 255]; }).flat());
const poster = (x, y) => 128 + 90 * Math.sin(x * 1.3 + y * 0.7) + 20 * Math.cos(y * 2.1);
const posterSmaller = (x, y) => poster(x, y) * 0.9 + 12 + ((x * 7 + y * 3) % 5) - 2; // darker copy with compression noise
const scene = (x, y) => 40 + 25 * x + 10 * ((y * 5) % 3);
const crowd = (x, y) => ((x * 31 + y * 17) % 11) * 22;

test('the same picture at another size or quality has nearly the same fingerprint; other pictures do not', () => {
  assert.ok(hashDistance(pictureHash(drawn(poster)), pictureHash(drawn(posterSmaller))) <= 10);
  assert.ok(hashDistance(pictureHash(drawn(poster)), pictureHash(drawn(scene))) > 10);
  assert.ok(hashDistance(pictureHash(drawn(poster)), pictureHash(drawn(crowd))) > 10);
});

test('look-alikes are left out, and pictures already shown come last', () => {
  const p = (id, f) => ({ id, hash: f ? pictureHash(drawn(f)) : null });
  const list = [p('poster', poster), p('poster again', posterSmaller), p('scene', scene), p('unreadable'), p('crowd', crowd)];
  assert.deepStrictEqual(distinctPictures(list).items.map((x) => x.id), ['poster', 'scene', 'unreadable', 'crowd']);
  // "more pictures": the poster and the scene were shown before
  const shown = [pictureHash(drawn(poster)), pictureHash(drawn(scene))];
  const more = [p('poster from another site', posterSmaller), p('scene', scene), p('crowd', crowd), p('unreadable'), p('fourth', (x, y) => 255 - scene(x, y))];
  assert.deepStrictEqual(distinctPictures(more, { shown }), { items: [more[2], more[3], more[4]], repeated: 0 });
  // too few new ones: the old ones fill the grid, after the new
  const r = distinctPictures([p('poster', posterSmaller), p('crowd', crowd)], { shown });
  assert.deepStrictEqual(r.items.map((x) => x.id), ['crowd', 'poster']);
  assert.strictEqual(r.repeated, 1);
});
