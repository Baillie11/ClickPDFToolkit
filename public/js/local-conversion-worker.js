function workbookContent(workbook, landscape) {
    const content = [];
    const columnsPerPage = landscape ? 8 : 5;
    let totalCells = 0;
    for (const [index, name] of workbook.SheetNames.entries()) {
        if (workbook.Workbook?.Sheets?.[index]?.Hidden) continue;
        const sheet = workbook.Sheets[name];
        if (!sheet['!ref']) continue;
        const { s: start, e: end } = XLSX.utils.decode_range(sheet['!ref']);
        const rows = end.r - start.r + 1;
        const columns = end.c - start.c + 1;
        totalCells += rows * columns;
        if (rows > 2000 || columns > 80 || totalCells > 30000) {
            throw new Error('The workbook exceeds the conversion limit of 2,000 rows or 80 columns per sheet, or 30,000 cells overall.');
        }
        const values = XLSX.utils.sheet_to_json(sheet, {
            header: 1, raw: false, defval: '', blankrows: true
        });
        for (let column = 0; column < columns; column += columnsPerPage) {
            const length = Math.min(columnsPerPage, columns - column);
            const body = values.map(row => row.slice(column, column + length)
                .map(value => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')));
            if (!body.some(row => row.some(Boolean))) continue;
            const range = columns > columnsPerPage
                ? ' · Columns ' + XLSX.utils.encode_col(start.c + column) + '–' + XLSX.utils.encode_col(start.c + column + length - 1)
                : '';
            content.push({
                text: name + range, bold: true, fontSize: 14, margin: [0, 0, 0, 10],
                ...(content.length ? { pageBreak: 'before' } : {})
            }, {
                layout: 'lightHorizontalLines',
                fontSize: 9,
                table: { widths: Array(length).fill('*'), body }
            });
        }
    }
    if (!content.length) throw new Error('The workbook has no printable values on visible worksheets.');
    return content;
}

function conversionError(error) {
    self.postMessage({ error });
}

self.addEventListener('unhandledrejection', event => {
    event.preventDefault();
    conversionError('Could not generate the PDF. Try simpler formatting or check any embedded images.');
});

self.onmessage = ({ data: { definition, buffer } }) => {
    try {
        if (buffer) {
            importScripts('../vendor/excel/xlsx.full.min.js');
            let workbook;
            try {
                workbook = XLSX.read(buffer, { cellHTML: false, cellFormula: false });
            } catch {
                throw new Error('Could not read this workbook. Use a valid, unencrypted XLS or XLSX file.');
            }
            definition.content = workbookContent(workbook, definition.pageOrientation === 'landscape');
        }
        importScripts('../vendor/word/pdfmake.min.js', '../vendor/word/vfs_fonts.js');
        pdfMake.createPdf(definition).getBlob(blob => self.postMessage({ blob }));
    } catch (error) {
        conversionError(error.message || 'Could not generate the PDF.');
    }
};
