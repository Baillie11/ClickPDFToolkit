# PowerPoint renderer

The browser bundle uses `pptx-browser` 4.1.5 under its MIT license. The original source is available from [npm](https://www.npmjs.com/package/pptx-browser/v/4.1.5).

Apply `clickpdf.patch` with `git apply --unidiff-zero` from the extracted package directory before bundling. It bounds actual ZIP expansion and uses data URLs for embedded images so the app's existing Content Security Policy can stay in place.

Create `entry.js` in the extracted package with this content.

```js
export { PptxRenderer, exportToPdf } from "./src/index.js";
```

Bundle with esbuild 0.25.12.

```sh
esbuild entry.js --bundle --format=esm --platform=browser --minify --outfile=pptx-browser.js
```
