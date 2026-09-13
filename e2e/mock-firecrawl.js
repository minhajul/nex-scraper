// Mock of the self-hosted Firecrawl API used by the e2e suite (never talks
// to the network). Returns a deterministic markdown document per URL.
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
    } else {
      res.statusCode = 404;
      res.end();
    }
  })
  .listen(port, '127.0.0.1', () =>
    console.log(`mock firecrawl listening on http://127.0.0.1:${port}`),
  );
