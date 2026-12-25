'use strict';
// Fake GitHub: deterministic search counts so trend maths can be checked.
const http = require('http');

function dayNum(s) { return Math.floor(Date.parse(s) / 86400000); }

async function start({ searchLimit = 30 } = {}) {
  const hits = [];
  const srv = { rateLimitAfter: Infinity, searchCalls: 0 };
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const u = new URL(req.url, 'http://x');
    const send = (status, body, headers = {}, raw = false) => { res.writeHead(status, { 'content-type': raw ? 'text/plain' : 'application/json', 'x-ratelimit-limit': String(searchLimit), 'x-ratelimit-remaining': '5', ...headers }); res.end(raw ? body : JSON.stringify(body)); };
    if (u.pathname === '/search/repositories') {
      srv.searchCalls++;
      if (srv.searchCalls > srv.rateLimitAfter) return send(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 1) });
      const q = u.searchParams.get('q') || '';
      const m = /created:(?:>=)?(\d{4}-\d{2}-\d{2})(?:\.\.(\d{4}-\d{2}-\d{2}))?/.exec(q);
      const term = q.replace(/created:\S+/, '').replace(/in:\S+/, '').replace(/\(.*\)/, '').replace(/"/g, '').trim();
      let total = 1234;
      if (m && m[2]) {
        const mid = (dayNum(m[1]) + dayNum(m[2])) / 2;
        const all = 1000000 + (mid - 20000) * 100; // GitHub grows
        const daysAgo = Date.now() / 86400000 - mid;
        total = term ? Math.round(all * (term === 'risingtool' ? 0.0001 * (1 + (150 - daysAgo) / 200) : term === 'fallingtool' ? 0.0001 * (1 - (150 - daysAgo) / 300) : 0.0001)) : Math.round(all);
      }
      const items = [1, 2, 3].map((i) => ({ full_name: `owner${i}/${term.replace(/\W+/g, '-') || 'x'}-${i}`, name: `${term}-${i}`, owner: { login: `owner${i}` }, description: `A ${term} project`, stargazers_count: 1000 * (4 - i), forks_count: 10, language: 'JavaScript', pushed_at: '2026-12-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', topics: ['a'], html_url: `https://github.com/owner${i}/x`, license: { spdx_id: 'MIT' }, default_branch: 'main' }));
      return send(200, { total_count: total, incomplete_results: false, items: u.searchParams.get('per_page') === '1' ? items.slice(0, 1) : items });
    }
    let r;
    if ((r = /^\/repos\/([\w.-]+\/[\w.-]+)$/.exec(u.pathname))) return send(200, { full_name: r[1], name: r[1].split('/')[1], owner: { login: r[1].split('/')[0] }, description: 'demo repo', stargazers_count: 42, forks_count: 1, language: 'JavaScript', default_branch: 'main', html_url: 'https://github.com/' + r[1], topics: [], license: null });
    if ((r = /^\/repos\/([\w.-]+\/[\w.-]+)\/readme$/.exec(u.pathname))) return send(200, '# Demo\n\nThis is **a demo** project.\n\n```js\nconsole.log(1)\n```\n', {}, true);
    if ((r = /^\/repos\/([\w.-]+\/[\w.-]+)\/git\/trees\//.exec(u.pathname))) return send(200, { tree: [{ path: 'README.md', type: 'blob', size: 10 }, { path: 'src/index.js', type: 'blob', size: 20 }, { path: 'package.json', type: 'blob', size: 5 }, { path: 'node_modules/x/y.js', type: 'blob', size: 5 }, { path: 'test/a.test.js', type: 'blob', size: 3 }, { path: 'src', type: 'tree' }] });
    if ((r = /^\/repos\/([\w.-]+\/[\w.-]+)\/contents\/(.+)$/.exec(u.pathname))) return send(200, `// file ${decodeURIComponent(r[2])}\nconsole.log('hi');\n`, {}, true);
    if (u.pathname === '/rate_limit') return send(200, { resources: { search: { limit: searchLimit } } });
    send(404, { message: 'Not Found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return Object.assign(srv, { base: `http://127.0.0.1:${server.address().port}`, hits, close: () => new Promise((r) => server.close(r)) });
}
module.exports = { start };
