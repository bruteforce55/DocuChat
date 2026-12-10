import type { ExtractedPage } from './pdfExtractor.js';

export interface ChunkingOptions {
  targetTokens: number;
  overlapTokens: number;
}

export interface DocumentChunkDraft {
  chunkIndex: number;
  pageNumber: number;
  content: string;
  metadata: {
    sectionHeading: string | null;
    tokenCount: number;
    charCount: number;
  };
}

/**
 * Deterministic token count approximation (~4 characters per token for English prose).
 */
export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.ceil(trimmed.length / 4);
}

function detectHeading(line: string): string | null {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length > 90) return null;
  if (trimmed.includes('|')) return null; // Likely a table row
  if (
    /^(\d+(\.\d+)*\.?\s+[A-Z].*|Section\s+\d+.*|CHAPTER\s+\d+.*|[A-Z][A-Z0-9\s,&-]{4,})$/.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  return null;
}

function splitOversizedSegment(segment: string, maxTokens: number): string[] {
  const maxChars = Math.max(100, maxTokens * 4);
  if (segment.length <= maxChars) return [segment];

  const words = segment.split(/\s+/);
  const parts: string[] = [];
  let current = '';

  for (const word of words) {
    if (current.length + word.length + 1 > maxChars && current.length > 0) {
      parts.push(current.trim());
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }

  if (current.trim()) {
    parts.push(current.trim());
  }

  return parts;
}

/**
 * Splits extracted PDF pages into page-attributed, token-aware chunks.
 * Preserves line/table-row boundaries wherever possible and tracks section headings.
 */
export function chunkExtractedPages(
  pages: ExtractedPage[],
  options: ChunkingOptions,
): DocumentChunkDraft[] {
  const targetTokens = Math.max(100, options.targetTokens);
  const overlapTokens = Math.min(Math.max(0, options.overlapTokens), Math.floor(targetTokens / 2));

  const chunks: DocumentChunkDraft[] = [];
  let chunkIndex = 0;
  let activeHeading: string | null = null;

  for (const page of pages) {
    const pageText = page.text.trim();
    if (!pageText) continue;

    // Split on newlines to respect paragraph and table row boundaries
    const rawLines = pageText.split(/\n+/);
    const units: string[] = [];

    for (const line of rawLines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (estimateTokens(trimmed) > targetTokens) {
        units.push(...splitOversizedSegment(trimmed, targetTokens));
      } else {
        units.push(trimmed);
      }
    }

    let currentUnits: string[] = [];
    let currentTokens = 0;

    for (const unit of units) {
      const heading = detectHeading(unit);
      if (heading) {
        activeHeading = heading;
      }

      const unitTokens = estimateTokens(unit);

      if (currentUnits.length > 0 && currentTokens + unitTokens > targetTokens) {
        const content = currentUnits.join('\n').trim();
        chunks.push({
          chunkIndex,
          pageNumber: page.pageNumber,
          content,
          metadata: {
            sectionHeading: activeHeading,
            tokenCount: estimateTokens(content),
            charCount: content.length,
          },
        });
        chunkIndex++;

        // Build overlap from trailing units of the completed chunk
        const overlapUnits: string[] = [];
        let accOverlap = 0;
        for (let i = currentUnits.length - 1; i >= 0; i--) {
          const candidate = currentUnits[i]!;
          const candidateTokens = estimateTokens(candidate);
          if (accOverlap + candidateTokens > overlapTokens && overlapUnits.length > 0) {
            break;
          }
          overlapUnits.unshift(candidate);
          accOverlap += candidateTokens;
        }

        currentUnits = [...overlapUnits, unit];
        currentTokens = accOverlap + unitTokens;
      } else {
        currentUnits.push(unit);
        currentTokens += unitTokens;
      }
    }

    if (currentUnits.length > 0) {
      const content = currentUnits.join('\n').trim();
      if (content.length > 0) {
        chunks.push({
          chunkIndex,
          pageNumber: page.pageNumber,
          content,
          metadata: {
            sectionHeading: activeHeading,
            tokenCount: estimateTokens(content),
            charCount: content.length,
          },
        });
        chunkIndex++;
      }
    }
  }

  return chunks;
}
