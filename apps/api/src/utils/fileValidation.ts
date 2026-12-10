import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PDF_MAGIC_BYTES = Buffer.from('%PDF-', 'ascii');

export function sanitizeFilename(originalName: string): string {
  const baseName = path.basename(originalName).replace(/[^a-zA-Z0-9._-]/g, '_');
  return baseName.length > 0 ? baseName.slice(0, 180) : 'document.pdf';
}

export async function verifyPdfMagicBytes(filePath: string): Promise<boolean> {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(PDF_MAGIC_BYTES.length);
    const { bytesRead } = await handle.read(buffer, 0, PDF_MAGIC_BYTES.length, 0);
    if (bytesRead < PDF_MAGIC_BYTES.length) {
      return false;
    }
    return buffer.equals(PDF_MAGIC_BYTES);
  } finally {
    await handle.close();
  }
}

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export async function validateUploadedPdf(file: {
  originalname: string;
  mimetype: string;
  size: number;
  path: string;
}, maxSizeBytes: number): Promise<{ valid: true; checksum: string; safeName: string } | { valid: false; reason: string }> {
  const ext = path.extname(file.originalname).toLowerCase();
  if (ext !== '.pdf') {
    return { valid: false, reason: 'Only .pdf files are supported.' };
  }

  if (file.mimetype !== 'application/pdf' && file.mimetype !== 'application/x-pdf') {
    return { valid: false, reason: 'Invalid MIME type. Expected application/pdf.' };
  }

  if (file.size <= 0) {
    return { valid: false, reason: 'Uploaded PDF file is empty.' };
  }

  if (file.size > maxSizeBytes) {
    return { valid: false, reason: 'File exceeds the maximum allowed size.' };
  }

  const hasPdfSignature = await verifyPdfMagicBytes(file.path);
  if (!hasPdfSignature) {
    return { valid: false, reason: 'File signature does not match a valid PDF document.' };
  }

  const checksum = await computeFileSha256(file.path);
  return {
    valid: true,
    checksum,
    safeName: sanitizeFilename(file.originalname),
  };
}
