import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export interface PdfExtractor {
  extractPages(filePath: string): Promise<ExtractedPage[]>;
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
}

/**
 * Reconstructs reading order and preserves table row alignment by grouping
 * text items by vertical baseline (y) and ordering left-to-right (x).
 */
function reconstructPageLines(items: PositionedTextItem[]): string {
  if (items.length === 0) return '';

  // Sort top-to-bottom (higher y first in PDF coordinate space), then left-to-right
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > 3) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  const lines: PositionedTextItem[][] = [];
  for (const item of sorted) {
    const lastLine = lines[lines.length - 1];
    if (!lastLine || Math.abs(lastLine[0]!.y - item.y) > 3) {
      lines.push([item]);
    } else {
      lastLine.push(item);
    }
  }

  const renderedLines: string[] = [];
  let prevY: number | null = null;

  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    const currentY = line[0]!.y;

    // Insert a blank line on larger vertical gaps to preserve paragraph boundaries
    if (prevY !== null && prevY - currentY > 18) {
      renderedLines.push('');
    }
    prevY = currentY;

    let lineText = '';
    let prevEndX: number | null = null;
    for (const part of line) {
      const trimmed = part.str;
      if (!trimmed) continue;

      if (prevEndX !== null) {
        const gap = part.x - prevEndX;
        // Large horizontal gap suggests tabular columns
        if (gap > 24) {
          lineText += ' | ';
        } else if (gap > 2 && !lineText.endsWith(' ') && !trimmed.startsWith(' ')) {
          lineText += ' ';
        }
      }
      lineText += trimmed;
      prevEndX = part.x + part.width;
    }

    const cleaned = lineText.trim();
    if (cleaned.length > 0) {
      renderedLines.push(cleaned);
    }
  }

  return renderedLines.join('\n').trim();
}

async function loadPdfJs() {
  if (process.env.VITEST) {
    return import('pdfjs-dist/legacy/build/pdf.mjs');
  }
  // Resolve worker statically so serverless bundlers (Vercel nft) include pdf.worker.mjs
  const workerPath = require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const dynamicImport = new Function(
    'specifier',
    'return import(specifier)',
  ) as (specifier: string) => Promise<Record<string, unknown>>;

  const [pdfjs, worker] = await Promise.all([
    dynamicImport('pdfjs-dist/legacy/build/pdf.mjs'),
    dynamicImport(pathToFileURL(workerPath).href),
  ]);

  (globalThis as Record<string, unknown>).pdfjsWorker = worker;
  return pdfjs as unknown as typeof import('pdfjs-dist/legacy/build/pdf.mjs');
}

export class PdfJsExtractor implements PdfExtractor {
  async extractPages(filePath: string): Promise<ExtractedPage[]> {
    const { getDocument } = await loadPdfJs();
    const fileBuffer = await fs.promises.readFile(filePath);
    const data = new Uint8Array(fileBuffer);

    const loadingTask = getDocument({
      data,
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0,
    });

    const pdf = await loadingTask.promise;
    try {
      const pages: ExtractedPage[] = [];
      let totalChars = 0;

      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const textContent = await page.getTextContent();

        const positionedItems: PositionedTextItem[] = [];
        for (const item of textContent.items) {
          if ('str' in item && typeof item.str === 'string' && item.str.trim().length > 0) {
            const transform = item.transform as number[];
            positionedItems.push({
              str: item.str,
              x: transform[4] ?? 0,
              y: transform[5] ?? 0,
              width: item.width ?? 0,
            });
          }
        }

        const text = reconstructPageLines(positionedItems);
        totalChars += text.length;
        pages.push({ pageNumber, text });
      }

      if (totalChars === 0) {
        throw new Error(
          'No extractable text found in PDF. Scanned or image-only PDFs require OCR, which is not yet supported.',
        );
      }

      return pages;
    } finally {
      await pdf.destroy();
    }
  }
}
