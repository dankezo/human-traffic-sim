// Bundled target twin: a local demo site so anyone can run the full loop
// against localhost immediately. It carries a deliberately simple,
// transparent defense (rate + enumeration + JS-beacon absence) so scorer
// tradeoff reports have something real to measure. It is a test target,
// not a bot-defense product, and says so on its home page.

import http from 'node:http';

const ARTICLE_PARAS = [
  'Synthetic traffic is useful only when its limits are printed on the label. This twin site exists so a simulator can be measured against a target whose behavior is known, page by page, instead of against a production site whose logs nobody can inspect.',
  'A reader who scrolls half of an article and stays for a minute is a different signal from a client that fetches forty records in three seconds. Defenses that cannot tell those apart will either miss the harvest or punish the reader, and usually both in sequence.',
  'Persona models fail when every simulated person shares one typing speed and one dwell median. Population thinking means drawing each person from a distribution with correlation structure, then letting awkward edges appear at their natural rates.',
  'Bot traffic is not one thing. A declared crawler, an uptime monitor, a naive scraper, an adaptive harvester and a coordinated herd differ in cadence, intent and cost imposed. A test that mixes them with ground-truth labels can report false positives and yield in the same table.',
  'The honest ceiling matters. Deep fingerprint surfaces from one host fleet look alike no matter how diverse the declared segments are. A simulator that hides that fact teaches its users the wrong lesson; a simulator that prints it earns trust.',
  'Calibration is a loop, not a launch event. Fit each layer against its best public source, validate on held-out traces, publish the distances where the model misses, and only then move the parameters.',
];

function pageShell(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - Twin Shop</title>
<style>body{font-family:system-ui,sans-serif;margin:0;color:#17202a;background:#f7f8f7}
header{background:#123332;color:#fff;padding:14px 22px}header a{color:#bfe3dd;margin-right:16px}
main{max-width:880px;margin:0 auto;padding:24px 18px 60px}.card{background:#fff;border:1px solid #dde3e0;border-radius:10px;padding:16px;margin:12px 0}
button{background:#14665c;color:#fff;border:0;border-radius:7px;padding:9px 16px;cursor:pointer}
input{padding:9px;border:1px solid #b9c4c0;border-radius:7px;margin:4px 0;width:min(420px,90%)}
a{color:#0f5a50}</style></head><body>
<header><strong>Twin Shop</strong> <nav style="display:inline">
<a href="/">Home</a><a href="/list">Products</a><a href="/article?id=1">Article</a>
<a href="/search">Search</a><a href="/cart">Cart</a><a href="/login">Login</a><a href="/account">Account</a>
</nav></header><main>${body}</main>
<script>
fetch('/beacon',{method:'POST',headers:{'content-type':'application/json'},
body:JSON.stringify({path:location.pathname,ts:Date.now()})}).catch(()=>{});
document.addEventListener('click',function(e){
  fetch('/beacon/click',{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({x:e.clientX,y:e.clientY})}).catch(()=>{});
});
</script></body></html>`;
}

function productCards(page) {
  let html = '';
  for (let i = 1; i <= 12; i++) {
    const id = (page - 1) * 12 + i;
    html += `<div class="card"><a href="/product?id=${id}">Product ${id}</a>
      <p>Everyday item number ${id}, priced for the twin catalogue.</p>
      <button data-record-id="${id}">Add to cart</button></div>`;
  }
  return html;
}

const ROUTES = {
  '/': () => pageShell('Home', `<h1>Twin Shop</h1>
    <p>A local test target for human-traffic-sim. This is a demo twin with a
    simple transparent defense, not a production site and not a bot-defense
    product.</p>${productCards(1)}`),
  '/list': (q) => pageShell('Products', `<h1>Products</h1>${productCards(Number(q.get('page') || 1))}`),
  '/article': (q) => pageShell('Article', `<h1>Article ${q.get('id') || 1}</h1>`
    + ARTICLE_PARAS.map((p) => `<p>${p}</p>`).join('')
    + `<p><a href="/article?id=${Number(q.get('id') || 1) + 1}">Next article</a></p>`),
  '/product': (q) => pageShell('Product', `<div class="card"><h1>Product ${q.get('id') || 1}</h1>
    <p>Detailed description, specifications, delivery notes and returns policy
    for twin catalogue item ${q.get('id') || 1}. Stock, sizing and warranty
    information would live here on a real shop.</p>
    <button data-record-id="${q.get('id') || 1}">Add to cart</button>
    <p><a href="/cart">Go to cart</a></p></div>`),
  '/search': (q) => pageShell('Search', `<h1>Search</h1>
    <form method="get" action="/search"><label>Query
    <input name="q" type="search" value="${(q.get('q') || '').replace(/[<"]/g, '')}"></label>
    <button type="submit">Search</button></form>${productCards(1)}`),
  '/form': () => pageShell('Form', `<h1>Contact form</h1>
    <form method="post" action="/form"><label>Name <input name="name"></label><br>
    <label>Address <input name="address"></label><br>
    <label>Phone <input name="phone"></label><br><button type="submit">Send</button></form>`),
  '/cart': () => pageShell('Cart', `<h1>Cart</h1><div class="card"><p>2 items.</p>
    <a href="/checkout">Checkout</a></div>`),
  '/login': () => pageShell('Login', `<h1>Login</h1>
    <form method="post" action="/login"><label>Email <input name="email" type="email"></label><br>
    <label>Password <input name="password" type="password"></label><br>
    <button type="submit">Sign in</button></form>`),
  '/checkout': () => pageShell('Checkout', `<h1>Checkout</h1>
    <form method="post" action="/checkout"><label>Name <input name="name"></label><br>
    <label>Address <input name="address"></label><br><button type="submit">Place order</button></form>`),
  '/account': () => pageShell('Account', `<h1>Account</h1><div class="card">
    <p>Orders, settings and saved items for the twin account.</p>
    <a href="/form">Update profile</a></div>`),
};

export function createTwin(options = {}) {
  const rateLimitPerMinute = options.rateLimitPerMinute ?? 90;
  const stats = { requests: 0, beacons: 0, clicks: 0, blocked: 0, challenged: 0, byPath: {} };
  const buckets = new Map(); // key -> {times:[], ids:[], beacons:n}

  function defense(req, url) {
    const ipLabel = req.headers['x-hts-ip'] || req.socket.remoteAddress || 'local';
    const sessionLabel = req.headers['x-hts-session'] || 'anon';
    const key = `${ipLabel}|${sessionLabel}`;
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { times: [], ids: [], beacons: 0 };
      buckets.set(key, bucket);
    }
    bucket.times = bucket.times.filter((t) => now - t < 60000);
    bucket.times.push(now);
    const id = Number(url.searchParams.get('id'));
    if (Number.isFinite(id) && id > 0) bucket.ids.push(id);
    let score = 0;
    const reasons = [];
    if (bucket.times.length > rateLimitPerMinute) { score += 55; reasons.push('rate'); }
    else if (bucket.times.length > rateLimitPerMinute * 0.55) { score += 24; reasons.push('rate-elevated'); }
    const recentIds = bucket.ids.slice(-12);
    if (recentIds.length >= 8) {
      const sequential = recentIds.every((v, i) => i === 0 || v > recentIds[i - 1]);
      if (sequential) { score += 30; reasons.push('sequential-enumeration'); }
    }
    if (bucket.times.length >= 10 && bucket.beacons === 0) { score += 22; reasons.push('no-js-beacon'); }
    const ua = req.headers['user-agent'] || '';
    if (/python-requests|curl\/|Go-http-client|axios/.test(ua)) { score += 18; reasons.push('script-ua'); }
    const action = score >= 70 ? 'block' : score >= 42 ? 'challenge' : 'allow';
    return { score, action, reasons };
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, tool: 'human-traffic-sim-twin' }));
      return;
    }
    if (url.pathname === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('User-agent: *\nAllow: /\nDisallow: /checkout\n');
      return;
    }
    if (url.pathname === '/__stats') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(stats));
      return;
    }
    if (url.pathname.startsWith('/beacon')) {
      const ipLabel = req.headers['x-hts-ip'] || req.socket.remoteAddress || 'local';
      const sessionLabel = req.headers['x-hts-session'] || 'anon';
      const key = `${ipLabel}|${sessionLabel}`;
      const bucket = buckets.get(key) || { times: [], ids: [], beacons: 0 };
      bucket.beacons++;
      buckets.set(key, bucket);
      if (url.pathname === '/beacon/click') stats.clicks++;
      else stats.beacons++;
      res.writeHead(204);
      res.end();
      return;
    }
    stats.requests++;
    stats.byPath[url.pathname] = (stats.byPath[url.pathname] || 0) + 1;
    const verdict = defense(req, url);
    const headers = {
      'content-type': 'text/html; charset=utf-8',
      'x-hts-defense': verdict.action,
      'x-hts-score': String(verdict.score),
      'x-hts-reasons': verdict.reasons.join(','),
    };
    if (verdict.action === 'block') {
      stats.blocked++;
      res.writeHead(429, headers);
      res.end(pageShell('Slow down', '<h1>429</h1><p>Rate limit on the twin defense.</p>'));
      return;
    }
    if (verdict.action === 'challenge') stats.challenged++;
    const route = ROUTES[url.pathname];
    if (!route) {
      res.writeHead(404, headers);
      res.end(pageShell('Not found', '<h1>404</h1>'));
      return;
    }
    res.writeHead(200, headers);
    res.end(route(url.searchParams));
  });

  return {
    server,
    stats,
    listen(port = 0, host = '127.0.0.1') {
      return new Promise((resolve) => {
        server.listen(port, host, () => {
          const address = server.address();
          resolve({ port: address.port, url: `http://${host}:${address.port}` });
        });
      });
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
