const fs = require('node:fs');
const path = require('node:path');

const distribution = path.dirname(require.resolve('tesseract.js/dist/tesseract.min.js'));
const core = path.dirname(require.resolve('tesseract.js-core/package.json'));
const data = path.dirname(require.resolve('@tesseract.js-data/eng/package.json'));

function findOcrAsset(url) {
  const filename = url.slice('/ocr-assets/'.length);
  if (filename === 'tesseract.min.js' || filename === 'worker.min.js') return path.join(distribution, filename);
  if (/^tesseract-core(?:-(?:simd|relaxedsimd))?(?:-lstm)?\.(?:wasm(?:\.js)?|js)$/.test(filename)) {
    return path.join(core, filename);
  }
  if (filename === 'eng.traineddata.gz') return path.join(data, '4.0.0_best_int', filename);
  return null;
}

function serveOcrAsset(url, response) {
  const file = findOcrAsset(url);
  if (!file) {
    response.writeHead(404);
    response.end();
    return;
  }

  const stream = fs.createReadStream(file);
  stream.on('error', () => {
    if (!response.headersSent) {
      response.writeHead(404);
      response.end();
    } else {
      response.destroy();
    }
  });
  const type = file.endsWith('.js') ? 'text/javascript; charset=utf-8'
    : file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
  stream.once('open', () => {
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=3600' });
    stream.pipe(response);
  });
  response.once('close', () => stream.destroy());
}

module.exports = { serveOcrAsset };
