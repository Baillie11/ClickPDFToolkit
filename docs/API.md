# ClickPDF API

## Compress PDF

`POST /api/compress` accepts one multipart `pdf` or a `sourceFilename` from a previous output owned by the same session (never both). `preset` is `quality`, `balanced` (default) or `smallest`. Optional `targetMB` is 0.1–50, with decimal MB (1 MB = 1,000,000 bytes); `outputFilename` is optional. Targets try progressively stronger presets, starting at the selected one. If the input already fits the target it is returned unchanged.

Success includes `originalBytes`, `outputBytes`, `savedBytes`, `savedPercent`, `targetBytes`, `targetMet` (null without a target), `unchanged`, `optimisedImages`, `presetUsed`, `pageCount`, `filename` and `downloadUrl`. Output is never larger than input; a target cannot always be met. No-shrink results return the original bytes. Downloads retain the existing session ownership and expiration rules.

Limits: 50 MiB input, 1,000 pages, up to 100 candidate images and 50 million candidate pixels (25 million per image); 45-second worker deadline and 384 MiB V8 heap. Native image operations also have existing backend limits. Invalid/encrypted/signed PDFs, invalid options and expired/foreign output references return 400; upload limits return 413; busy workers return 503. Disconnected requests cancel the worker.

The worker re-encodes supported 8-bit DeviceRGB/DeviceGray JPEG and simple Flate image streams, and serializes object streams. It preserves original page content streams, forms and geometry; it does not rasterize entire pages or perform OCR. Masked, indexed, ICC, CMYK, predictor and other unsupported images are retained unchanged. Quality presets use JPEG quality/max-side of 85/2400, 70/1600 and 45/1000. This is not a PDF sanitizer or a guarantee of PDF/A conformance.


## Office conversions (browser only)

PDF to Word, PDF to PowerPoint, and PDF to Excel download DOCX, PPTX, and XLSX directly in the browser. They use vendored docx 9.16.1, PptxGenJS 4.0.1, and SheetJS respectively, with PDF.js for input. Their POST routes remain 501 scaffolds.

Excel to PDF reads XLS/XLSX in the browser. HTML to PDF processes local HTML files or pasted markup in the browser. The web tools download PDFs directly. The corresponding POST endpoints remain 501 scaffolds.

The Word to PDF interface converts DOCX locally with vendored Mammoth, DOMPurify, html-to-pdfmake and pdfmake. It makes no conversion API request and uploads no document. `/api/word-to-pdf` remains a 501 scaffold. Limits and formatting caveats are displayed before file selection. Dependencies are loaded from `vendor/word/`; workers under `js/` are terminated on reset, errors and timeout.

## Watermark PDF

`POST /api/watermark` accepts multipart `pdf` and either `text` (one line,
up to 100 WinAnsi characters) or `watermarkImage` (PNG, JPEG, GIF, WebP,
TIFF, AVIF, or HEIF). Optional `opacity` is an integer from 5 to 100 and
defaults to 30. Optional `outputFilename` defaults to `watermarked-document`.

All pages receive a centered watermark. Text is placed diagonally, and images
retain their aspect ratio. Uploads are limited to 50 MiB per file, the input
PDF to 1,000 pages, and the output to 100 MiB. The response includes
`success`, `pageCount`, `filename`, and the session-protected `downloadUrl`.

## Rotate pages

`POST /api/rotate` accepts one multipart `pdf`, `rotations` as a JSON array
of clockwise degree increments (one per page, each 0, 90, 180 or 270), and
optional `outputFilename`. For example `[90,0,270]` turns page 1 right, keeps
page 2 unchanged, and turns page 3 left. Rotations add to the original
orientation; page order and page dimensions are preserved. Limits: 50 MiB
input, 1,000 pages, 100 MiB output. Forms are flattened; bookmarks, attachments
and digital signature validity are not preserved. Invalid input returns 400;
upload limits return 413. Success returns `success`, `message`, `pageCount`,
`flattenedForms`, `filename` and a session-protected `downloadUrl`.


## Reorder pages

`POST /api/reorder` accepts one multipart `pdf`, `order` as a JSON array of
1-based page positions (for example `[3,1,2]`), and optional `outputFilename`.
Every source page must appear exactly once. Limits: 50 MiB input, 1,000 pages,
100 MiB output. Invalid, encrypted or incomplete input returns 400; upload
limits return 413. Page dimensions and rotations are preserved. Forms are
flattened; bookmarks, attachments and digital signature validity are not preserved.

Success returns `success`, `message`, `pageCount`, `flattenedForms`, `filename`
and a session-protected `downloadUrl`, including the configured base path.


## Split / extract pages

`POST /api/split` accepts one multipart `pdf` (50 MiB maximum), optional
`outputFilename` (100 characters maximum), and:

| Field | Meaning |
| --- | --- |
| `mode=extract` (default) | Combine selected pages into one PDF, in listed order |
| `mode=ranges` | One PDF per comma-separated page or ascending range |
| `mode=pages` | Every source page becomes a separate PDF; `pages` is ignored |
| `pages` | Required for extract/ranges, e.g. `1-3, 5, 8-10`; positions start at 1 |

Overlapping/duplicate pages, descending ranges and out-of-bounds selections are
rejected. Limits: 1,000 source pages, 50 output files, 100 MiB combined output.
Separate-page mode supports at most 50 source pages. Forms are flattened.
Bookmarks, attachments and digital signature validity are not preserved.
This is not secure redaction.

Success returns `success`, `message`, `sourcePageCount`, `flattenedForms`, and
`files`: an array of `{ filename, pageCount, pages, downloadUrl }`. Download
each URL separately with the same session cookie. No ZIP archive is generated.
Failed splits remove earlier outputs from the same request. Invalid inputs
return 400; upload limits return 413. Prefix the endpoint with `/ClickPDF` when
using `BASE_PATH=/ClickPDF`.

## Common request conventions

When `BASE_PATH=/ClickPDF`, prefix all endpoint paths below with `/ClickPDF` (for example, `/ClickPDF/api/merge`). Returned download URLs include the prefix. Retain the session cookie and use the returned URL unchanged. See [deployment guidance](DEPLOYMENT.md).

Base URL for local use: `http://localhost:3000`. POST endpoints use `multipart/form-data`; let your client set its boundary. File limit: 50 MiB per file. Downloads require the session cookie set by an implemented API request. There is no account/login system. Use trusted inputs and retain cookies between upload and download. Requests from other browser origins are rejected.

Limits also include 100 MiB combined file bytes, 50 files, 20 fields, 1 MiB per field, 25 million pixels per image, 50 million combined uploaded image pixels, two active jobs, and 30 API requests plus 60 downloads per 10 minutes per connected IP. SVG inputs are rejected. Fields must be flat scalar strings. Coordinates range from 0–100, scales from 10–200, font size from 8–72, and page number is a positive integer.

The curl POST examples below save and reuse a session with `-c clickpdf-cookies.tmp -b clickpdf-cookies.tmp`. Download the returned URL with the same cookie jar:

```bash
curl -b clickpdf-cookies.tmp -o result.pdf "http://localhost:3000/download/<returned-filename>"
```

Replace the placeholder with the returned URL-encoded filename. Do not share or commit cookie jars. Keep the same hostname for upload and download (localhost and 127.0.0.1 have different browser cookie scopes).

## Merge PDFs

`POST /api/merge`

Send **2–50** files using repeated `pdfs` fields in the intended document order, plus optional `outputFilename` (default `merged-document`). Each file may be up to 50 MiB; combined file bytes may be up to 100 MiB. The merged result may contain up to 1,000 pages.

```bash
curl -c clickpdf-cookies.tmp -b clickpdf-cookies.tmp -F "pdfs=@first.pdf" -F "pdfs=@second.pdf" -F "outputFilename=combined-pack" http://localhost:3000/api/merge
```

Success returns `success`, `message`, `filename`, `downloadUrl`, `fileCount`, `pageCount` and `flattenedFormCount` (number of source documents whose form fields were flattened). Download using the same session cookie.

Pages retain their sizes, rotation and page content. Interactive form fields become non-editable to prevent field-name collisions. Encrypted, empty, unreadable or unsupported complex-form PDFs return 400; no partial PDF is saved. The page limit also returns 400; upload limits return 413. Output storage failures return a generic 500. Bookmarks, embedded attachments and digital signature validity are not preserved. Merging is not a document sanitization service.

## Image to PDF

`POST /api/image-to-pdf`

| Field | Meaning / server default |
| --- | --- |
| `images` | Repeated image files, maximum 50 |
| `pageSize` | A4 (default), Letter, Legal, A3 or A5; other values are rejected |
| `orientation` | portrait (default) or landscape |
| `margin` | Integer PDF points, 0–100; default 20 |
| `fitMode` | fit (default), fill or stretch; other values are rejected |
| `outputFilename` | Base name, default images-to-pdf; sanitized, then random suffix and .pdf added |

```bash
curl -c clickpdf-cookies.tmp -b clickpdf-cookies.tmp -F "images=@photo.png" -F "images=@photo.jpg" -F "pageSize=A4" -F "orientation=portrait" -F "margin=20" -F "fitMode=fit" -F "outputFilename=my-document" http://localhost:3000/api/image-to-pdf
```

Use `curl.exe` on Windows if `curl` is a PowerShell alias. Replace sample filenames with your own local, non-sensitive files.

Successful response shape (illustrative filename):

```json
{
  "success": true,
  "message": "Successfully converted 2 image(s) to PDF",
  "downloadUrl": "/download/my-document-12345678-1234-4123-8123-123456789abc.pdf",
  "filename": "my-document-12345678-1234-4123-8123-123456789abc.pdf",
  "pageCount": 2
}
```

One page is produced per successfully processed image. Invalid or oversized image headers reject the request before conversion. Later decoding failures can still skip individual images without a per-file error list; compare `pageCount` with the upload count. Fill preserves aspect ratio but can extend into margins; stretch distorts it. GIF processing does not create a page for every animation frame.

## Edit PDF (text, images, shapes, drawing)

`POST /api/edit`

| Field | Meaning / server default |
| --- | --- |
| `pdf` | Required PDF file |
| `overlayImage` | Optional image file |
| `pageNumber` | One-based target page; default 1 |
| `text` | Optional text drawn using Helvetica |
| `fontSize`, `textColor` | Default 12 points and black; color as hex, e.g. #2563eb |
| `textX`, `textY` | Percentage position; both default 50; Y measured from top to text baseline |
| `imageX`, `imageY` | Image center as percentage of page; both default 50 |
| `imageScale` | Default 100; drawn dimensions = embedded dimensions × scale/100 × 0.5 |
| `outputFilename` | Default edited-pdf |

```bash
curl -c clickpdf-cookies.tmp -b clickpdf-cookies.tmp -F "pdf=@document.pdf" -F "text=Reviewed" -F "pageNumber=1" -F "fontSize=16" -F "textX=10" -F "textY=10" http://localhost:3000/api/edit
```

The fields above add a single text string and/or image to one page. The web editor instead sends the JSON fields below, which can be combined freely and are applied in this order: `textEdits`, `annotations`, `signatures`, `rectangles`, `drawStrokes`, then the simple `text`/`overlayImage` fields. Each is a JSON string (a flat string field, so it counts toward the 1 MiB field limit). Coordinates are percentages of the page measured from the top-left unless noted, and `page` is a one-based integer.

| Field | JSON shape and limits |
| --- | --- |
| `annotations` | Array (max 200) of `{ page, text, x, y, fontSize, color }`. `fontSize` 6–72, `color` `#rrggbb`, `text` up to 10,000 characters; `\n` starts a new line. The characters ✓ and ✗ are drawn with ZapfDingbats; other characters Helvetica cannot encode become `?`. |
| `signatures` | Array (max 200) of `{ page, imageData, x, y, widthPct, heightPct }` for signatures and placed images. `x`/`y` is the top-left corner; `imageData` is a PNG, JPEG or WebP data URL. Identical images are embedded once. |
| `rectangles` | Array (max 200) of `{ page, type, x, y, w, h, color, opacity }`; `type` is `highlight` or `whiteout`, `opacity` 1–100. |
| `drawStrokes` | Array (max 200) of `{ page, color, size, points }`; `size` is 1–50 PDF points and `points` is `[[x, y], ...]` (at least two). At most 20,000 points in total; drawn as vector lines. |
| `textEdits` | Array (max 200) of `{ page, newText, pdfX, pdfY, pdfWidth, fontSize, color? }` in PDF points with the origin at the bottom-left. The original line area is covered with white and `newText` is drawn on top. |

The whole request is validated before anything is drawn; any invalid value returns 400 with a generic error. This adds content on top of pages. It does not remove existing content: white-out, highlights and text edits only cover it, so the original text remains in the file and is not redacted. Standard Helvetica does not encode every Unicode character.

## Place a visual signature

`POST /api/sign`

| Field | Meaning / server default |
| --- | --- |
| `pdf` | Required PDF file |
| `signatureImage` | Uploaded image, required unless signatureData is supplied |
| `signatureData` | Image data URL (browser canvas); takes precedence over uploaded image |
| `pageNumber` | One-based target page; default 1 |
| `signatureX`, `signatureY` | Image center in page percentages; defaults 70 and 90 |
| `signatureScale` | Default 100; width = 200 PDF points × scale/100; height preserves aspect ratio |
| `outputFilename` | Default signed-document |

```bash
curl -c clickpdf-cookies.tmp -b clickpdf-cookies.tmp -F "pdf=@document.pdf" -F "signatureImage=@signature.png" -F "pageNumber=1" http://localhost:3000/api/sign
```

This embeds an image; it does not create a cryptographic digital signature. A transparent PNG is useful for uploaded signatures. The drawing canvas currently has a white background.

## Password protection and text extraction

The website's Security & Text tools run on the device. These optional
server-side endpoints require the native dependencies in the
[deployment guide](DEPLOYMENT.md#runtime-and-storage).

All four endpoints accept multipart form data with one `pdf` file and an optional
`outputFilename`.

| Endpoint | Input and output |
| --- | --- |
| `POST /api/protect` | Unencrypted PDF and required `password` (up to 127 UTF-8 bytes). Returns an AES-256 encrypted PDF. |
| `POST /api/unlock` | Encrypted PDF and its `password`. Omit the password for a PDF that opens without one. Returns an unencrypted PDF. |
| `POST /api/extract-text` | Unencrypted PDF with up to 1,000 pages. Returns embedded text in a UTF-8 text file. |
| `POST /api/ocr` | Unencrypted PDF with up to 20 pages. Recognizes English text and returns a UTF-8 text file. |

Passwords cannot contain line breaks or NUL characters. Changing a PDF's
protection can invalidate digital signatures. Results use the existing
session-protected download URL and return `success`, `message`, `filename` and
`downloadUrl`. Processing has a 45-second deadline (504). Output is limited to
100 MiB for PDFs and 5 MiB for text (413). Missing executables return 503 and a
document with no extracted or recognized text returns 422.

## Responses and downloads

Edit and sign return `success`, `message`, `downloadUrl` and `filename`, without `pageCount`. Retrieve the exact returned URL with a GET request. URL-encode spaces if your client does not do so automatically. Downloads require the same session cookie, expire within the one-hour session lifetime and become unavailable after restart. Expired files are removed by best-effort startup/minute cleanup.

Invalid content, missing input, invalid pages and invalid options return 400 with a generic `error`. Upload limits return 413, disallowed host/origin returns 403, request-rate limits return 429 (with Retry-After), and concurrent/session capacity returns 503. Numeric values must be finite and in range; zero coordinates and margins are preserved. UI defaults can differ from server defaults.

## Placeholder endpoints

These routes perform no document processing and return 501 for otherwise accepted requests:

`/api/pdf-to-word`, `/api/word-to-pdf`, `/api/pdf-to-ppt`, `/api/ppt-to-pdf`, `/api/pdf-to-excel`, `/api/excel-to-pdf`, `/api/pdf-to-image`, `/api/html-to-pdf`.

The server returns 501 before parsing or saving uploads. Do not use these routes as converters.
