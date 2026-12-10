const assert = require('node:assert/strict');
const { test } = require('node:test');
const { plainText, readableMarkdown } = require('../dist/search/plain-text');

test('snippets lose images, link URLs and Markdown markers', () => {
  const snippet =
    'Test](https://ex.com/_next/image?url=%2Fa.png&w=1920)\n\n## Gut Status Test\n\nThe **Gut Status** Test uses DNA sequencing. See [our lab](https://ex.com/lab).\n\n![dot](https://ex.com/dot.png)\n\n- *Personal* advice and `code`';
  assert.equal(
    plainText(snippet),
    'Test Gut Status Test The Gut Status Test uses DNA sequencing. See our lab. Personal advice and code',
  );
  assert.equal(plainText('[![logo](https://ex.com/l.png)](https://ex.com) Home'), 'Home');
  assert.equal(plainText('ends inside ![an image'), 'ends inside');
  assert.equal(plainText('See [docs](https://a.dev/(x)) now'), 'See docs now');
});

test('pages for Claude keep their structure but drop images and link URLs', () => {
  assert.equal(
    readableMarkdown('# Title\n\n![hero](https://ex.com/h.png)\n\nRead the [guide](https://ex.com/g).\n\n- **One**'),
    '# Title\n\nRead the guide.\n\n- **One**',
  );
});
