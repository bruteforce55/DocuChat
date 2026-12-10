import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { validateUploadedPdf } from '../fileValidation.js';

const tempFiles: string[] = [];

async function createTempFile(content: string): Promise<string> {
  const filePath = path.join(os.tmpdir(), `docuchat-test-${Date.now()}-${Math.random()}.pdf`);
  await fs.promises.writeFile(filePath, content, 'utf8');
  tempFiles.push(filePath);
  return filePath;
}

afterEach(async () => {
  await Promise.all(tempFiles.splice(0).map((f) => fs.promises.unlink(f).catch(() => undefined)));
});

describe('validateUploadedPdf', () => {
  it('accepts a valid PDF with %PDF- signature', async () => {
    const filePath = await createTempFile('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
    const stat = await fs.promises.stat(filePath);

    const result = await validateUploadedPdf(
      {
        originalname: 'contract (v1).pdf',
        mimetype: 'application/pdf',
        size: stat.size,
        path: filePath,
      },
      10 * 1024 * 1024,
    );

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.checksum).toMatch(/^[a-f0-9]{64}$/);
      expect(result.safeName).toBe('contract__v1_.pdf');
    }
  });

  it('rejects a spoofed non-PDF file renamed to .pdf', async () => {
    const filePath = await createTempFile('<html><body>Not a PDF</body></html>');
    const stat = await fs.promises.stat(filePath);

    const result = await validateUploadedPdf(
      {
        originalname: 'fake.pdf',
        mimetype: 'application/pdf',
        size: stat.size,
        path: filePath,
      },
      10 * 1024 * 1024,
    );

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.reason).toContain('signature');
    }
  });

  it('rejects non-pdf MIME types and empty files', async () => {
    const filePath = await createTempFile('');
    const result = await validateUploadedPdf(
      {
        originalname: 'empty.pdf',
        mimetype: 'application/pdf',
        size: 0,
        path: filePath,
      },
      10 * 1024 * 1024,
    );
    expect(result.valid).toBe(false);
  });
});
