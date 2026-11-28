const securityTextTools = {
    protect: ['Protect PDF', 'Require a password to open the PDF. Changing protection can invalidate digital signatures.', 'Download protected PDF'],
    unlock: ['Unlock PDF', 'Remove password protection from a PDF you have permission to unlock. Leave the password blank if the PDF opens without one. Changing protection can invalidate digital signatures.', 'Download unlocked PDF'],
    ocr: ['OCR PDF', 'Recognize English text in scanned PDFs of up to 20 pages and download it as a text file.', 'Download recognized text'],
    'extract-text': ['Extract Text', 'Download embedded text as a text file. For scanned pages, use OCR PDF.', 'Download extracted text']
};

let securityTextTool;
let securityTextJob;
let securityTextUrl;
const SECURITY_TEXT_MIB = 1024 * 1024;

function securityTextElement(name) {
    return document.getElementById(`security-text-${name}`);
}

function clearSecurityTextResult() {
    if (securityTextUrl) URL.revokeObjectURL(securityTextUrl);
    securityTextUrl = undefined;
    const download = securityTextElement('download');
    download.removeAttribute('href');
    download.removeAttribute('download');
    download.classList.add('hidden');
    securityTextElement('status').textContent = '';
}

function resetSecurityText() {
    securityTextJob?.controller.abort();
    securityTextJob = undefined;
    securityTextTool = undefined;
    securityTextElement('form').reset();
    securityTextElement('fields').disabled = false;
    clearSecurityTextResult();
}

function openSecurityText(tool) {
    securityTextTool = tool;
    const [title, description, download] = securityTextTools[tool];
    const protect = tool === 'protect';
    const needsPassword = protect || tool === 'unlock';
    const password = securityTextElement('password');
    password.disabled = !needsPassword;
    password.required = protect;
    password.maxLength = protect ? 127 : 1024;
    password.autocomplete = protect ? 'new-password' : 'off';
    securityTextElement('password-label').textContent = protect ? 'New PDF password' : 'PDF password';
    securityTextElement('password-group').classList.toggle('hidden', !needsPassword);
    securityTextElement('confirm-group').classList.toggle('hidden', !protect);
    securityTextElement('confirm').required = protect;
    securityTextElement('confirm').disabled = !protect;
    securityTextElement('title').textContent = title;
    securityTextElement('description').textContent = description;
    securityTextElement('submit').textContent = title;
    securityTextElement('download').textContent = download;
    securityTextElement('tool').classList.remove('hidden');
}

function initSecurityText() {
    const form = securityTextElement('form');
    const status = securityTextElement('status');
    const password = securityTextElement('password');
    const confirm = securityTextElement('confirm');
    form.addEventListener('input', clearSecurityTextResult);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!securityTextTool || securityTextJob) return;
        clearSecurityTextResult();
        const file = securityTextElement('file').files[0];
        if (!file?.size || file.size > 50 * SECURITY_TEXT_MIB) {
            status.textContent = 'Choose a nonempty PDF no larger than 50 MiB.';
            return;
        }
        const tool = securityTextTool;
        const secret = password.disabled ? '' : password.value;
        if (tool === 'protect' && secret !== confirm.value) {
            status.textContent = 'The passwords do not match.';
            confirm.focus();
            return;
        }
        if (tool === 'protect' && (!secret.trim() || new TextEncoder().encode(secret).length > 127)) {
            status.textContent = 'Enter a password of up to 127 UTF-8 bytes.';
            password.focus();
            return;
        }
        if (secret.includes('\0')) {
            status.textContent = 'Enter a password without NUL characters.';
            return;
        }
        const job = { controller: new AbortController() };
        const { signal } = job.controller;
        securityTextJob = job;
        securityTextElement('fields').disabled = true;
        const updateStatus = message => {
            if (!signal.aborted) status.textContent = message;
        };
        updateStatus('Reading PDF…');
        const cancelled = new Promise((_, reject) => {
            signal.addEventListener('abort', () => {
                job.render?.cancel();
                job.worker?.terminate();
                void job.task?.destroy().catch(() => {});
                reject(signal.reason);
            }, { once: true });
        });
        const timer = setTimeout(() => job.controller.abort(new Error('Processing took too long. Try a smaller PDF.')),
            tool === 'ocr' ? 180_000 : 60_000);
        try {
            const isText = tool === 'extract-text' || tool === 'ocr';
            const output = await Promise.race([
                cancelled,
                isText ? readSecurityText(tool, file, job, updateStatus) : changePdfPassword(tool, file, secret, job)
            ]);
            signal.throwIfAborted();
            const extension = isText ? 'txt' : 'pdf';
            const name = securityTextElement('filename').value.trim() || file.name.replace(/\.pdf$/i, '') + '-' + tool;
            const base = name.replace(/\.(?:pdf|txt)$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim() || 'document';
            const link = securityTextElement('download');
            securityTextUrl = URL.createObjectURL(output);
            link.href = securityTextUrl;
            link.download = `${base}.${extension}`;
            link.classList.remove('hidden');
            status.textContent = 'Your download is ready.';
            password.value = '';
            confirm.value = '';
        } catch (error) {
            if (securityTextJob === job) status.textContent = error?.message || 'Could not process this PDF.';
        } finally {
            clearTimeout(timer);
            job.worker?.terminate();
            if (!signal.aborted) void job.task?.destroy().catch(() => {});
            if (securityTextJob === job) {
                securityTextJob = undefined;
                securityTextElement('fields').disabled = false;
            }
        }
    });
}

function changePdfPassword(tool, file, password, job) {
    return new Promise((resolve, reject) => {
        const worker = new Worker('js/pdf-password-worker.js');
        job.worker = worker;
        worker.onmessage = ({ data }) => {
            if (data.error) reject(new Error(data.error));
            else resolve(new Blob([data.bytes], { type: 'application/pdf' }));
        };
        worker.onerror = () => reject(new Error('Could not start the PDF password tool.'));
        worker.postMessage({ tool, file, password });
    });
}

async function readSecurityText(tool, file, job, updateStatus) {
    const { signal } = job.controller;
    const buffer = await file.arrayBuffer();
    signal.throwIfAborted();
    const task = pdfjsLib.getDocument({ data: buffer, isEvalSupported: false });
    job.task = task;
    const pdf = await task.promise.catch(error => {
        if (error.name === 'PasswordException') throw new Error('Unlock this PDF before extracting text.');
        throw new Error('Choose a valid PDF.');
    });
    const maxPages = tool === 'ocr' ? 20 : 1000;
    if (pdf.numPages < 1 || pdf.numPages > maxPages) throw new Error(`Choose a PDF with 1 to ${maxPages} pages.`);

    let ocr;
    try {
        if (tool === 'ocr') {
            updateStatus('Loading English OCR…');
            const assets = new URL('vendor/tesseract/', document.baseURI);
            ocr = await Tesseract.createWorker('eng', 1, {
                workerPath: new URL('worker.min.js', assets).href,
                corePath: new URL('tesseract-core-lstm.wasm.js', assets).href,
                langPath: assets.href,
                workerBlobURL: false,
                logger: () => {},
                errorHandler: () => job.controller.abort(new Error('Could not load or run English OCR. Try again.'))
            });
            if (signal.aborted) void ocr.terminate();
            else signal.addEventListener('abort', () => void ocr.terminate(), { once: true });
        }
        const pages = [];
        const encoder = new TextEncoder();
        let size = 0;
        for (let number = 1; number <= pdf.numPages; number++) {
            signal.throwIfAborted();
            updateStatus(`${ocr ? 'Recognizing' : 'Reading'} page ${number} of ${pdf.numPages}…`);
            const page = await pdf.getPage(number);
            try {
                const text = ocr
                    ? (await ocr.recognize(await renderOcrPage(page, job))).data.text.trim()
                    : await readEmbeddedPageText(page);
                size += encoder.encode(text).length + 3;
                if (size > 5 * SECURITY_TEXT_MIB) throw new Error('The text exceeds 5 MiB.');
                pages.push(text);
            } finally {
                page.cleanup();
            }
        }
        if (!pages.some(text => text.trim())) {
            throw new Error(ocr ? 'No text was recognized on these pages.' : 'No embedded text was found. Try OCR PDF for a scanned document.');
        }
        return new Blob([pages.join('\n\f\n')], { type: 'text/plain;charset=utf-8' });
    } finally {
        if (!signal.aborted) await ocr?.terminate();
    }
}

async function readEmbeddedPageText(page) {
    const { items } = await page.getTextContent();
    return items.map(item => (item.str ?? '') + (item.hasEOL ? '\n' : '')).join('').trim();
}

async function renderOcrPage(page, job) {
    const original = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(4, 2500 / Math.max(original.width, original.height)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    try {
        job.controller.signal.throwIfAborted();
        job.render = page.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#fff' });
        await job.render.promise;
        return await new Promise((resolve, reject) => canvas.toBlob(
            blob => blob ? resolve(blob) : reject(new Error('Could not render a scanned page.')), 'image/png'
        ));
    } finally {
        job.render = undefined;
        canvas.width = 0;
        canvas.height = 0;
    }
}
