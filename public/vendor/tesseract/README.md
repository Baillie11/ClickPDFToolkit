# Browser OCR assets

- `tesseract.min.js` and `worker.min.js` are the unmodified browser bundles from [Tesseract.js 6.0.1](https://github.com/naptha/tesseract.js/tree/v6.0.1).
- `tesseract-core-lstm.wasm.js` is the unmodified portable LSTM build from [tesseract.js-core 6.0.0](https://www.npmjs.com/package/tesseract.js-core/v/6.0.0). This JavaScript file embeds its WebAssembly.
- `eng.traineddata.gz` is the `4.0.0_best_int` English model from [@tesseract.js-data/eng 1.0.0](https://www.npmjs.com/package/@tesseract.js-data/eng/v/1.0.0).

The engine and language data use Apache License 2.0. The bundle license notices
are included alongside the scripts.
