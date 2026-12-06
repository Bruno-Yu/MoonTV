/* eslint-disable @typescript-eslint/no-var-requires */
// Route handlers run on the Edge Runtime, which provides Fetch API classes and
// Web Crypto as globals. Jest's environments do not, so install the same
// implementations Next.js uses for its Edge sandbox.
// jsdom lacks TextEncoder/TextDecoder, which the primitives need to load.
const util = require('util');
if (typeof globalThis.TextEncoder === 'undefined') {
  globalThis.TextEncoder = util.TextEncoder;
}
if (typeof globalThis.TextDecoder === 'undefined') {
  globalThis.TextDecoder = util.TextDecoder;
}
if (typeof globalThis.setImmediate === 'undefined') {
  const timers = require('timers');
  globalThis.setImmediate = timers.setImmediate;
  globalThis.clearImmediate = timers.clearImmediate;
}
const primitives = require('next/dist/compiled/@edge-runtime/primitives');

for (const name of [
  'Request',
  'Response',
  'Headers',
  'FormData',
  'ReadableStream',
  'TextEncoder',
  'TextDecoder',
  'AbortController',
  'AbortSignal',
]) {
  if (typeof globalThis[name] === 'undefined' && primitives[name]) {
    globalThis[name] = primitives[name];
  }
}
if (!globalThis.crypto || !globalThis.crypto.subtle) {
  Object.defineProperty(globalThis, 'crypto', {
    value: primitives.crypto,
    configurable: true,
  });
}

// Tests must never reach the network. Any fetch a test did not stub fails.
globalThis.fetch = (input) => {
  const url = typeof input === 'string' ? input : input && input.url;
  return Promise.reject(new Error(`Unstubbed fetch in test: ${url}`));
};
