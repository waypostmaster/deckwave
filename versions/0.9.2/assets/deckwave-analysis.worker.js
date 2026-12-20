/* A dedicated, same-origin worker for a single pick-and-play scan.
   Essentia's vendored web loader resolves its WASM relative to currentScript.
   Give it the actual local URL, then load the very same analyser as the page. */
'use strict';
self.window = self;
const wasm = new URL('../vendor/essentia-wasm.web.js', self.location.href).href;
self.document = { currentScript: {src:wasm} };
importScripts(wasm, '../vendor/essentia.js-core.js', 'deckwave.js');
self.onmessage = async ({data}) => {
  try { self.postMessage({record: await self.DW.analyseMono(data)}); }
  catch (e) { self.postMessage({error: String(e.message || e)}); }
};
self.postMessage({ready:true});
