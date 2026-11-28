let resetPowerPointPdfForm;

function initPowerPointPdf() {
    const element = name => document.getElementById('powerpoint-' + name);
    const form = element('form');
    const input = element('input');
    const convert = element('convert');
    const progress = element('progress');
    const error = element('error');
    const result = element('result');
    const download = element('download');
    let busy = false;
    let resultUrl;

    function clearResult() {
        if (resultUrl) URL.revokeObjectURL(resultUrl);
        resultUrl = undefined;
        download.removeAttribute('href');
        result.classList.add('hidden');
        progress.textContent = '';
        error.classList.add('hidden');
    }

    resetPowerPointPdfForm = () => {
        form.reset();
        convert.disabled = true;
        clearResult();
    };

    document.querySelector('[data-tool="ppt-to-pdf"]').addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            showTool('ppt-to-pdf');
        }
    });
    input.addEventListener('change', () => {
        clearResult();
        convert.disabled = !input.files.length || busy;
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const file = input.files[0];
        if (busy || !file) return;
        clearResult();
        busy = true;
        input.disabled = true;
        convert.disabled = true;
        progress.textContent = 'Reading presentation…';
        let renderer;
        try {
            if (!/\.pptx$/i.test(file.name) || !file.size || file.size > 20 * 1024 * 1024) {
                throw new Error('Choose one non-empty PPTX file no larger than 20 MiB.');
            }
            const { PptxRenderer, exportToPdf } = await import('../vendor/pptx/pptx-browser.js');
            renderer = new PptxRenderer();
            try {
                await renderer.load(file);
            } catch {
                throw new Error('This presentation could not be opened. Choose a valid, unencrypted PPTX file.');
            }
            const { cx, cy } = renderer.slideSize;
            if (!renderer.slideCount || renderer.slideCount > 80 || cx <= 0 || cy <= 0 ||
                !Number.isFinite(cx) || !Number.isFinite(cy) || cx / cy > 10 || cy / cx > 10) {
                throw new Error('Choose a presentation with 1–80 slides and valid slide dimensions.');
            }
            const width = Math.max(1, Math.round(1920 * Math.min(1, cx / cy)));
            const bytes = await exportToPdf(renderer, {
                width,
                onProgress: (done, total) => {
                    if (input.files[0] === file) progress.textContent = `Converting slides… ${done} of ${total}`;
                }
            });
            if (input.files[0] !== file) return;
            resultUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
            download.href = resultUrl;
            download.download = file.name.replace(/\.pptx$/i, '.pdf');
            progress.textContent = `${renderer.slideCount} slides converted.`;
            result.classList.remove('hidden');
        } catch (failure) {
            if (input.files[0] === file) {
                progress.textContent = '';
                error.textContent = failure.message || 'Could not convert this presentation.';
                error.classList.remove('hidden');
            }
        } finally {
            renderer?.destroy();
            busy = false;
            input.disabled = false;
            convert.disabled = !input.files.length;
        }
    });
}
