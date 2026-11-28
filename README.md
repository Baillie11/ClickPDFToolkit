# ClickPDF Toolkit

**ClickPDF — Free, open-source PDF tools you can run yourself.** Merge and split PDFs, extract pages, convert images to PDF, annotate and edit PDFs in a visual editor, convert PDF pages to images, and place signature images through a simple Node.js / JavaScript web interface. Self-host document processing without relying on third-party online PDF services.

[![MIT Licence](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/runtime-Node.js-339933.svg)](package.json)
[![JavaScript](https://img.shields.io/badge/language-JavaScript-F7DF1E.svg)](public/js/app.js)

[Quick start](#quick-start) · [Features](#features) · [API](docs/API.md) · [Contribute](CONTRIBUTING.md) · [Issues](https://github.com/Baillie11/clickpdfToolkit/issues)

## Screenshot / demo

![Split and extract PDF pages with a completed download](docs/screenshots/live-split-extract.png)

Actual deployed application screenshot using a synthetic four-page document. **[Try ClickPDF online](https://clickecommerce.com.au/clickpdf/)** or run it yourself. See the [deployment verification](docs/DEPLOYMENT.md#ventraip-deployment-status--2026-11-01).

**Additional screenshots welcome:** home screen; image upload with previews; conversion settings; completed conversion and download button; editor and signature workflows. Use synthetic documents and non-sensitive filenames. See the [asset checklist](docs/PROJECT_REVIEW.md#screenshots-to-provide).

## Why ClickPDF?

- **Free and open source:** inspect, modify and share under the MIT licence.
- **Self-hostable:** run on your computer or infrastructure.
- **Control over processing:** implemented tools process documents on your ClickPDF server without external conversion APIs.
- **Simple interface:** browse or drop files, choose settings and download a PDF.
- **Approachable JavaScript:** Express routes and vanilla HTML/CSS/JavaScript.

This early-stage free PDF toolkit has eight server-side workflows and browser-only conversions between PDF and Word, PowerPoint, Excel, and images, plus HTML to PDF. Use it locally or in a trusted, access-controlled environment. Read the privacy section before deployment.

## Features

### Working features

| Tool | Implemented behavior | Limits |
| --- | --- | --- |
| Compress PDF | Three image-quality presets, optional 2 MB / 5 MB / custom target, size savings, page preview and direct handoff from completed server tools | 50 MiB input, 1,000 pages, 45-second deadline. Optimises supported 8-bit RGB/gray JPEG and simple Flate images; leaves masks, indexed/ICC colours and predictor encodings untouched. Existing text, forms and page geometry retained. Targets are best effort; original returned if no smaller output is found. Encrypted and digitally signed PDFs rejected. |
| Word to PDF | Free DOCX conversion on the device; text, headings, lists, basic tables and embedded PNG/JPEG images; A4/Letter and custom filename | Simplified formatting, not Word layout fidelity. Fonts, spacing, pagination, columns, headers/footers, text boxes and complex graphics may change or be omitted. Some scripts/glyphs are unsupported. DOC/password-protected files unsupported. 10 MiB compressed, 30 MiB expanded ZIP metadata, 2,000 ZIP entries, 50 MiB PDF; 45 seconds per worker stage. Review before sharing. |
| Excel to PDF | Converts XLS/XLSX worksheet values into PDF tables locally, with A4/Letter and portrait/landscape options | Up to 10 MiB. Exports visible sheets with simplified layout and saved formula results. |
| HTML to PDF | Converts uploaded HTML/HTM files or pasted markup to PDF locally | Up to 1 MiB. Supports basic document elements and embedded PNG/JPEG images. |
| PowerPoint to PDF | Converts unencrypted PPTX files on the device and preserves slide order and page dimensions | Pages are rasterized. Fonts and complex effects may differ. Animation, audio and video are omitted. Save legacy PPT files as PPTX before converting. Up to 20 MiB, 60 MiB expanded, 2,000 archive entries and 80 slides. |
| Rotate PDF | Rotate individual pages or all pages left/right 90° or 180°, with previews and reset | 50 MiB input, 1,000 pages, 100 MiB output. Rotations are relative to existing orientation. Forms are flattened; bookmarks, attachments and digital signature validity are not preserved. |
| Reorder Pages | Thumbnail previews, drag-and-drop, Earlier / Later and move-to-position controls, reverse and restore order; keep every page exactly once | 50 MiB input, 1,000 pages, 100 MiB output. Forms are flattened; bookmarks, attachments and digital signature validity are not preserved. |
| Split / Extract PDF | Extract selected pages into one PDF, split into ranges, or save every page separately; preserve listed order, page sizes and rotations | 50 MiB input, 1,000 source pages, 50 output files, 100 MiB combined output. Individual downloads, no ZIP. Form fields are flattened. Bookmarks, attachments and digital signature validity are not preserved. Not secure redaction. |
| Merge PDFs | Combine 2–50 PDFs in a chosen order; reorder/remove files, custom output name, preserve page sizes and rotations | 50 MiB per file, 100 MiB total, 1,000 pages. Encrypted or unreadable PDFs are rejected. Form fields are flattened; bookmarks, attachments and digital signature validity are not preserved. |
| Image to PDF | One page per successfully processed image; A4, Letter, Legal, A3, A5; portrait/landscape; fit, fill, stretch; custom output name | Up to 50 files, 50 MiB per file, 100 MiB total; image dimension limits apply. PNG, JPEG, GIF, WebP, TIFF and AVIF verified. BMP is offered by the interface but rejected by server validation. Animated GIFs are not converted frame by frame. |
| Watermark PDF | Center an image or diagonal text on every page and adjust opacity | 50 MiB per upload, 1,000 pages, 100 MiB output. Text uses Helvetica Bold with WinAnsi encoding. |
| Edit PDF | Visual editor with a multi-page preview: click-to-place text, check/cross marks, replace existing text lines, highlight, white-out, freehand drawing, drawn or uploaded signatures and images; move/resize, undo/redo | Adds content on top of pages. White-out and text replacement only cover the original, which stays in the file (this is not redaction). No annotation objects. Standard-font encoding limits apply; unsupported characters become `?`. Up to 1 MiB of editor data per request (images are downscaled in the browser). |
| Sign PDF | Draw a signature or upload an image, then place it on a selected page | Visual signature image only. No certificate-based digital signing or signature validation. Drawn signatures have a white background. |
| PDF to Image | Render every page (or just the first) to PNG or JPEG at 1×–3× scale, entirely in the browser | Nothing is uploaded. Large documents depend on browser memory. `/api/pdf-to-image` remains an unimplemented scaffold; the interface does not use it. |
| PDF to Word | Extract editable text into DOCX and include pages without selectable text as images | Simplified layout. Text pages export text only. |
| PDF to PowerPoint | Create one slide image per PDF page, including scanned pages | Slide contents are images. Mixed page sizes are fitted into the first page's slide proportions. |
| PDF to Excel | Extract selectable text into XLSX with one sheet per page | Rows and columns are inferred from text position. OCR is required for scanned tables. |
| Protect PDF | Require a password to open a PDF using AES-256 encryption | Runs in the browser. Changing protection can invalidate digital signatures. |
| Unlock PDF | Remove password protection using the PDF password | Runs in the browser. Changing protection can invalidate digital signatures. |
| Extract Text | Download embedded text as UTF-8 | Runs in the browser. Up to 1,000 pages. |
| OCR PDF | Recognize English text on scanned pages and download it as UTF-8 | Runs in the browser. Up to 20 pages. |

The browser-only Word, PowerPoint, and Excel exports accept PDFs up to 25 MiB and 50 pages, with a 50 MiB output limit.

Representative API workflows were verified with synthetic documents locally on Node.js 20.20.2 and on VentraIP with Node.js 24.22.2, and downloaded PDFs were parsed with pdf-lib. This does not establish compatibility with every browser, format or document.

### Partial, scaffold and planned features

| Category | Status |
| --- | --- |
| The tools above | Implemented for the stated scope, with documented limitations |
| Broader editing / signing capabilities | Partial: overlays and visual signing exist; broader editing and cryptographic signing do not |

The API scaffold endpoints return **HTTP 501 Not Implemented**. “Coming Soon” expresses intended scope, not a delivery date. Do not upload documents to these endpoints expecting processing.

## Installation

Requirements: Git, npm and a Node.js runtime compatible with the locked dependencies. Node.js **20.19+** is required; use a supported LTS release (22 or newer). Node.js 20.20.2 was used for local verification. Installation needs network access for packages and sharp's platform dependencies.

The Security & Text browser tools use self-hosted assets and keep documents and passwords on the device. The optional multipart API uses [server-side processing dependencies](docs/DEPLOYMENT.md#runtime-and-storage).

```bash
git clone https://github.com/Baillie11/clickpdfToolkit.git
cd ClickPDFToolkit
npm ci
```

## Quick start

```bash
npm start
```

Open **http://localhost:3000**. For automatic server restarts during development:

```bash
npm run dev
```

There is no build step. The server creates `uploads/` and `output/` and needs write permission to them. The server binds to `127.0.0.1` by default. `PORT` changes the port; remote hosting requires explicit `HOST`, `ALLOWED_HOSTS` and, for a TLS reverse proxy, `PUBLIC_ORIGIN` configuration. See [hosting guidance](docs/PROJECT_REVIEW.md#hosting-configuration). No API key is required. `.env` files are not loaded automatically.

## Usage

For **Split / Extract PDF**, upload one PDF and choose a mode. Enter page positions such as `1-3, 5, 8-10`. Extraction creates one file; range mode creates one file per comma-separated entry. Separate-page mode supports at most 50 pages. Selections cannot overlap. Download each result individually in the same browser session.

For installation under a URL path such as `/clickpdf/`, set `BASE_PATH=/clickpdf` and follow the [deployment guide](docs/DEPLOYMENT.md). Assets, API calls, download links and session cookies support this prefix. The VentraIP deployment has been verified with synthetic documents.

1. Select **Split / Extract PDF**, **Merge PDFs**, **Image to PDF**, **Edit PDF**, **Sign PDF** or **PDF to Image**.
2. Browse or drop input files into the upload area.
3. Choose page settings, overlay content, or a drawn/uploaded signature and target page.
4. Run the operation and download the result.

For **Merge PDFs**, add at least two files, use **Move up / Move down** to set document order, remove unwanted entries, choose an output name and select **Merge PDFs**. All pages from each document are appended in order; a bad input fails the whole merge. Existing PDF metadata such as bookmarks is not carried across.

Image selection order determines page order; remove unwanted images before converting. Custom output names receive a full random UUID suffix. Download in the same browser session within its one-hour lifetime. Links do not work in another browser or after a server restart.

Margins use PDF points; zero margin and zero coordinates are supported. Numeric options are validated against bounded ranges. Fill mode can extend into margins and crop at the page edge. Invalid or oversized image headers reject the request. A later image decoding failure can still skip an image; check the resulting page count. See the [technical review](docs/PROJECT_REVIEW.md).

## API documentation

| Endpoint | Multipart input |
| --- | --- |
| `POST /api/compress` | One `pdf` or session-owned `sourceFilename`, `preset`, optional `targetMB` and `outputFilename` |
| `POST /api/split` | One `pdf`, `mode` (`extract`, `ranges`, `pages`), `pages` selection and optional `outputFilename` |
| `POST /api/merge` | Repeated `pdfs` files in merge order, optional `outputFilename` |
| `POST /api/image-to-pdf` | Repeated `images` files and page options |
| `POST /api/edit` | `pdf`; either simple text/overlay fields or the editor's JSON fields (`annotations`, `signatures`, `rectangles`, `drawStrokes`, `textEdits`) |
| `POST /api/sign` | `pdf` and `signatureImage` or `signatureData` |
| `GET /download/<filename>` | Generated output download; no request body |

[API reference and curl examples](docs/API.md).

## Technology stack

Node.js · Express · pdf-lib · sharp (or the [compatible image backend](docs/IMAGE_BACKENDS.md)) · multer · vanilla JavaScript · HTML · CSS, plus [pdf.js](https://github.com/mozilla/pdf.js) 3.11.174 (Apache-2.0, bundled in `public/vendor/pdfjs`) for in-browser preview and rendering. Built-in Node.js crypto generates IDs and watch mode provides development restarts. No database, account system or frontend framework is implemented.

## Privacy and self-hosting

Documents leave the browser and are uploaded to **the machine running ClickPDF**. Implemented routes have no external document-processing calls; the frontend uses local assets and same-origin API requests. Self-hosting gives you control over storage and access. Local safeguards are implemented; public deployment still needs operator-managed authentication, HTTPS and resource isolation.

- Input files are cleaned up after successful, failed and aborted processing. Placeholder routes reject requests before parsing uploads.
- Cleanup runs at startup and every minute. Outputs expire after at most one hour, tied to their creating session; stale files are deleted on a best-effort basis. Cleanup stops with the server.
- The app stores files unencrypted on disk. Host permissions, backups and logs are the operator's responsibility.
- Download access requires the creating session cookie, with HttpOnly and SameSite=Strict protection. Downloads are attachments and are not cached. Session ownership is kept in memory and lost on restart.
- The server binds to loopback, rejects unapproved hosts/cross-origin requests and limits API requests (30 per 10 minutes per connected IP) and downloads (60 per 10 minutes), concurrent processing (2), image dimensions and stored output (512 MiB / 1,000 files). There is no account/login system or built-in TLS.

For shared hosting, use access restrictions, HTTPS and resource limits, and address the [security findings](docs/PROJECT_REVIEW.md#security-and-privacy-findings). Package installation accesses external registries; document conversion does not require a third-party PDF service.

## Project structure

```text
public/       HTML, CSS, browser JavaScript and bundled pdf.js (public/vendor/pdfjs)
routes/       Eight implemented tools and 13 placeholder handlers
server.js     Express, uploads, downloads and cleanup
docs/         API reference and repository review
uploads/      Runtime input files (ignored)
output/       Runtime output files (ignored)
```

## Roadmap

Suggested priorities, with no promised release dates:

- [x] Add local upload validation, session-owned downloads, cleanup and resource limits.
- [x] Upgrade affected dependencies and verify the locked dependency audit.
- [x] Validate coordinates, margins and other numeric options.
- [ ] Improve error feedback and format compatibility.
- [x] Add workflow and security regression tests (`npm test`).
- [x] Add a real split/extract workflow screenshot; additional tool screenshots welcome.
- [x] Implement Merge PDFs with document ordering and form flattening.
- [x] Implement split/extract pages, range outputs and separate-page outputs.
- [x] Implement a dedicated page reorder interface.
- [x] Implement rotate with individual and whole-document previews.
- [ ] Evaluate remaining conversion, password and text tools before committing to their scope.

## Contributing

Documentation, reproducible bugs, accessibility improvements and focused implementations are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md). Discuss substantial changes in an issue first and preserve working workflows.

## Bugs, feature requests and security

[Open an issue](https://github.com/Baillie11/clickpdfToolkit/issues) with reproduction steps, expected/actual results and runtime details. Describe the document task for feature requests. Use synthetic samples; never attach private documents, signatures or credentials. Follow [SECURITY.md](SECURITY.md) for security reporting.

## Licence

[MIT](LICENSE), preserving the repository's existing MIT declaration.

## Support the project

[Source](https://github.com/Baillie11/clickpdfToolkit) · [Issues](https://github.com/Baillie11/clickpdfToolkit/issues) · [Change log](CHANGELOG.md)

If you find ClickPDF useful, please consider giving the repository a ⭐. It helps others discover the project.
