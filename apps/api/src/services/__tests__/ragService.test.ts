import { describe, expect, it, vi } from 'vitest';
import type { LlmProvider } from '../llmService.js';
import {
  INSUFFICIENT_EVIDENCE_MESSAGE,
  RagService,
  validateCitations,
} from '../ragService.js';
import type { ChunkRetriever, RetrievedChunk } from '../retrievalService.js';

const CHUNK_1: RetrievedChunk = {
  chunkId: '11111111-1111-4111-8111-111111111111',
  documentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  documentName: 'Employee_Handbook.pdf',
  versionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  versionNumber: 2,
  chunkIndex: 0,
  pageNumber: 5,
  content: 'Termination requires 30 days written notice from either party.',
  similarity: 0.84,
};

const CHUNK_2: RetrievedChunk = {
  chunkId: '22222222-2222-4222-8222-222222222222',
  documentId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  documentName: 'Contractor_Policy.pdf',
  versionId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  versionNumber: 1,
  chunkIndex: 1,
  pageNumber: 2,
  content: 'Contractors may terminate with 14 days written notice.',
  similarity: 0.78,
};

describe('validateCitations', () => {
  it('filters out arbitrary or fabricated citation IDs not in retrieved chunks', () => {
    const verified = validateCitations(
      [CHUNK_1.chunkId, '99999999-9999-4999-8999-999999999999', 'invented-id'],
      [CHUNK_1],
    );

    expect(verified).toHaveLength(1);
    expect(verified[0]?.chunkId).toBe(CHUNK_1.chunkId);
    expect(verified[0]?.documentName).toBe('Employee_Handbook.pdf');
    expect(verified[0]?.pageNumber).toBe(5);
    expect(verified[0]?.versionNumber).toBe(2);
  });
});

describe('RagService', () => {
  it('returns insufficient_evidence without calling LLM when retrieval returns no chunks', async () => {
    const generateSpy = vi.fn();
    const retriever: ChunkRetriever = {
      retrieve: async () => [],
    };
    const llm: LlmProvider = {
      generateStructuredAnswer: generateSpy,
    };

    const rag = new RagService({ retriever, getLlmProvider: () => llm });
    const result = await rag.answerQuestion({
      userId: 'user-1',
      question: 'What is the CEO salary?',
    });

    expect(result.insufficientEvidence).toBe(true);
    expect(result.citations).toEqual([]);
    expect(result.answer).toBe(INSUFFICIENT_EVIDENCE_MESSAGE);
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it('fails closed when LLM cites only fabricated IDs', async () => {
    const retriever: ChunkRetriever = {
      retrieve: async () => [CHUNK_1],
    };
    const llm: LlmProvider = {
      generateStructuredAnswer: async () => ({
        answer: 'The notice period is 90 days.',
        citations: ['fake-chunk-id'],
        insufficient_evidence: false,
      }),
    };

    const rag = new RagService({ retriever, getLlmProvider: () => llm });
    const result = await rag.answerQuestion({
      userId: 'user-1',
      question: 'What is the termination notice period?',
    });

    expect(result.insufficientEvidence).toBe(true);
    expect(result.citations).toEqual([]);
    expect(result.answer).toBe(INSUFFICIENT_EVIDENCE_MESSAGE);
  });

  it('returns grounded answer with verified multi-document citations', async () => {
    const retriever: ChunkRetriever = {
      retrieve: async () => [CHUNK_1, CHUNK_2],
    };
    const llm: LlmProvider = {
      generateStructuredAnswer: async () => ({
        answer:
          'Employees require 30 days written notice, whereas contractors require 14 days written notice.',
        citations: [CHUNK_1.chunkId, CHUNK_2.chunkId],
        insufficient_evidence: false,
      }),
    };

    const rag = new RagService({ retriever, getLlmProvider: () => llm });
    const result = await rag.answerQuestion({
      userId: 'user-1',
      question: 'Compare termination notice periods.',
    });

    expect(result.insufficientEvidence).toBe(false);
    expect(result.citations).toHaveLength(2);
    expect(result.citations[0]?.pageNumber).toBe(5);
    expect(result.citations[1]?.pageNumber).toBe(2);
  });

  it('replaces inline chunk UUIDs in answer with numbered citation markers', async () => {
    const retriever: ChunkRetriever = {
      retrieve: async () => [CHUNK_1],
    };
    const llm: LlmProvider = {
      generateStructuredAnswer: async () => ({
        answer: `Termination requires 30 days notice [${CHUNK_1.chunkId}].`,
        citations: [CHUNK_1.chunkId],
        insufficient_evidence: false,
      }),
    };

    const rag = new RagService({ retriever, getLlmProvider: () => llm });
    const result = await rag.answerQuestion({
      userId: 'user-1',
      question: 'What is the termination notice?',
    });

    expect(result.answer).toBe('Termination requires 30 days notice [1].');
    expect(result.answer).not.toContain(CHUNK_1.chunkId);
  });
});
