// Fake S3 server using the exact development dependency in apps/api.
const { createRequire } = require('node:module');
const appRequire = createRequire(`${__dirname}/../apps/api/package.json`);
const S3rver = appRequire('s3rver');

const server = new S3rver({
  address: '127.0.0.1',
  port: Number(process.env.S3RVER_PORT || 9000),
  directory: process.env.S3RVER_DATA,
  configureBuckets: [{ name: process.env.S3RVER_BUCKET || 'nex-e2e' }],
});

server.run()
  .then(addr => console.log(`s3rver listening on http://${addr.address}:${addr.port}`))
  .catch(error => {
    console.error(error);
    process.exit(1);
  });
