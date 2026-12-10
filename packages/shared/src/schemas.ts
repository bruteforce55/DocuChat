import { z } from 'zod';

export const DocumentStatusSchema = z.enum([
  'uploading',
  'processing',
  'ready',
  'failed',
]);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const DocumentVersionStatusSchema = z.enum([
  'uploaded',
  'processing',
  'ready',
  'failed',
  'superseded',
]);
export type DocumentVersionStatus = z.infer<typeof DocumentVersionStatusSchema>;

export const MessageRoleSchema = z.enum(['user', 'assistant']);
export type MessageRole = z.infer<typeof MessageRoleSchema>;

export const CitationSchema = z.object({
  chunkId: z.string().uuid(),
  documentId: z.string().uuid(),
  documentName: z.string(),
  versionId: z.string().uuid(),
  versionNumber: z.number().int().positive(),
  pageNumber: z.number().int().positive(),
  excerpt: z.string(),
  similarity: z.number().min(0).max(1).optional(),
});
export type Citation = z.infer<typeof CitationSchema>;

export const DocumentRecordSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  name: z.string(),
  activeVersionId: z.string().uuid().nullable(),
  status: DocumentStatusSchema,
  latestVersionNumber: z.number().int().positive().optional(),
  fileSize: z.number().int().nonnegative().optional(),
  errorMessage: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentRecord = z.infer<typeof DocumentRecordSchema>;

export const ConversationRecordSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ConversationRecord = z.infer<typeof ConversationRecordSchema>;

export const MessageRecordSchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  role: MessageRoleSchema,
  content: z.string(),
  citations: z.array(CitationSchema).default([]),
  createdAt: z.string(),
});
export type MessageRecord = z.infer<typeof MessageRecordSchema>;

export const CreateConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});
export type CreateConversationRequest = z.infer<typeof CreateConversationRequestSchema>;

export const AskQuestionRequestSchema = z.object({
  question: z.string().trim().min(1, 'Question cannot be empty').max(4000),
  documentIds: z.array(z.string().uuid()).optional(),
});
export type AskQuestionRequest = z.infer<typeof AskQuestionRequestSchema>;

export const StructuredLlmResponseSchema = z.object({
  answer: z.string(),
  citations: z.array(z.string()),
  insufficient_evidence: z.boolean(),
});
export type StructuredLlmResponse = z.infer<typeof StructuredLlmResponseSchema>;
