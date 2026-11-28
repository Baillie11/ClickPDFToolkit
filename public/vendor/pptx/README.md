# PowerPoint renderer

The browser bundle uses `pptx-browser` 4.1.5 under its MIT license. The original source is available from [npm](https://www.npmjs.com/package/pptx-browser/v/4.1.5).

Apply `clickpdf.patch` with `git apply --unidiff-zero` from the extracted package directory before bundling. It bounds actual ZIP expansion, uses data URLs for embedded images, disables remote font loading, and corrects rendering of paragraph properties, text colors, and shape fills.

Create `entry.js` in the extracted package with this content.

```js
export { PptxRenderer, exportToPdf } from "./src/index.js";
```

Bundle with esbuild 0.25.12.

```sh
esbuild entry.js --bundle --format=esm --platform=browser --minify --outfile=pptx-browser.js
```
