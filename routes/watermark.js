const router = require('express').Router();
const fs = require('node:fs/promises');
const { PDFDocument, StandardFonts, degrees, rgb } = require('pdf-lib');
const { number } = require('../lib/security');
const images = require('../lib/images');

router.post('/', (req, res) => {
    req.app.get('upload').fields([
        { name: 'pdf', maxCount: 1 },
        { name: 'watermarkImage', maxCount: 1 }
    ])(req, res, async () => {
        const pdf = req.files?.pdf?.[0];
        const imageFile = req.files?.watermarkImage?.[0];
        const text = req.body?.text?.trim() || '';
        if (!pdf) return res.status(400).json({ error: 'Choose a PDF to watermark.' });
        if (Boolean(text) === Boolean(imageFile)) {
            return res.status(400).json({ error: 'Provide either watermark text or one watermark image.' });
        }
        if (text.length > 100 || /[\x00-\x1f\x7f-\x9f]/.test(text)) {
            return res.status(400).json({ error: 'Enter a single line of text up to 100 characters.' });
        }
        const opacity = number(req.body, 'opacity', 30, 5, 100, true) / 100;
        let doc;
        try {
            doc = await PDFDocument.load(await fs.readFile(pdf.path), { updateMetadata: false });
        } catch {
            return res.status(400).json({ error: 'Use a valid, unencrypted PDF.' });
        }
        const pages = doc.getPages();
        if (!pages.length || pages.length > 1000) {
            return res.status(400).json({ error: 'Use a PDF with 1 to 1,000 pages.' });
        }

        let filename;
        try {
            if (imageFile) {
                const image = await doc.embedPng(await images.toPng(await fs.readFile(imageFile.path)));
                for (const page of pages) {
                    const box = page.getCropBox();
                    const angle = page.getRotation().angle;
                    const radians = angle * Math.PI / 180;
                    const sideways = angle % 180 !== 0;
                    const { width, height } = image.scaleToFit(
                        (sideways ? box.height : box.width) * 0.55,
                        (sideways ? box.width : box.height) * 0.55
                    );
                    page.drawImage(image, {
                        x: box.x + (box.width - width * Math.cos(radians) + height * Math.sin(radians)) / 2,
                        y: box.y + (box.height - width * Math.sin(radians) - height * Math.cos(radians)) / 2,
                        width, height, opacity, rotate: degrees(angle)
                    });
                }
            } else {
                const font = await doc.embedFont(StandardFonts.HelveticaBold);
                let textWidth;
                try {
                    textWidth = font.widthOfTextAtSize(text, 1);
                } catch {
                    return res.status(400).json({ error: 'Some characters are unsupported. Use Latin text or upload an image of your watermark.' });
                }
                const textHeight = font.heightAtSize(1);
                const baselineOffset = font.heightAtSize(1, { descender: false }) - textHeight;
                const diagonal = Math.SQRT1_2;
                for (const page of pages) {
                    const box = page.getCropBox();
                    const size = Math.min(96, Math.min(box.width, box.height) * 0.8 / ((textWidth + textHeight) * diagonal));
                    const offsetX = textWidth * size / 2;
                    const offsetY = (textHeight / 2 + baselineOffset) * size;
                    const pageAngle = page.getRotation().angle;
                    const radians = (45 + pageAngle) * Math.PI / 180;
                    page.drawText(text, {
                        x: box.x + box.width / 2 - offsetX * Math.cos(radians) + offsetY * Math.sin(radians),
                        y: box.y + box.height / 2 - offsetX * Math.sin(radians) - offsetY * Math.cos(radians),
                        size, font, opacity, rotate: degrees(45 + pageAngle), color: rgb(0.25, 0.25, 0.25)
                    });
                }
            }
            const bytes = await doc.save({ updateFieldAppearances: false });
            if (bytes.length > 100 * 1024 * 1024) {
                return res.status(413).json({ error: 'The watermarked PDF exceeds 100 MiB.' });
            }
            if (req.aborted || res.destroyed) return;
            filename = await req.app.get('saveOutput')(req, bytes, req.body.outputFilename, 'watermarked-document');
            if (req.aborted || res.destroyed) {
                await req.app.get('discardOutput')(req, filename);
                return;
            }
            res.json({
                success: true,
                pageCount: pages.length,
                filename,
                downloadUrl: `${req.app.get('basePath')}/download/${encodeURIComponent(filename)}`
            });
        } catch (error) {
            if (filename) await req.app.get('discardOutput')(req, filename);
            if (!res.destroyed) res.status(error.status || 400).json({ error: error.status ? error.message : 'Could not apply the watermark. Check the PDF and watermark image.' });
        }
    });
});

module.exports = router;
