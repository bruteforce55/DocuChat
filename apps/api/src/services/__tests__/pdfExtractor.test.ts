import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PdfJsExtractor } from '../pdfExtractor.js';

const tempFiles: string[] = [];

/**
 * Builds a minimal valid single-page PDF 1.4 buffer containing literal text.
 */
function buildMinimalPdfBuffer(textLine: string): Buffer {
  const escaped = textLine.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const streamContent = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET`;

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'ascii')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]!).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'ascii');
}

afterEach(async () => {
  await Promise.all(tempFiles.splice(0).map((f) => fs.promises.unlink(f).catch(() => undefined)));
});

describe('PdfJsExtractor', () => {
  it('extracts text and preserves page numbers from a real PDF', async () => {
    const filePath = path.join(os.tmpdir(), `docuchat-real-${Date.now()}.pdf`);
    tempFiles.push(filePath);
    await fs.promises.writeFile(
      filePath,
      buildMinimalPdfBuffer('DocuChat termination notice is 30 days.'),
    );

    const extractor = new PdfJsExtractor();
    const pages = await extractor.extractPages(filePath);

    expect(pages).toHaveLength(1);
    expect(pages[0]?.pageNumber).toBe(1);
    expect(pages[0]?.text).toContain('DocuChat termination notice is 30 days.');
  });

  it('rejects a PDF with no extractable text (e.g. scanned/empty PDF)', async () => {
    const filePath = path.join(os.tmpdir(), `docuchat-empty-${Date.now()}.pdf`);
    tempFiles.push(filePath);
    await fs.promises.writeFile(filePath, buildMinimalPdfBuffer('   '));

    const extractor = new PdfJsExtractor();
    await expect(extractor.extractPages(filePath)).rejects.toThrow(
      /No extractable text found in PDF/,
    );
  });
});
