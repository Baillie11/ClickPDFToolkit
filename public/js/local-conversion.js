const converterResets = [];

function initLocalConverters() {
    for (const format of ['excel', 'html']) {
        const form = document.getElementById(format + '-conversion');
        const { file, source, size, orientation, filename } = form.elements;
        const controls = form.querySelector('fieldset');
        const button = form.querySelector('.convert-btn');
        const error = form.querySelector('[role="alert"]');
        const result = form.querySelector('.result');
        const download = result.querySelector('a');
        const card = document.querySelector(`[data-tool="${format}-to-pdf"]`);
        let worker, cancel, downloadUrl, revision = 0;

        function clearFeedback() {
            if (downloadUrl) URL.revokeObjectURL(downloadUrl);
            downloadUrl = null;
            download.removeAttribute('href');
            result.classList.add('hidden');
            error.classList.add('hidden');
        }

        converterResets.push(() => {
            revision++;
            cancel?.();
            form.reset();
            controls.disabled = false;
            button.textContent = 'Convert to PDF';
            clearFeedback();
        });

        card.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                card.click();
            }
        });
        form.addEventListener('input', clearFeedback);
        form.addEventListener('reset', clearFeedback);
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (controls.disabled) return;
            const current = ++revision;
            const selected = file.files[0];
            clearFeedback();
            controls.disabled = true;
            button.textContent = 'Converting…';
            try {
                const base = selected?.name.replace(/\.[^.]+$/, '') || format;
                const definition = {
                    pageSize: size.value,
                    pageOrientation: orientation.value,
                    pageMargins: [36, 40, 36, 40],
                    defaultStyle: { fontSize: 11 },
                    info: { title: base, creator: 'Click PDF' }
                };
                let buffer;
                if (format === 'excel') {
                    if (!selected?.size || selected.size > 10 * 1024 * 1024 || !/\.xlsx?$/i.test(selected.name)) {
                        throw new Error('Choose a non-empty XLS or XLSX file up to 10 MiB.');
                    }
                    buffer = await selected.arrayBuffer();
                    if (/\.xlsx$/i.test(selected.name)) {
                        validateOfficeArchive(buffer, 'XLSX', 'xl/workbook.xml');
                    } else if (buffer.byteLength < 8 || new DataView(buffer).getBigUint64(0) !== 0xd0cf11e0a1b11ae1n) {
                        throw new Error('Choose a valid XLS file, or save the workbook as XLSX.');
                    }
                } else {
                    if (selected && !/\.html?$/i.test(selected.name)) throw new Error('Choose an HTML or HTM file.');
                    if (selected?.size > 1024 * 1024) throw new Error('Choose an HTML file up to 1 MiB.');
                    const markup = selected ? await selected.text() : source.value;
                    if (!markup.trim() || new Blob([markup]).size > 1024 * 1024) {
                        throw new Error('Enter HTML or choose a non-empty HTML file up to 1 MiB.');
                    }
                    await loadWordLibraries();
                    if (current !== revision) return;
                    definition.content = wordPdfContent(markup, { htmlInput: true });
                    if (!definition.content.length) throw new Error('No convertible content was found in this HTML.');
                }
                if (current !== revision) return;
                const blob = await new Promise((resolve, reject) => {
                    worker = new Worker('js/local-conversion-worker.js');
                    const finish = (message, output) => {
                        clearTimeout(timer);
                        worker.terminate();
                        worker = null;
                        cancel = null;
                        if (message) reject(new Error(message));
                        else resolve(output);
                    };
                    const timer = setTimeout(() => finish('Conversion took too long. Try a smaller file.'), 45000);
                    cancel = () => finish('Conversion cancelled.');
                    worker.onmessage = ({ data }) => finish(data.error, data.blob);
                    worker.onerror = () => finish('The PDF converter could not start. Refresh and try again.');
                    worker.postMessage({ definition, buffer }, buffer ? [buffer] : []);
                });
                if (current !== revision) return;
                if (blob.size > 50 * 1024 * 1024) throw new Error('The PDF exceeds the 50 MiB download limit.');
                downloadUrl = URL.createObjectURL(blob);
                download.href = downloadUrl;
                download.download = ((filename.value.trim() || base).replace(/\.pdf$/i, '')
                    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 100) || format) + '.pdf';
                result.classList.remove('hidden');
            } catch (failure) {
                if (current !== revision) return;
                error.textContent = failure.message || 'Conversion failed. Try a simpler document.';
                error.classList.remove('hidden');
            } finally {
                if (current === revision) {
                    controls.disabled = false;
                    button.textContent = 'Convert to PDF';
                }
            }
        });
    }
}

function resetLocalConverters() {
    converterResets.forEach(reset => reset());
}
