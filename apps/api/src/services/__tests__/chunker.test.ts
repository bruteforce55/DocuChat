import { describe, expect, it } from 'vitest';
import { chunkExtractedPages, estimateTokens } from '../chunker.js';

describe('chunkExtractedPages', () => {
  it('preserves page numbers and skips empty pages', () => {
    const chunks = chunkExtractedPages(
      [
        { pageNumber: 1, text: '1. Introduction\nThis is page one content.' },
        { pageNumber: 2, text: '   ' },
        { pageNumber: 3, text: 'This is page three content.' },
      ],
      { targetTokens: 800, overlapTokens: 120 },
    );

    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.pageNumber).toBe(1);
    expect(chunks[0]?.metadata.sectionHeading).toBe('1. Introduction');
    expect(chunks[1]?.pageNumber).toBe(3);
    expect(chunks[0]?.chunkIndex).toBe(0);
    expect(chunks[1]?.chunkIndex).toBe(1);
  });

  it('creates overlapping chunks when a page exceeds targetTokens', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `Sentence number ${i + 1} with enough words to fill tokens.`);
    const chunks = chunkExtractedPages(
      [{ pageNumber: 4, text: lines.join('\n') }],
      { targetTokens: 120, overlapTokens: 30 },
    );

    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.pageNumber).toBe(4);
      expect(estimateTokens(chunk.content)).toBeLessThanOrEqual(160);
    }
    // Verify overlap: last line of chunk 0 appears at start of chunk 1
    const chunk0Lines = chunks[0]!.content.split('\n');
    const lastLine0 = chunk0Lines[chunk0Lines.length - 1]!;
    expect(chunks[1]!.content).toContain(lastLine0);
  });

  it('keeps table rows intact within chunks', () => {
    const tableText = [
      'PLAN | MONTHLY | ANNUAL',
      'Starter | $19 | $190',
      'Pro | $49 | $490',
      'Enterprise | $199 | $1990',
    ].join('\n');

    const chunks = chunkExtractedPages(
      [{ pageNumber: 2, text: tableText }],
      { targetTokens: 800, overlapTokens: 120 },
    );

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.content).toContain('Pro | $49 | $490');
  });
});
