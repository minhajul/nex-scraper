const http = require('node:http');

const port = Number(process.env.FIRECRAWL_MOCK_PORT || 3101);

http
  .createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/scrape') {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const { url } = JSON.parse(body || '{}');
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify({
            success: true,
            data: {
              markdown: `# Mock scrape of ${url}\n\nThis markdown came from the local mock Firecrawl.\n`,
              metadata: { title: `Mock: ${url}`, sourceURL: url },
            },
          }),
        );
      });
    } else if (req.method === 'POST' && req.url === '/v1/crawl') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({success:true,id:'mock-crawl'}));
    } else if (req.url === '/v1/crawl/mock-crawl/errors') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({errors:[],robotsBlocked:[]}));
    } else if (req.method === 'GET' && req.url === '/v1/crawl/mock-crawl') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({status:'completed',total:2,completed:2,data:[
        {markdown:'# First website page',metadata:{sourceURL:'https://example.com/crawl-one',title:'First page',statusCode:200}},
        {markdown:'# Second website page',metadata:{sourceURL:'https://example.com/crawl-two',title:'Second page',statusCode:200}},
      ]}));
    } else {
      res.statusCode = 404;
      res.end();
    }
  })
  .listen(port, '127.0.0.1', () =>
    console.log(`mock firecrawl listening on http://127.0.0.1:${port}`),
  );
