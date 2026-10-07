const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');
const { FirecrawlClient } = require('../dist/firecrawl/firecrawl.client');

async function fixture(t, handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const result = await handler(req.method, req.url, chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined);
    res.writeHead(result.code || 200, {'content-type':'application/json'});
    res.end(JSON.stringify(result.body));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return new FirecrawlClient({baseUrl:`http://127.0.0.1:${server.address().port}`, apiKey:'test'});
}
const page = (url, markdown = '# Content') => ({markdown, metadata:{sourceURL:url, title:'Page', statusCode:200}});

test('website crawl enforces scope, follows result pagination and filters unreadable/external pages', async t => {
  let progress;
  const client = await fixture(t, async (method, path, body) => {
    if (path === '/v1/crawl') {
      assert.equal(method, 'POST');
      assert.equal(body.limit, 25); assert.equal(body.allowExternalLinks, false); assert.equal(body.allowSubdomains, false);
      assert.equal(body.crawlEntireDomain, true); assert.equal(body.ignoreQueryParameters, true);
      assert.equal(body.maxConcurrency, 1); assert.equal(body.scrapeOptions.waitFor, 3000);
      return {body:{success:true,id:'crawl-test'}};
    }
    if (path.endsWith('/errors')) return {body:{errors:[{url:'https://example.com/failed'}],robotsBlocked:[]}};
    if (path === '/v1/crawl/crawl-test') return {body:{status:'completed',completed:3,total:3,data:[page('https://example.com/a')],next:'https://provider.example/v1/crawl/crawl-test?skip=1'}};
    assert.equal(path, '/v1/crawl/crawl-test?skip=1');
    return {body:{data:[page('https://example.com/b'),page('https://outside.example/c'),page('https://example.com/empty',''),page('https://example.com/a#fragment') ]}};
  });
  const result = await client.crawlMarkdown('https://example.com/', async (count,total) => {progress=[count,total];});
  assert.deepEqual(progress,[3,3]); assert.equal(result.pageCount,2); assert.equal(result.pageTotal,4);
  assert.match(result.markdown,/Source: https:\/\/example.com\/a/); assert.match(result.markdown,/Source: https:\/\/example.com\/b/);
  assert.ok(!result.markdown.includes('outside.example'));
  assert.match(result.warning,/1 page\(s\) failed/);
});

test('crawl errors cancel the provider job and do not accept empty results', async t => {
  let cancelled = false;
  const client = await fixture(t, async (method,path) => {
    if (method === 'POST') return {body:{id:'empty-crawl'}};
    if (method === 'DELETE') { cancelled=true; return {body:{success:true}}; }
    return {body:{status:'completed',total:1,completed:0,data:[]}};
  });
  await assert.rejects(client.crawlMarkdown('https://example.com/', async()=>{}), /no readable pages/);
  assert.equal(cancelled,true);
});

test('crawl cannot fetch unrelated provider pagination paths', async t => {
  let requests=0;
  const client = await fixture(t, async method => {
    requests++;
    if (method==='POST') return {body:{id:'bad-pagination'}};
    if (method==='DELETE') return {body:{success:true}};
    return {body:{status:'completed',total:2,data:[page('https://example.com/a')],next:'http://169.254.169.254/latest/meta-data?skip=1'}};
  });
  await assert.rejects(client.crawlMarkdown('https://example.com/', async()=>{}), /Invalid Firecrawl crawl pagination/);
  assert.equal(requests,3);
});

test('crawl reports failures and cancellation rather than returning success', async t => {
  const client = await fixture(t, async method => ({body:method==='POST'?{id:'failed-crawl'}:method==='DELETE'?{success:true}:{status:'failed',error:'provider failed',total:1}}));
  await assert.rejects(client.crawlMarkdown('https://example.com/',async()=>{}),/provider failed/);
});

test('crawl request deadline bounds stalled provider requests and cancels the crawl', async t => {
  const timeout=AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal,'timeout',ms=>timeout(ms===600000?100:ms));
  let cancelled=false;
  const client=await fixture(t,async method=>{
    if(method==='POST')return{body:{id:'slow-crawl'}};
    if(method==='DELETE'){cancelled=true;return{body:{success:true}};}
    return{body:{status:'scraping',completed:0,total:1,data:[]}};
  });
  await assert.rejects(client.crawlMarkdown('https://example.com/',async()=>{}),/10-minute time budget/);
  assert.equal(cancelled,true);
});
