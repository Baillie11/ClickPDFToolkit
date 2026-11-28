const watermarkElement = name => document.getElementById('watermark-' + name);
let watermarkRequest;

function syncWatermarkType() {
    const useImage = watermarkElement('type').value === 'image';
    for (const [name, enabled] of [['text', !useImage], ['image', useImage]]) {
        watermarkElement(name + '-group').classList.toggle('hidden', !enabled);
        watermarkElement(name).disabled = !enabled;
        watermarkElement(name).required = enabled;
    }
}

function clearWatermarkFeedback() {
    watermarkElement('result').classList.add('hidden');
    watermarkElement('download').removeAttribute('href');
    watermarkElement('error').classList.add('hidden');
}

function resetWatermarkPdfForm() {
    watermarkRequest?.abort();
    watermarkRequest = undefined;
    watermarkElement('form').reset();
    watermarkElement('controls').disabled = false;
    watermarkElement('submit').textContent = 'Apply watermark';
    watermarkElement('opacity-value').textContent = watermarkElement('opacity').value + '%';
    syncWatermarkType();
    clearWatermarkFeedback();
}

function initWatermarkPdf() {
    const form = watermarkElement('form');
    watermarkElement('type').addEventListener('change', syncWatermarkType);
    form.addEventListener('input', clearWatermarkFeedback);
    document.querySelector('[data-tool="watermark"]').addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        showTool('watermark');
        watermarkElement('pdf').focus();
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (watermarkRequest) return;
        clearWatermarkFeedback();
        const body = new FormData(form);
        const request = new AbortController();
        watermarkRequest = request;
        watermarkElement('controls').disabled = true;
        watermarkElement('submit').textContent = 'Applying watermark…';
        try {
            const response = await fetch('api/watermark', { method: 'POST', body, signal: request.signal });
            const result = await response.json().catch(() => ({}));
            if (watermarkRequest !== request) return;
            if (!response.ok || !result.success) {
                throw new Error(result.error || 'Could not apply the watermark. Check the files and try again.');
            }
            watermarkElement('download').href = result.downloadUrl;
            watermarkElement('message').textContent = result.pageCount === 1 ? 'Watermarked 1 page.' : `Watermarked ${result.pageCount} pages.`;
            watermarkElement('result').classList.remove('hidden');
        } catch (error) {
            if (watermarkRequest !== request) return;
            watermarkElement('error').textContent = error.message;
            watermarkElement('error').classList.remove('hidden');
        } finally {
            if (watermarkRequest === request) {
                watermarkRequest = undefined;
                watermarkElement('controls').disabled = false;
                watermarkElement('submit').textContent = 'Apply watermark';
            }
        }
    });
}
