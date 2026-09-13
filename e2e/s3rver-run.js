// Fake S3 server (s3rver) runner for the e2e suite. Resolves the s3rver
// package from S3RVER_DIR (npm-installed there by e2e.sh) so the repo
// itself carries no test-only runtime dependency.
const { createRequire } = require('node:module');

const req = createRequire(`${process.env.S3RVER_DIR}/anchor.js`);
const mod = req('s3rver');
// s3rver 3.x exports the class directly but also carries a `default` export
// with a different shape — the function itself is the real API.
const S3rver = typeof mod === 'function' ? mod : (mod.S3rver ?? mod.default);

const port = Number(process.env.S3RVER_PORT || 9000);

const server = new S3rver({
  address: '127.0.0.1',
  port,
  directory: process.env.S3RVER_DATA,
  configureBuckets: [{ name: process.env.S3RVER_BUCKET || 'nex-e2e' }],
});

if (typeof server.run === 'function') {
  server.run((err, addr) => {
    if (err) {
      console.error(err);
      process.exit(1);
    }
    console.log(`s3rver listening on http://${addr.address}:${addr.port}`);
  });
} else {
  // s3rver >= 6 style
  server
    .listen()
    .then(() => console.log(`s3rver listening on http://127.0.0.1:${port}`))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
