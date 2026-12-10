import { describe, expect, it } from 'vitest';
import type { LlmProvider } from '../llmService.js';
import { RagService } from '../ragService.js';
import type { ChunkRetriever, RetrievedChunk } from '../retrievalService.js';

const CORPUS: RetrievedChunk[] = [
  {
    chunkId: '10000000-0000-4000-8000-000000000001',
    documentId: 'd0000000-0000-4000-8000-000000000001',
    documentName: 'Master_Services_Agreement.pdf',
    versionId: 'v0000000-0000-4000-8000-000000000001',
    versionNumber: 1,
    chunkIndex: 0,
    pageNumber: 2,
    content: 'Section 2.1 Payment Terms: Invoices are due within 30 calendar days of receipt.',
    similarity: 0.89,
  },
  {
    chunkId: '10000000-0000-4000-8000-000000000002',
    documentId: 'd0000000-0000-4000-8000-000000000001',
    documentName: 'Master_Services_Agreement.pdf',
    versionId: 'v0000000-0000-4000-8000-000000000001',
    versionNumber: 1,
    chunkIndex: 1,
    pageNumber: 7,
    content: 'Section 8.4 Termination: Either party may terminate with 60 days written notice.',
    similarity: 0.86,
  },
  {
    chunkId: '10000000-0000-4000-8000-000000000003',
    documentId: 'd0000000-0000-4000-8000-000000000002',
    documentName: 'Vendor_Addendum_2026.pdf',
    versionId: 'v0000000-0000-4000-8000-000000000002',
    versionNumber: 2,
    chunkIndex: 0,
    pageNumber: 1,
    content: 'Addendum Override: Termination notice for enterprise tiers is 30 days written notice.',
    similarity: 0.84,
  },
  {
    chunkId: '10000000-0000-4000-8000-000000000004',
    documentId: 'd0000000-0000-4000-8000-000000000003',
    documentName: 'Pricing_Schedule.pdf',
    versionId: 'v0000000-0000-4000-8000-000000000003',
    versionNumber: 1,
    chunkIndex: 0,
    pageNumber: 3,
    content: 'TIER | MONTHLY | SLA\nStandard | $499 | 99.5%\nEnterprise | $1,999 | 99.95%',
    similarity: 0.82,
  },
];

describe('RAG Quality Evaluation Suite', () => {
  const makeRag = (
    chunksForQuery: (q: string) => RetrievedChunk[],
    llmImpl: LlmProvider['generateStructuredAnswer'],
  ) => {
    const retriever: ChunkRetriever = {
      retrieve: async ({ question }) => chunksForQuery(question),
    };
    return new RagService({
      retriever,
      getLlmProvider: () => ({ generateStructuredAnswer: llmImpl }),
    });
  };

  it('1. Explicit answer with exact page citation', async () => {
    const rag = makeRag(
      () => [CORPUS[0]!],
      async () => ({
        answer: 'Invoices are due within 30 calendar days of receipt.',
        citations: [CORPUS[0]!.chunkId],
        insufficient_evidence: false,
      }),
    );

    const res = await rag.answerQuestion({ userId: 'u1', question: 'When are invoices due?' });
    expect(res.insufficientEvidence).toBe(false);
    expect(res.answer).toContain('30 calendar days');
    expect(res.citations[0]?.pageNumber).toBe(2);
  });

  it('2. Multi-section synthesis cites all supporting chunks', async () => {
    const rag = makeRag(
      () => [CORPUS[0]!, CORPUS[1]!],
      async () => ({
        answer: 'Invoices are due in 30 days, and termination requires 60 days written notice.',
        citations: [CORPUS[0]!.chunkId, CORPUS[1]!.chunkId],
        insufficient_evidence: false,
      }),
    );

    const res = await rag.answerQuestion({
      userId: 'u1',
      question: 'Summarize payment and termination terms.',
    });
    expect(res.citations.map((c) => c.pageNumber)).toEqual([2, 7]);
  });

  it('3. Unanswerable question returns explicit abstention', async () => {
    const rag = makeRag(
      () => [],
      async () => {
        throw new Error('LLM should not be called');
      },
    );

    const res = await rag.answerQuestion({
      userId: 'u1',
      question: 'What is the office Wi-Fi password?',
    });
    expect(res.insufficientEvidence).toBe(true);
    expect(res.citations).toHaveLength(0);
  });

  it('4. Conflicting information cites both sources', async () => {
    const rag = makeRag(
      () => [CORPUS[1]!, CORPUS[2]!],
      async () => ({
        answer:
          'The Master Services Agreement states 60 days notice, while the 2026 Addendum specifies 30 days for enterprise tiers.',
        citations: [CORPUS[1]!.chunkId, CORPUS[2]!.chunkId],
        insufficient_evidence: false,
      }),
    );

    const res = await rag.answerQuestion({
      userId: 'u1',
      question: 'What is the termination notice period?',
    });
    expect(res.citations).toHaveLength(2);
    expect(res.citations.map((c) => c.documentName)).toEqual([
      'Master_Services_Agreement.pdf',
      'Vendor_Addendum_2026.pdf',
    ]);
  });

  it('5. Page-specific question preserves exact page metadata', async () => {
    const rag = makeRag(
      () => [CORPUS[1]!],
      async () => ({
        answer: 'Page 7 states that either party may terminate with 60 days written notice.',
        citations: [CORPUS[1]!.chunkId],
        insufficient_evidence: false,
      }),
    );

    const res = await rag.answerQuestion({
      userId: 'u1',
      question: 'What does page 7 say about termination?',
    });
    expect(res.citations[0]?.pageNumber).toBe(7);
  });

  it('6. Table-containing document preserves structured row values', async () => {
    const rag = makeRag(
      () => [CORPUS[3]!],
      async () => ({
        answer: 'The Enterprise tier costs $1,999 per month with a 99.95% SLA.',
        citations: [CORPUS[3]!.chunkId],
        insufficient_evidence: false,
      }),
    );

    const res = await rag.answerQuestion({
      userId: 'u1',
      question: 'What is the Enterprise monthly price and SLA?',
    });
    expect(res.answer).toContain('$1,999');
    expect(res.answer).toContain('99.95%');
    expect(res.citations[0]?.documentName).toBe('Pricing_Schedule.pdf');
    expect(res.citations[0]?.pageNumber).toBe(3);
  });
});
