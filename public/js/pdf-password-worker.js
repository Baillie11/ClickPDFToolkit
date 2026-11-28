importScripts('../vendor/qpdf/qpdf.js');

self.addEventListener('message', async ({ data: { tool, file, password } }) => {
    const input = '/source/input.pdf';
    const output = '/result.pdf';
    const protect = tool === 'protect';
    const limit = 100 * 1024 * 1024;
    const errorMessage = protect ? 'Could not protect this PDF.' : 'Could not unlock this PDF. Check the password and file.';
    try {
        const qpdf = await Module({
            locateFile: () => '../vendor/qpdf/qpdf.wasm',
            print: () => {},
            printErr: () => {}
        });
        qpdf.FS.mkdir('/source');
        qpdf.FS.mount(qpdf.WORKERFS, { blobs: [{ name: 'input.pdf', data: file }] }, '/source');
        const passwordOption = `--password=${password}`;
        const probe = protect ? ['--is-encrypted', input] : [passwordOption, '--is-encrypted', input];
        const status = qpdf.callMain(probe);
        if (protect && status === 0) throw new Error('Unlock this PDF before setting a new password.');
        if (!protect && status !== 0) throw new Error(errorMessage);

        const args = protect
            ? ['--encrypt', `--user-password=${password}`, `--owner-password=${randomOwnerPassword()}`, '--bits=256', '--']
            : [passwordOption, '--decrypt'];
        if (qpdf.callMain([input, ...args, output]) !== 0) throw new Error(errorMessage);
        if (qpdf.FS.stat(output).size > limit) throw new Error('The output PDF exceeds 100 MiB.');
        const bytes = qpdf.FS.readFile(output);
        self.postMessage({ bytes }, [bytes.buffer]);
    } catch (error) {
        self.postMessage({ error: error instanceof Error ? error.message : errorMessage });
    }
}, { once: true });

function randomOwnerPassword() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
