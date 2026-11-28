const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const vm = require('node:vm');
const { once } = require('node:events');
const { PDFDocument } = require('pdf-lib');
const { createApp } = require('../server');

async function fixture(t, options = {}) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'clickpdf-test-'));
    const app = createApp({ storageRoot: root, rateLimit: 1000, ...options });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
        app.get('closeSecurity')();
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await fs.rm(root, { recursive: true, force: true });
    });
    const url = `http://127.0.0.1:${server.address().port}`;
    let cookie;
    async function post(route, fields = {}, files = [], headers = {}) {
        const body = new FormData();
        for (const [name, value] of Object.entries(fields)) body.append(name, value);
        for (const [name, data, filename, type] of files) body.append(name, new Blob([data], { type }), filename);
        const response = await fetch(url + route, { method: 'POST', body, headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } });
        const setCookie = response.headers.get('set-cookie');
        if (setCookie) cookie = setCookie.split(';')[0];
        return { response, data: await response.json() };
    }
    async function uploadsEmpty() {
        // Response delivery can precede the final async cleanup by one event-loop turn.
        for (let attempt = 0; attempt < 100; attempt++) {
            if ((await fs.readdir(path.join(root, 'uploads'))).length === 0) return;
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.deepEqual(await fs.readdir(path.join(root, 'uploads')), []);
    }
    return { app, server, url, root, post, uploadsEmpty, cookie: () => cookie };
}

async function inputs() {
    const png = await fs.readFile(path.join(__dirname, 'fixtures/sample.png'));
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]); doc.addPage([595, 842]);
    return { png, pdf: await doc.save() };
}

test('split extracts requested pages in order and creates ranges or separate pages under a subpath', async t => {
    const f = await fixture(t, { basePath: '/ClickPDF' });
    const source = await PDFDocument.create();
    for (let i = 1; i <= 4; i++) source.addPage([100 * i, 300]);
    source.getPage(2).setRotation(require('pdf-lib').degrees(90));
    const field = source.getForm().createTextField('name');
    field.setText('Example');
    field.addToPage(source.getPage(0), { x: 10, y: 20, width: 70, height: 20 });
    const file = ['pdf', await source.save(), 'source.pdf', 'application/pdf'];
    for (const [mode, pages, expected] of [
        ['extract', '3, 1-2', [[300, 100, 200]]],
        ['ranges', '1-2, 4', [[100, 200], [400]]],
        ['pages', '', [[100], [200], [300], [400]]]
    ]) {
        const { response, data } = await f.post('/ClickPDF/api/split', { mode, pages, outputFilename: 'Selected' }, [file]);
        assert.equal(response.status, 200);
        assert.equal(data.flattenedForms, true);
        assert.equal(data.files.length, expected.length);
        for (const [index, result] of data.files.entries()) {
            assert.ok(result.downloadUrl.startsWith('/ClickPDF/download/'));
            const download = await fetch(f.url + result.downloadUrl, { headers: { Cookie: f.cookie() } });
            assert.equal(download.status, 200);
            const doc = await PDFDocument.load(await download.arrayBuffer());
            assert.deepEqual(doc.getPages().map(page => page.getWidth()), expected[index]);
            assert.equal(doc.getForm().getFields().length, 0);
            if (mode === 'extract') assert.equal(doc.getPage(0).getRotation().angle, 90);
            assert.equal((await fetch(f.url + result.downloadUrl)).status, 404);
        }
        await f.uploadsEmpty();
    }
});

test('split rejects invalid selections and files without retaining uploads or output', async t => {
    const f = await fixture(t);
    const { pdf } = await inputs();
    const file = ['pdf', pdf, 'input.pdf', 'application/pdf'];
    for (const pages of ['', '0', '3', '2-1', '1,1', '1-2,2', '1,,2', '-1', '1.5', '1e2', '1-999999999999999999999999']) {
        assert.equal((await f.post('/api/split', { pages }, [file])).response.status, 400);
    }
    assert.equal((await f.post('/api/split', { mode: 'unknown', pages: '1' }, [file])).response.status, 400);
    assert.equal((await f.post('/api/split', { pages: '1' })).response.status, 400);
    assert.equal((await f.post('/api/split', { pages: '1' }, [file, file])).response.status, 413);
    assert.equal((await f.post('/api/split', { pages: '1' }, [['pdf', Buffer.from('%PDF-broken'), 'broken.pdf', 'application/pdf']])).response.status, 400);
    const many = await PDFDocument.create();
    for (let i = 0; i < 51; i++) many.addPage();
    assert.equal((await f.post('/api/split', { mode: 'pages' }, [['pdf', await many.save(), 'large.pdf', 'application/pdf']])).response.status, 400);
    await f.uploadsEmpty();
    assert.deepEqual(await fs.readdir(path.join(f.root, 'output')), []);
});

test('failed split rolls back earlier outputs and their download access', async t => {
    const f = await fixture(t);
    const save = f.app.get('saveOutput');
    let savedName;
    f.app.set('saveOutput', async (...args) => {
        if (savedName) throw new Error('Simulated disk failure');
        savedName = await save(...args);
        return savedName;
    });
    const { pdf } = await inputs();
    const result = await f.post('/api/split', { mode: 'pages' }, [['pdf', pdf, 'sample.pdf', 'application/pdf']]);
    assert.equal(result.response.status, 400);
    assert.deepEqual(await fs.readdir(path.join(f.root, 'output')), []);
    assert.equal((await fetch(f.url + '/download/' + encodeURIComponent(savedName), { headers: { Cookie: f.cookie() } })).status, 404);
    await f.uploadsEmpty();
});

test('page-selection parser bounds output counts, page counts and browser/server rules', () => {
    const { pageGroups } = require('../public/js/pageSelection');
    assert.deepEqual(pageGroups('extract', '4, 1-2', 4), [[3, 0, 1]]);
    assert.throws(() => pageGroups('extract', '1', 1001), /1,000/);
    assert.throws(() => pageGroups('ranges', Array.from({ length: 51 }, (_, i) => i + 1).join(','), 51), /50/);
    assert.throws(() => pageGroups('extract', '1-2,2-3', 3), /overlap/);
    assert.throws(() => pageGroups('extract', ' '.repeat(5001), 3));
    assert.equal(pageGroups('pages', '', 50).length, 50);
});

test('subpath hosting serves assets and all workflows with scoped, protected downloads', async t => {
    const f = await fixture(t, { basePath: '/ClickPDF' });
    const redirect = await fetch(f.url + '/ClickPDF?test=1', { redirect: 'manual' });
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.get('location'), '/ClickPDF/?test=1');
    const home = await fetch(f.url + '/ClickPDF/');
    assert.equal(home.status, 200);
    const html = await home.text();
    for (const asset of ['css/styles.css?v=logo-bounce', 'js/app.js', 'js/merge.js', 'js/reorder.js', 'js/rotate.js']) {
        assert.ok(html.includes(`"${asset}"`));
        assert.equal((await fetch(f.url + '/ClickPDF/' + asset)).status, 200);
    }
    assert.equal((await fetch(f.url + '/')).status, 404);
    assert.equal((await fetch(f.url + '/ClickPDF-other/')).status, 404);
    const { pdf, png } = await inputs();
    const file = ['pdf', pdf, 'sample.pdf', 'application/pdf'];
    const cases = [
        ['merge', {}, [['pdfs', pdf, 'one.pdf', 'application/pdf'], ['pdfs', pdf, 'two.pdf', 'application/pdf']], 4],
        ['image-to-pdf', {}, [['images', png, 'image.png', 'image/png']], 1],
        ['edit', { text: 'Subpath test' }, [file], 2],
        ['sign', {}, [file, ['signatureImage', png, 'signature.png', 'image/png']], 2],
        ['watermark', { text: 'CONFIDENTIAL', opacity: '35' }, [file], 2],
        ['watermark', {}, [file, ['watermarkImage', png, 'logo.png', 'image/png']], 2]
    ];
    for (const [tool, fields, files, pages] of cases) {
        const { response, data } = await f.post('/ClickPDF/api/' + tool, fields, files, { Cookie: '' });
        assert.equal(response.status, 200);
        assert.match(response.headers.get('set-cookie'), /Path=\/ClickPDF\//);
        assert.ok(data.downloadUrl.startsWith('/ClickPDF/download/'));
        const result = await fetch(f.url + data.downloadUrl, { headers: { Cookie: f.cookie() } });
        assert.equal(result.status, 200);
        assert.equal((await PDFDocument.load(await result.arrayBuffer())).getPageCount(), pages);
        assert.equal((await fetch(f.url + data.downloadUrl)).status, 404);
        assert.equal((await fetch(f.url + data.downloadUrl, { headers: { Cookie: f.cookie(), Origin: 'https://evil.example' } })).status, 403);
        await f.uploadsEmpty();
    }
    assert.equal((await f.post('/ClickPDF/api/merge', {}, [], { Origin: 'https://evil.example' })).response.status, 403);
    assert.equal((await f.post('/ClickPDF/api/merge', {}, [], { 'Sec-Fetch-Site': 'cross-site' })).response.status, 403);
    assert.equal((await f.post('/ClickPDF/api/watermark')).response.status, 400);
});

test('invalid deployment prefixes fail before creating storage', () => {
    for (const basePath of ['/', '/ClickPDF/', '//example.com', '/a/../b', '/a?b', '/a#b']) {
        assert.throws(() => createApp({ basePath }), /BASE_PATH/);
    }
});

test('all existing workflows generate PDFs; downloads require the creating session', async t => {
    const f = await fixture(t);
    const { png, pdf } = await inputs();
    let firstCookie;
    const images = await Promise.all(['png', 'jpeg', 'gif', 'webp', 'tiff', 'avif'].map(async format => [format, await fs.readFile(path.join(__dirname, `fixtures/sample.${format}`))]));
    for (const fitMode of ['fit', 'fill', 'stretch']) {
        const { response, data } = await f.post('/api/image-to-pdf', { fitMode, margin: '0', pageSize: 'Letter', orientation: 'landscape', outputFilename: 'safe name' }, images.map(([format, bytes]) => ['images', bytes, `sample.${format}`, `image/${format}`]));
        assert.equal(response.status, 200);
        assert.equal(data.pageCount, images.length);
        assert.match(response.headers.get('set-cookie') || f.cookie(), /clickpdf_session=/);
        firstCookie = f.cookie();
        const result = await fetch(f.url + data.downloadUrl, { headers: { Cookie: f.cookie() } });
        assert.equal(result.status, 200);
        assert.match(result.headers.get('content-disposition'), /^attachment/);
        assert.equal(result.headers.get('cache-control'), 'no-store');
        const generated = await PDFDocument.load(await result.arrayBuffer());
        assert.equal(generated.getPageCount(), images.length);
        assert.equal(generated.getPage(0).getWidth(), 792);
        assert.equal((await fetch(f.url + data.downloadUrl)).status, 404);
        assert.equal((await fetch(f.url + data.downloadUrl, { headers: { Cookie: 'clickpdf_session=' + '0'.repeat(64) } })).status, 404);
    }
    const file = ['pdf', pdf, 'sample.pdf', 'application/pdf'];
    const cases = [
        ['/api/edit', { text: 'Reviewed', pageNumber: '2', textX: '0', textY: '0' }, [file, ['overlayImage', png, 'overlay.png', 'image/png']]],
        ['/api/sign', { pageNumber: '2' }, [file, ['signatureImage', png, 'sig.png', 'image/png']]],
        ['/api/sign', { signatureData: 'data:image/png;base64,' + png.toString('base64') }, [file]]
    ];
    for (const [route, fields, files] of cases) {
        const { response, data } = await f.post(route, fields, files);
        assert.equal(response.status, 200);
        const download = await fetch(f.url + data.downloadUrl, { headers: { Cookie: f.cookie() } });
        assert.equal((await PDFDocument.load(await download.arrayBuffer())).getPageCount(), 2);
        await f.uploadsEmpty();
    }
    const other = await f.post('/api/image-to-pdf', {}, [['images', png, 'test.png', 'image/png']], { Cookie: '' });
    const result = await fetch(f.url + other.data.downloadUrl, { headers: { Cookie: firstCookie } });
    assert.equal(result.status, 404);
});

test('malformed documents, fields and signatures are rejected without retained uploads or leaked errors', async t => {
    const f = await fixture(t);
    const { png, pdf } = await inputs();
    const file = ['pdf', pdf, 'sample.pdf', 'application/pdf'];
    const cases = [
        ['/api/edit', {}, [['pdf', Buffer.from('not PDF'), 'private-name.pdf', 'application/pdf']]],
        ['/api/edit', {}, [['pdf', Buffer.from('%PDF-corrupt'), 'private-name.pdf', 'application/pdf']]],
        ['/api/edit', { pageNumber: '99' }, [file, ['overlayImage', png, 'image.png', 'image/png']]],
        ['/api/edit', { textX: 'Infinity' }, [file]],
        ['/api/edit', { textColor: '<script>' }, [file]],
        ['/api/edit', { pageNumber: '0' }, [file]],
        ['/api/sign', {}, [file]],
        ['/api/sign', { signatureData: 'data:image/svg+xml;base64,PHN2Zz4=' }, [file]],
        ['/api/image-to-pdf', {}, [['images', Buffer.from('<svg/>'), 'image.png', 'image/png']]],
        ['/api/image-to-pdf', { margin: '-1' }, [['images', png, 'image.png', 'image/png']]],
        ['/api/image-to-pdf', { outputFilename: 'a'.repeat(101) }, [['images', png, 'image.png', 'image/png']]]
    ];
    for (const [route, fields, files] of cases) {
        const { response, data } = await f.post(route, fields, files);
        assert.equal(response.status, 400);
        assert.doesNotMatch(JSON.stringify(data), /private-name|Error:|node_modules|C:\\/);
        await f.uploadsEmpty();
    }
    assert.deepEqual(await fs.readdir(path.join(f.root, 'output')), []);
});

test('all placeholders return 501 without persisting uploaded documents', async t => {
    const f = await fixture(t);
    const { pdf } = await inputs();
    for (const route of ['pdf-to-word', 'word-to-pdf', 'pdf-to-ppt', 'ppt-to-pdf', 'pdf-to-excel', 'excel-to-pdf', 'pdf-to-image', 'html-to-pdf']) {
        assert.equal((await f.post('/api/' + route, {}, [['pdf', pdf, 'sample.pdf', 'application/pdf']])).response.status, 501);
    }
    await f.uploadsEmpty();
});

test('security and text routes require one PDF and reject invalid passwords before processing', async t => {
    const f = await fixture(t);
    for (const route of ['protect', 'unlock', 'ocr', 'extract-text']) {
        assert.equal((await f.post('/api/' + route, {}, [])).response.status, 400);
    }
    const { pdf } = await inputs();
    const upload = [['pdf', pdf, 'sample.pdf', 'application/pdf']];
    assert.equal((await f.post('/api/protect', { password: 'é'.repeat(64) }, upload)).response.status, 400);
    assert.equal((await f.post('/api/unlock', { password: 'abc\n--decrypt' }, upload)).response.status, 400);
    await f.uploadsEmpty();
});

test('browser PDF processing assets remain under the mount and only WebAssembly workers get the extra CSP permission', async t => {
    const f = await fixture(t, { basePath: '/ClickPDF' });
    const assets = [
        ['', false],
        ['js/security-text.js', false],
        ['js/pdf-password-worker.js', true],
        ['vendor/qpdf/qpdf.wasm', false],
        ['vendor/tesseract/worker.min.js', true],
        ['vendor/tesseract/eng.traineddata.gz', false]
    ];
    for (const [asset, allowsWasm] of assets) {
        const response = await fetch(`${f.url}/ClickPDF/${asset}`, { method: 'HEAD' });
        assert.equal(response.status, 200, asset);
        const policy = response.headers.get('content-security-policy');
        assert.equal(policy.includes("'wasm-unsafe-eval'"), allowsWasm, asset);
        assert.ok(!policy.includes("'unsafe-eval'"), asset);
        if (asset.endsWith('.wasm')) assert.equal(response.headers.get('content-type'), 'application/wasm');
    }
});

test('host, origin, fetch metadata and security headers protect local browser access', async t => {
    const f = await fixture(t);
    const { png } = await inputs();
    const home = await fetch(f.url);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-security-policy'), /script-src-attr 'none'/);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    assert.equal(home.headers.get('access-control-allow-origin'), null);
    assert.equal((await f.post('/api/image-to-pdf', {}, [], { Origin: 'https://attacker.example' })).response.status, 403);
    assert.equal((await f.post('/api/image-to-pdf', {}, [], { 'Sec-Fetch-Site': 'cross-site' })).response.status, 403);
    const hostStatus = await new Promise((resolve, reject) => {
        const request = http.get(f.url, { headers: { Host: 'attacker.example' } }, response => {
            response.resume();
            resolve(response.statusCode);
        });
        request.on('error', reject);
    });
    assert.equal(hostStatus, 403);
    const accepted = await f.post('/api/image-to-pdf', {}, [['images', png, 'sample.png', 'image/png']], { Origin: f.url });
    assert.equal(accepted.response.status, 200);
    assert.match(accepted.response.headers.get('set-cookie'), /HttpOnly/);
    assert.match(accepted.response.headers.get('set-cookie'), /SameSite=Strict/i);
    await f.uploadsEmpty();
});

test('file, aggregate, field and request-rate limits reject abusive requests and clean partial writes', async t => {
    const { png } = await inputs();
    const f = await fixture(t, { maxFileSize: 512, maxTotalSize: png.length + 1 });
    assert.equal((await f.post('/api/image-to-pdf', {}, [['images', Buffer.alloc(513), 'oversize.png', 'image/png']])).response.status, 413);
    await f.uploadsEmpty();
    assert.equal((await f.post('/api/image-to-pdf', {}, [['images', png, 'one.png', 'image/png'], ['images', png, 'two.png', 'image/png']])).response.status, 413);
    await f.uploadsEmpty();
    assert.equal((await f.post('/api/sign', { signatureData: 'x'.repeat(1024 * 1024 + 1) }, [])).response.status, 413);
    await f.uploadsEmpty();
    const limited = await fixture(t, { rateLimit: 1 });
    assert.equal((await limited.post('/api/watermark')).response.status, 400);
    const rejected = await limited.post('/api/watermark');
    assert.equal(rejected.response.status, 429);
    assert.ok(Number(rejected.response.headers.get('retry-after')) > 0);
});

test('expired output cannot be downloaded and stale files are removed', async t => {
    const f = await fixture(t, { ttl: 2000 });
    const { png } = await inputs();
    const { data, response } = await f.post('/api/image-to-pdf', {}, [['images', png, 'sample.png', 'image/png']]);
    assert.equal(response.status, 200);
    await f.uploadsEmpty();
    await new Promise(resolve => setTimeout(resolve, 2100));
    assert.equal((await fetch(f.url + data.downloadUrl, { headers: { Cookie: f.cookie() } })).status, 404);
    // Exercise the same cleanup implementation used by the startup/periodic timer.
    await f.app.get('cleanupFiles')();
    assert.deepEqual(await fs.readdir(path.join(f.root, 'output')), []);
});

test('aborted multipart upload releases concurrency slot and removes partial file', async t => {
    const f = await fixture(t, { maxConcurrent: 1 });
    const socket = net.connect(f.server.address().port, '127.0.0.1');
    await once(socket, 'connect');
    socket.write('POST /api/image-to-pdf HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: multipart/form-data; boundary=test\r\nContent-Length: 100000\r\n\r\n--test\r\nContent-Disposition: form-data; name="images"; filename="sample.png"\r\nContent-Type: image/png\r\n\r\npartial');
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal((await f.post('/api/image-to-pdf')).response.status, 503);
    socket.destroy();
    await new Promise(resolve => setTimeout(resolve, 50));
    await f.uploadsEmpty();
    const { png } = await inputs();
    const result = await f.post('/api/image-to-pdf', {}, [['images', png, 'sample.png', 'image/png']]);
    assert.equal(result.response.status, 200);
});

test('HTTPS reverse-proxy origin uses secure session cookies without trusting forwarded headers', async t => {
    const f = await fixture(t, { publicOrigin: 'https://pdf.example.test' });
    const { png } = await inputs();
    const result = await f.post('/api/image-to-pdf', {}, [['images', png, 'sample.png', 'image/png']], { Origin: 'https://pdf.example.test' });
    assert.equal(result.response.status, 200);
    assert.match(result.response.headers.get('set-cookie'), /; Secure/);
    assert.equal((await f.post('/api/image-to-pdf', {}, [], { Origin: f.url, 'X-Forwarded-Proto': 'https' })).response.status, 403);
    await f.uploadsEmpty();
});

test('preview renders malicious filenames as text and retains the remove control', async () => {
    class Element {
        constructor(tag) { this.tag = tag; this.children = []; this.events = {}; }
        set innerHTML(value) {
            assert.equal(value, '', 'Preview must not interpolate HTML');
            this.children = [];
        }
        append(...items) { this.children.push(...items); }
        appendChild(item) { this.children.push(item); }
        addEventListener(type, callback) { this.events[type] = callback; }
    }
    const preview = new Element('div');
    const button = new Element('button');
    const document = {
        addEventListener() {},
        createElement: tag => new Element(tag),
        getElementById: id => id === 'image-preview' ? preview : button
    };
    const context = vm.createContext({ document, window: {}, FileReader: class {
        readAsDataURL() { this.onload({ target: { result: 'data:image/png;base64,AAAA' } }); }
    } });
    vm.runInContext(await fs.readFile(path.join(__dirname, '../public/js/app.js'), 'utf8'), context);
    const malicious = '\"><img src=x onerror=alert(1)>.png';
    context.testFilename = malicious;
    vm.runInContext('selectedFiles = [{name: testFilename}]; updatePreview();', context);
    const item = preview.children[0];
    assert.deepEqual(item.children.map(child => child.tag), ['span', 'img', 'button', 'span']);
    assert.equal(item.children[1].alt, malicious);
    assert.equal(item.children[3].textContent, malicious);
    item.children[2].events.click();
    assert.equal(preview.children.length, 0);
    assert.equal(button.disabled, true);
    assert.doesNotMatch(await fs.readFile(path.join(__dirname, '../public/index.html'), 'utf8'), /\son(?:click|change|input)=/);
});

test('merge preserves requested page order, dimensions, rotations and document content', async t => {
    const { degrees, PDFName } = require('pdf-lib');
    const f = await fixture(t);
    const a = await PDFDocument.create();
    a.addPage([300, 400]).drawText('Document A page 1');
    a.addPage([500, 600]).drawText('Document A page 2');
    const b = await PDFDocument.create();
    const page = b.addPage([700, 800]);
    page.setRotation(degrees(90));
    const { png } = await inputs();
    page.drawImage(await b.embedPng(png), { x: 20, y: 20, width: 120, height: 80 });
    const files = [['pdfs', await b.save(), 'second.pdf', 'application/pdf'], ['pdfs', await a.save(), 'first.pdf', 'application/pdf']];
    const { response, data } = await f.post('/api/merge', { outputFilename: 'Combined pack' }, files);
    assert.equal(response.status, 200);
    assert.equal(data.pageCount, 3);
    assert.equal(data.fileCount, 2);
    assert.equal(data.flattenedFormCount, 0);
    assert.match(data.filename, /^Combined pack-[a-f0-9-]+\.pdf$/);
    const result = await fetch(f.url + data.downloadUrl, { headers: { Cookie: f.cookie() } });
    const merged = await PDFDocument.load(await result.arrayBuffer());
    assert.deepEqual(merged.getPages().map(p => [p.getWidth(), p.getHeight(), p.getRotation().angle]), [[700, 800, 90], [300, 400, 0], [500, 600, 0]]);
    assert.ok(merged.getPage(0).node.Resources().lookup(PDFName.of('XObject')).keys().length);
    assert.ok(merged.getPage(1).node.Resources().lookup(PDFName.of('Font')).keys().length);
    assert.equal((await fetch(f.url + data.downloadUrl)).status, 404);
    await f.uploadsEmpty();
});

test('merge flattens form values and does not collide same-name fields', async t => {
    const f = await fixture(t);
    const files = [];
    for (const value of ['Alpha', 'Beta']) {
        const doc = await PDFDocument.create();
        const page = doc.addPage([300, 400]);
        const field = doc.getForm().createTextField('shared-name');
        field.setText(value);
        field.addToPage(page, { x: 30, y: 30, width: 150, height: 30 });
        files.push(['pdfs', await doc.save(), `${value}.pdf`, 'application/pdf']);
    }
    const { response, data } = await f.post('/api/merge', {}, files);
    assert.equal(response.status, 200);
    assert.equal(data.flattenedFormCount, 2);
    const result = await fetch(f.url + data.downloadUrl, { headers: { Cookie: f.cookie() } });
    const merged = await PDFDocument.load(await result.arrayBuffer());
    assert.equal(merged.getPageCount(), 2);
    assert.equal(merged.getForm().getFields().length, 0);
    for (const page of merged.getPages()) assert.ok(page.node.Contents());
    await f.uploadsEmpty();
});

test('merge rejects incomplete, corrupt, encrypted and excessive inputs without partial output', async t => {
    const { PDFName } = require('pdf-lib');
    const f = await fixture(t);
    const { pdf } = await inputs();
    const good = ['pdfs', pdf, 'valid.pdf', 'application/pdf'];
    const encrypted = await PDFDocument.create();
    encrypted.addPage();
    // A marked-encrypted fixture tests rejection, not password decryption support.
    encrypted.context.trailerInfo.Encrypt = encrypted.context.register(encrypted.context.obj({ Filter: PDFName.of('Standard') }));
    const oversized = await PDFDocument.create();
    for (let i = 0; i < 1000; i++) oversized.addPage([10, 10]);
    const empty = await PDFDocument.create();
    const cases = [[], [good], [good, ['pdfs', Buffer.from('not PDF'), 'bad.pdf', 'application/pdf']], [good, ['pdfs', Buffer.from('%PDF-corrupt'), 'bad.pdf', 'application/pdf']], [good, ['pdfs', await encrypted.save(), 'encrypted.pdf', 'application/pdf']], [good, ['pdfs', await oversized.save(), 'large.pdf', 'application/pdf']], [good, ['pdfs', await empty.save({ addDefaultPage: false }), 'empty.pdf', 'application/pdf']]];
    for (const files of cases) {
        assert.equal((await f.post('/api/merge', {}, files)).response.status, 400);
        await f.uploadsEmpty();
        assert.deepEqual(await fs.readdir(path.join(f.root, 'output')), []);
    }
    assert.equal((await f.post('/api/merge', {}, Array.from({ length: 51 }, () => good))).response.status, 413);
    await f.uploadsEmpty();
});

test('merge interface orders files, removes entries, handles limits and submits the visible order', async () => {
    class Element {
        constructor(tag = 'div') { this.tag = tag; this.children = []; this.events = {}; this.attributes = {}; this.value = ''; this.disabled = false; this.classList = { add() {}, remove() {}, toggle() {} }; }
        replaceChildren(...items) { this.children = items; }
        appendChild(item) { this.children.push(item); }
        addEventListener(type, callback) { this.events[type] = callback; }
        setAttribute(key, value) { this.attributes[key] = value; }
        removeAttribute(key) { delete this.attributes[key]; }
        focus() {}
        querySelector() { return this.children.find(child => child.tag === 'button' && !child.disabled); }
    }
    const elements = new Map();
    const document = { getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); }, createElement: tag => new Element(tag), querySelector: () => new Element() };
    let submitted;
    const context = vm.createContext({ document, AbortController, queueMicrotask, showTool() {}, FormData: class { constructor() { this.entries = []; } append(...entry) { this.entries.push(entry); } }, fetch: async (url, options) => { submitted = options.body.entries; return { ok: true, json: async () => ({ success: true, message: 'Merged 2 PDFs into 2 pages.', downloadUrl: '/download/result.pdf', flattenedFormCount: 0 }) }; } });
    vm.runInContext(await fs.readFile(path.join(__dirname, '../public/js/merge.js'), 'utf8'), context);
    const evilName = '<img onerror=alert(1)>.pdf';
    context.files = [{ name: evilName, size: 100, type: 'application/pdf' }, { name: 'second.pdf', size: 200, type: 'application/pdf' }];
    vm.runInContext('initMergePdf(); addMergeFiles(files);', context);
    const list = document.getElementById('merge-file-list');
    assert.match(list.children[0].children[0].textContent, /<img onerror=alert\(1\)>/);
    assert.equal(document.getElementById('merge-btn').disabled, false);
    list.children[1].children[1].events.click();
    assert.match(list.children[0].children[0].textContent, /second.pdf/);
    document.getElementById('merge-output-filename').value = 'Ordered result';
    await vm.runInContext('submitMergePdf({preventDefault(){}})', context);
    assert.deepEqual(submitted.filter(([key]) => key === 'pdfs').map(([, file]) => file.name), ['second.pdf', evilName]);
    assert.equal(document.getElementById('merge-download-link').href, '/download/result.pdf');
    list.children[0].children[3].events.click();
    assert.equal(list.children.length, 1);
    assert.equal(document.getElementById('merge-btn').disabled, true);
    vm.runInContext('addMergeFiles([{name:"too-big.pdf",size:60*1024*1024,type:"application/pdf"}]);', context);
    assert.match(document.getElementById('merge-error').textContent, /50 MiB/);
    assert.equal(list.children.length, 1);
    vm.runInContext('resetMergePdfForm();', context);
    assert.equal(list.children.length, 0);
});

test('reorder preserves all pages, dimensions, rotation, form appearances and session ownership under a base path', async t => {
    const f = await fixture(t, { basePath: '/clickpdf' });
    const source = await PDFDocument.create();
    source.addPage([300, 400]); source.addPage([500, 600]);
    source.addPage([700, 800]).setRotation(require('pdf-lib').degrees(90));
    const field = source.getForm().createTextField('name'); field.setText('Reorder test'); field.addToPage(source.getPage(0));
    const file = ['pdf', await source.save(), 'pages.pdf', 'application/pdf'];
    const { response, data } = await f.post('/clickpdf/api/reorder', { order: '[3,1,2]', outputFilename: 'Ordered' }, [file]);
    assert.equal(response.status, 200); assert.equal(data.pageCount, 3); assert.equal(data.flattenedForms, true);
    assert.match(data.downloadUrl, /^\/clickpdf\/download\//);
    assert.equal((await fetch(f.url + data.downloadUrl)).status, 404);
    const download = await fetch(f.url + data.downloadUrl, { headers: { Cookie: f.cookie() } });
    assert.equal(download.status, 200);
    const result = await PDFDocument.load(await download.arrayBuffer());
    assert.deepEqual(result.getPages().map(p => [p.getWidth(), p.getHeight(), p.getRotation().angle]), [[700,800,90], [300,400,0], [500,600,0]]);
    assert.equal(result.getForm().getFields().length, 0);
    assert.ok(result.getPage(1).node.Contents());
    await f.uploadsEmpty();
});

test('reorder rejects missing, duplicate, out-of-range, malformed and unreadable input and cleans uploads', async t => {
    const f = await fixture(t);
    const { pdf } = await inputs();
    const file = ['pdf', pdf, 'pages.pdf', 'application/pdf'];
    for (const order of ['[1]', '[1,1]', '[0,2]', '[1,3]', '[1,2,3]', '[1,"2"]', 'null', '{}', 'broken', '[1,1.5]']) {
        assert.equal((await f.post('/api/reorder', { order }, [file])).response.status, 400, order);
    }
    assert.equal((await f.post('/api/reorder', {}, [file])).response.status, 400);
    assert.equal((await f.post('/api/reorder', { order: '[1,2]' })).response.status, 400);
    assert.equal((await f.post('/api/reorder', { order: '[1,2]' }, [file, file])).response.status, 413);
    assert.equal((await f.post('/api/reorder', { order: '[1]' }, [['pdf', Buffer.from('%PDF-broken'), 'bad.pdf', 'application/pdf']])).response.status, 400);
    // Plain object PDFs make the encryption marker explicit for the loader.
    const doc = await PDFDocument.create(); doc.addPage();
    const locked = Buffer.from(Buffer.from(await doc.save({ useObjectStreams: false })).toString('latin1').replace('trailer\n<<', 'trailer\n<< /Encrypt 1 0 R'), 'latin1');
    assert.equal((await f.post('/api/reorder', { order: '[1]' }, [['pdf', locked, 'locked.pdf', 'application/pdf']])).response.status, 400);
    await f.uploadsEmpty();
    assert.deepEqual(await fs.readdir(path.join(f.root, 'output')), []);
});

test('rotate adds to existing rotations, keeps page order and content, flattens forms and protects downloads', async t => {
    const f = await fixture(t, { basePath: '/clickpdf' });
    const source = await PDFDocument.create();
    for (const [width, angle] of [[300,0], [400,90], [500,180], [600,270]]) {
        const page = source.addPage([width,700]); page.setRotation(require('pdf-lib').degrees(angle));
        page.drawText(`Page ${width}`, { x: 20, y: 100 });
    }
    const field = source.getForm().createTextField('test'); field.setText('Visible form'); field.addToPage(source.getPage(1));
    const file = ['pdf', await source.save(), 'pages.pdf', 'application/pdf'];
    const { response, data } = await f.post('/clickpdf/api/rotate', { rotations: '[90,270,180,0]', outputFilename: 'Turned' }, [file]);
    assert.equal(response.status,200); assert.equal(data.pageCount,4); assert.equal(data.flattenedForms,true);
    assert.equal(data.message,'Rotated 3 pages.');
    assert.match(data.downloadUrl,/^\/clickpdf\/download\/Turned-/);
    assert.equal((await fetch(f.url+data.downloadUrl)).status,404);
    const download=await fetch(f.url+data.downloadUrl,{headers:{Cookie:f.cookie()}});
    assert.equal(download.status,200);
    const output=await PDFDocument.load(await download.arrayBuffer());
    assert.deepEqual(output.getPages().map(p=>[p.getWidth(),p.getHeight(),p.getRotation().angle]),[[300,700,90],[400,700,0],[500,700,0],[600,700,270]]);
    assert.equal(output.getForm().getFields().length,0);
    output.getPages().forEach(p=>assert.ok(p.node.Contents()));
    await f.uploadsEmpty();
});

test('rotate rejects invalid angles, page counts, corrupt and encrypted input without retained files', async t => {
    const f=await fixture(t); const {pdf}=await inputs(); const file=['pdf',pdf,'pages.pdf','application/pdf'];
    for (const rotations of ['[90]','[0,90,180]','[-90,0]','[45,0]','[360,0]','["90",0]','[null,0]','{}','null','broken']) {
        assert.equal((await f.post('/api/rotate',{rotations},[file])).response.status,400,rotations);
    }
    assert.equal((await f.post('/api/rotate',{},[file])).response.status,400);
    assert.equal((await f.post('/api/rotate',{rotations:'[0,90]'})).response.status,400);
    assert.equal((await f.post('/api/rotate',{rotations:'[0,90]'},[file,file])).response.status,413);
    assert.equal((await f.post('/api/rotate',{rotations:'[90]'},[['pdf',Buffer.from('%PDF-broken'),'bad.pdf','application/pdf']])).response.status,400);
    const doc=await PDFDocument.create();doc.addPage();
    const locked=Buffer.from(Buffer.from(await doc.save({useObjectStreams:false})).toString('latin1').replace('trailer\n<<','trailer\n<< /Encrypt 1 0 R'),'latin1');
    assert.equal((await f.post('/api/rotate',{rotations:'[90]'},[['pdf',locked,'locked.pdf','application/pdf']])).response.status,400);
    for(let i=1;i<1001;i++)doc.addPage();
    assert.equal((await f.post('/api/rotate',{rotations:JSON.stringify(Array(1001).fill(90))},[['pdf',await doc.save(),'many.pdf','application/pdf']])).response.status,400);
    await f.uploadsEmpty();assert.deepEqual(await fs.readdir(path.join(f.root,'output')),[]);
});
