const pdfExportFormats = {
    'pdf-to-word': {
        title: 'PDF to Word', extension: 'docx', global: 'docx', library: 'docx/docx.umd.js',
        description: 'Extract selectable text into an editable Word document. Pages without text are included as images. Original formatting is simplified.'
    },
    'pdf-to-ppt': {
        title: 'PDF to PowerPoint', extension: 'pptx', global: 'PptxGenJS', library: 'pptxgenjs/pptxgen.bundle.js',
        description: 'Turn each PDF page into a slide image. The page appearance is preserved, including scans.'
    },
    'pdf-to-excel': {
        title: 'PDF to Excel', extension: 'xlsx', global: 'XLSX', library: 'excel/xlsx.full.min.js',
        description: 'Extract selectable text into one sheet per page. Rows and columns are estimated from text position. Scanned tables require OCR first.'
    }
};

const pdfExportLimit = 50 * 1024 * 1024;
const pdfExportLibraries = new Map();
let pdfExportForm;

function initPdfExport(workspace) {
    const form = workspace.querySelector('form');
    const input = form.elements.pdf;
    const controls = form.querySelector('fieldset');
    const button = form.querySelector('button');
    const status = document.getElementById('pdf-export-status');
    const error = document.getElementById('pdf-export-error');
    const result = form.querySelector('.result');
    const download = result.querySelector('a');
    let format, active, url;

    function clearFeedback() {
        if (url) URL.revokeObjectURL(url);
        url = undefined;
        download.removeAttribute('href');
        result.classList.add('hidden');
        error.classList.add('hidden');
        status.textContent = '';
    }

    function reset() {
        const previous = active;
        active = undefined;
        if (previous) {
            previous.cancelled = true;
            previous.task?.destroy().catch(() => {});
        }
        form.reset();
        controls.disabled = false;
        clearFeedback();
    }

    pdfExportForm = {
        reset,
        open(tool) {
            reset();
            format = pdfExportFormats[tool];
            document.getElementById('pdf-export-title').textContent = format.title;
            document.getElementById('pdf-export-description').textContent = format.description + ' Your PDF stays in this browser.';
            button.textContent = 'Convert to ' + format.extension.toUpperCase();
            workspace.classList.remove('hidden');
        }
    };

    for (const tool of Object.keys(pdfExportFormats)) {
        const card = document.querySelector('[data-tool="' + tool + '"]');
        card.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                card.click();
            }
        });
    }

    input.addEventListener('change', clearFeedback);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (active) return;
        clearFeedback();
        const file = input.files[0];
        const job = { cancelled: false };
        const selected = format;
        active = job;
        controls.disabled = true;
        status.textContent = 'Opening PDF…';

        try {
            if (!file?.size || file.size > 25 * 1024 * 1024 || !/\.pdf$/i.test(file.name)) {
                throw new Error('Choose a non-empty PDF file up to 25 MiB.');
            }
            const data = await file.arrayBuffer();
            if (job.cancelled) return;
            job.task = pdfjsLib.getDocument({ data, isEvalSupported: false });
            const pdf = await job.task.promise;
            if (pdf.numPages > 50) throw new Error('Choose a PDF with 50 pages or fewer.');
            const library = await loadPdfExportLibrary(selected);
            if (job.cancelled) return;
            const blob = await exportPdf(pdf, selected.extension, library, job, (page, count) => {
                status.textContent = 'Converting page ' + page + ' of ' + count + '…';
            });
            if (job.cancelled) return;
            if (blob.size > pdfExportLimit) throw new Error('The result exceeds 50 MiB. Try splitting the PDF.');
            url = URL.createObjectURL(blob);
            download.href = url;
            const name = file.name.replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 100);
            download.download = (name || 'converted') + '.' + selected.extension;
            download.textContent = 'Download ' + selected.extension.toUpperCase();
            result.classList.remove('hidden');
            status.textContent = 'Conversion complete.';
        } catch (failure) {
            if (job.cancelled) return;
            status.textContent = '';
            error.textContent = failure.name === 'PasswordException'
                ? 'Open an unlocked copy of this PDF and try again.'
                : failure.message || 'Could not convert this PDF.';
            error.classList.remove('hidden');
        } finally {
            if (active === job) {
                if (job.task) await job.task.destroy().catch(() => {});
                if (active === job) {
                    active = undefined;
                    controls.disabled = false;
                }
            }
        }
    });
}

function openPdfExport(tool) {
    pdfExportForm.open(tool);
}

function resetPdfExport() {
    pdfExportForm.reset();
}

function loadPdfExportLibrary(format) {
    if (window[format.global]) return Promise.resolve(window[format.global]);
    if (!pdfExportLibraries.has(format.global)) {
        pdfExportLibraries.set(format.global, new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'vendor/' + format.library;
            script.onload = () => {
                if (window[format.global]) resolve(window[format.global]);
                else reject(new Error('The export library could not start. Refresh and try again.'));
            };
            script.onerror = () => reject(new Error('The export library could not load. Try again.'));
            document.head.append(script);
        }).catch(error => {
            pdfExportLibraries.delete(format.global);
            throw error;
        }));
    }
    return pdfExportLibraries.get(format.global);
}

async function exportPdf(pdf, extension, library, job, progress) {
    const wordPages = [];
    const slides = extension === 'pptx' ? new library() : null;
    const workbook = extension === 'xlsx' ? library.utils.book_new() : null;
    let slideWidth, slideHeight;
    let imageBytes = 0;
    let hasText = false;
    for (let number = 1; number <= pdf.numPages; number++) {
        if (job.cancelled) return;
        progress(number, pdf.numPages);
        const page = await pdf.getPage(number);
        try {
            const rows = slides ? [] : await pdfExportTextRows(page);
            hasText ||= rows.length > 0;
            if (job.cancelled) return;
            if (slides || (!workbook && !rows.length)) {
                const image = await renderPdfExportPage(page);
                if (job.cancelled) return;
                imageBytes += image.blob.size;
                if (imageBytes > pdfExportLimit) throw new Error('The rendered pages exceed 50 MiB. Try splitting the PDF.');
                if (slides) {
                    if (number === 1) {
                        const aspect = image.width / image.height;
                        slideWidth = Math.min(13.33, 10 * aspect);
                        slideHeight = Math.min(10, 13.33 / aspect);
                        slides.defineLayout({ name: 'PDF', width: slideWidth, height: slideHeight });
                        slides.layout = 'PDF';
                    }
                    const url = await pdfExportDataUrl(image.blob);
                    if (job.cancelled) return;
                    const slide = slides.addSlide();
                    const scale = Math.min(slideWidth / image.width, slideHeight / image.height);
                    const w = image.width * scale;
                    const h = image.height * scale;
                    slide.addImage({ data: url, x: (slideWidth - w) / 2, y: (slideHeight - h) / 2, w, h });
                } else {
                    const scale = Math.min(600 / image.width, 850 / image.height);
                    wordPages.push([new library.Paragraph({ pageBreakBefore: number > 1, children: [
                        new library.ImageRun({
                            type: 'jpg', data: new Uint8Array(await image.blob.arrayBuffer()),
                            transformation: { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) }
                        })
                    ] })]);
                }
            } else if (workbook) {
                library.utils.book_append_sheet(workbook, library.utils.aoa_to_sheet(pdfExportTable(rows)), 'Page ' + number);
            } else {
                wordPages.push(rows.map((row, index) => new library.Paragraph({
                    pageBreakBefore: number > 1 && index === 0,
                    text: pdfExportCells(row).map(cell => cell.text).join(' ')
                })));
            }
        } finally {
            page.cleanup();
        }
    }
    if (slides) return slides.write({ outputType: 'blob', compression: true });
    if (workbook) {
        if (!hasText) throw new Error('No selectable text was found. Run OCR on the PDF first.');
        const data = library.write(workbook, { bookType: 'xlsx', type: 'array', compression: true });
        return new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    }
    return library.Packer.toBlob(new library.Document({ sections: [{ children: wordPages.flat() }] }));
}

async function pdfExportTextRows(page) {
    const viewport = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    if (items.length > 30000) throw new Error('A page contains too many text fragments to export.');
    const fragments = items.filter(item => item.str?.trim()).map(item => {
        const transform = pdfjsLib.Util.transform(viewport.transform, item.transform);
        return { x: transform[4], y: transform[5], width: item.width, height: item.height, text: item.str.trim() };
    }).sort((a, b) => a.y - b.y || a.x - b.x);
    const rows = [];
    for (const fragment of fragments) {
        const row = rows.at(-1);
        if (!row || fragment.y - row[0].y > Math.max(2, Math.min(fragment.height, row[0].height) / 3)) {
            rows.push([fragment]);
        } else {
            row.push(fragment);
        }
    }
    return rows;
}

function pdfExportCells(row) {
    const cells = [];
    for (const fragment of row.slice().sort((a, b) => a.x - b.x)) {
        const previous = cells.at(-1);
        const gap = previous ? fragment.x - previous.right : Infinity;
        if (gap > Math.max(9, fragment.height * 0.8)) {
            cells.push({ x: fragment.x, right: fragment.x + fragment.width, text: fragment.text });
        } else {
            previous.text += (gap > 0.5 ? ' ' : '') + fragment.text;
            previous.right = Math.max(previous.right, fragment.x + fragment.width);
        }
    }
    return cells;
}

function pdfExportTable(rows) {
    const lines = rows.map(pdfExportCells);
    const positions = lines.flat().map(cell => cell.x).sort((a, b) => a - b);
    const columns = [];
    for (const x of positions) {
        if (!columns.length || x - columns.at(-1) > 12) columns.push(x);
    }
    if (columns.length > 256) throw new Error('A page has too many distinct text columns to export.');
    return lines.map(line => {
        const values = [];
        let column = 0;
        for (const cell of line) {
            while (column < columns.length - 1 && columns[column + 1] <= cell.x) column++;
            values[column] = values[column] === undefined ? cell.text : values[column] + ' ' + cell.text;
        }
        return values.map(value => {
            // Preserve identifiers, dates, and long numbers as text.
            if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) && value.replace(/\D/g, '').length <= 15) {
                return Number(value);
            }
            return value;
        });
    });
}

async function renderPdfExportPage(page) {
    const original = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2, 1800 / Math.max(original.width, original.height)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    try {
        await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#fff' }).promise;
        const blob = await new Promise((resolve, reject) => canvas.toBlob(
            result => result ? resolve(result) : reject(new Error('Could not render a PDF page.')), 'image/jpeg', 0.86
        ));
        return { blob, width: canvas.width, height: canvas.height };
    } finally {
        canvas.width = 0;
        canvas.height = 0;
    }
}

function pdfExportDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Could not read a rendered page.'));
        reader.readAsDataURL(blob);
    });
}
