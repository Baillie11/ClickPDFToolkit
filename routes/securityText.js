const { execFile } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const router = require('express').Router();

const MiB = 1024 * 1024;
const tools = {
    protect: { limit: 100 * MiB, name: 'protected-document', message: 'Password protection added.' },
    unlock: { limit: 100 * MiB, name: 'unlocked-document', message: 'Password protection removed.' },
    'extract-text': { limit: 5 * MiB, name: 'extracted-text', message: 'Text extracted.' },
    ocr: { limit: 5 * MiB, name: 'recognized-text', message: 'Text recognized.' }
};

function failure(status, message) {
    return Object.assign(new Error(message), { status });
}

function run(command, args, signal, maxBuffer, input) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const child = execFile(command, args, {
            encoding: 'buffer', signal, maxBuffer, windowsHide: true,
            env: { ...process.env, LC_ALL: 'C', OMP_THREAD_LIMIT: '1' }
        }, (error, stdout) => {
            if (error?.code === 'ENOENT') {
                reject(failure(503, `This tool requires ${command} on the server.`));
            } else if (error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
                reject(failure(413, 'The processing result exceeds the size limit.'));
            } else if (error) {
                reject(error);
            } else {
                resolve(stdout);
            }
        });
        // A child that fails to start or exits early can close its input pipe.
        child.stdin.on('error', () => {});
        child.stdin.end(input);
    });
}

async function changeProtection(tool, file, password, signal, limit) {
    const encrypted = await run('qpdf', ['--is-encrypted', file], signal, MiB)
        .then(() => true, error => {
            if (error.code === 2) return false;
            throw error;
        });
    if (tool === 'protect' && encrypted) throw failure(400, 'Unlock this PDF before setting a new password.');
    if (tool === 'unlock' && !encrypted) throw failure(400, 'Choose a password-protected PDF.');

    // qpdf reads one argument per line from stdin, keeping passwords out of argv.
    const options = tool === 'protect'
        ? ['--encrypt', `--user-password=${password}`, `--owner-password=${randomBytes(32).toString('hex')}`, '--bits=256', '--']
        : [`--password=${password}`, '--decrypt'];
    return run('qpdf', [file, '@-', '-'], signal, limit, [...options, ''].join('\n'));
}

async function extractText(tool, file, signal, limit) {
    const info = (await run('pdfinfo', [file], signal, MiB)).toString('utf8');
    const count = Number(/^Pages:\s+(\d+)\s*$/m.exec(info)?.[1]);
    const maxPages = tool === 'ocr' ? 20 : 1000;
    if (!count || count > maxPages) throw failure(400, `Choose a PDF with 1 to ${maxPages} pages.`);

    if (tool === 'extract-text') {
        return run('pdftotext', ['-enc', 'UTF-8', file, '-'], signal, limit);
    }

    const pages = [];
    let size = 0;
    for (let page = 1; page <= count; page++) {
        const number = String(page);
        const image = await run('pdftoppm', [
            '-f', number, '-l', number, '-singlefile', '-scale-to', '2500', '-png', '-gray', file
        ], signal, 16 * MiB);
        const content = await run('tesseract', ['stdin', 'stdout', '-l', 'eng'], signal, limit, image);
        const text = content.toString('utf8').trim();
        size += Buffer.byteLength(text) + 3;
        if (size > limit) throw failure(413, 'The recognized text exceeds 5 MiB.');
        pages.push(text);
    }
    return Buffer.from(pages.join('\n\f\n'));
}

for (const [tool, config] of Object.entries(tools)) {
    router.post(`/${tool}`, (req, res) => {
        req.app.get('upload').array('pdf', 1)(req, res, async () => {
            if (req.files?.length !== 1) throw failure(400, 'Choose one PDF.');
            const isText = tool === 'ocr' || tool === 'extract-text';
            const password = req.body.password ?? '';
            if (!isText && (typeof password !== 'string' || /[\0\r\n]/.test(password) ||
                Buffer.byteLength(password) > (tool === 'protect' ? 127 : 1024) ||
                (tool === 'protect' && !password.trim()))) {
                throw failure(400, tool === 'protect'
                    ? 'Enter a password of up to 127 UTF-8 bytes without line breaks.'
                    : 'Enter a valid PDF password without line breaks.');
            }

            const controller = new AbortController();
            const cancel = () => controller.abort();
            const timeout = setTimeout(cancel, 45_000);
            res.once('close', cancel);
            let filename;
            try {
                const file = req.files[0].path;
                const bytes = isText
                    ? await extractText(tool, file, controller.signal, config.limit)
                    : await changeProtection(tool, file, password, controller.signal, config.limit);
                controller.signal.throwIfAborted();
                if (isText && !bytes.toString('utf8').trim()) {
                    throw failure(422, tool === 'ocr'
                        ? 'No text was recognized on these pages.'
                        : 'No embedded text was found. Try OCR PDF for a scanned document.');
                }
                filename = await req.app.get('saveOutput')(req, bytes, req.body.outputFilename, config.name, isText ? 'txt' : 'pdf');
                controller.signal.throwIfAborted();
                res.json({
                    success: true, message: config.message, filename,
                    downloadUrl: `${req.app.get('basePath')}/download/${encodeURIComponent(filename)}`
                });
            } catch (error) {
                if (filename) await req.app.get('discardOutput')(req, filename);
                if (res.destroyed) return;
                if (controller.signal.aborted) throw failure(504, 'Processing took too long. Try a smaller document.');
                if (error.status) throw error;
                throw failure(400, tool === 'unlock'
                    ? 'Could not unlock this PDF. Check the password and file.'
                    : 'Could not process this PDF. Check that the file is valid and unencrypted.');
            } finally {
                clearTimeout(timeout);
                res.off('close', cancel);
            }
        });
    });
}

module.exports = router;
