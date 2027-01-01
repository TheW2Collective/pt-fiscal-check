// Web Worker for the playground: checks a local File off the main thread. Nothing leaves the browser.
import { checkSaft } from './saft-check.mjs';

self.onmessage = async (e) => {
  const file = e.data.file;
  let last = 0;
  try {
    const result = await checkSaft(file, {
      onProgress(done) {
        const now = Date.now();
        if (now - last > 100) { last = now; self.postMessage({ type: 'progress', done, total: file.size }); }
      },
    });
    self.postMessage({ type: 'done', result });
  } catch (err) {
    self.postMessage({ type: 'fail', message: String(err && err.message || err) });
  }
};
