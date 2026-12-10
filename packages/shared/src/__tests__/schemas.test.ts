import { describe, expect, it } from 'vitest';
import {
  AskQuestionRequestSchema,
  StructuredLlmResponseSchema,
} from '../schemas.js';

describe('Shared Zod Schemas', () => {
  it('validates a non-empty question with optional documentIds', () => {
    const parsed = AskQuestionRequestSchema.parse({
      question: '  What is the termination notice period?  ',
      documentIds: ['11111111-1111-4111-8111-111111111111'],
    });
    expect(parsed.question).toBe('What is the termination notice period?');
    expect(parsed.documentIds).toHaveLength(1);
  });

  it('rejects empty questions and non-UUID documentIds', () => {
    expect(() => AskQuestionRequestSchema.parse({ question: '   ' })).toThrow();
    expect(() =>
      AskQuestionRequestSchema.parse({ question: 'Valid?', documentIds: ['not-a-uuid'] }),
    ).toThrow();
  });

  it('validates structured LLM output shape', () => {
    const parsed = StructuredLlmResponseSchema.parse({
      answer: 'The notice period is 30 days.',
      citations: ['chunk-1'],
      insufficient_evidence: false,
    });
    expect(parsed.insufficient_evidence).toBe(false);
  });
});
