import { env } from '../config/env.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { OpenAIEmbeddingProvider, type EmbeddingProvider } from './embeddings.js';

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  documentName: string;
  versionId: string;
  versionNumber: number;
  chunkIndex: number;
  pageNumber: number;
  content: string;
  similarity: number;
}

export interface RetrievalParams {
  userId: string;
  question: string;
  documentIds?: string[];
  topK?: number;
  similarityThreshold?: number;
}

export interface ChunkRetriever {
  retrieve(params: RetrievalParams): Promise<RetrievedChunk[]>;
}

export class SupabaseVectorRetriever implements ChunkRetriever {
  private readonly getEmbeddingProvider: () => EmbeddingProvider;

  constructor(getEmbeddingProvider?: () => EmbeddingProvider) {
    this.getEmbeddingProvider =
      getEmbeddingProvider ?? (() => new OpenAIEmbeddingProvider());
  }

  async retrieve(params: RetrievalParams): Promise<RetrievedChunk[]> {
    const supabase = getSupabaseAdmin();

    // If specific documentIds were selected, verify ownership and readiness first
    if (params.documentIds && params.documentIds.length > 0) {
      const { data: ownedDocs, error: docError } = await supabase
        .from('documents')
        .select('id, status')
        .eq('user_id', params.userId)
        .in('id', params.documentIds);

      if (docError) {
        throw new Error(`Failed to verify document selection: ${docError.message}`);
      }

      if (!ownedDocs || ownedDocs.length !== params.documentIds.length) {
        throw new Error('One or more selected documents do not exist or are inaccessible.');
      }

      const hasReadyDoc = ownedDocs.some((d) => d.status === 'ready');
      if (!hasReadyDoc) {
        throw new Error('None of the selected documents are ready for querying.');
      }
    }

    const embeddingProvider = this.getEmbeddingProvider();
    const [questionEmbedding] = await embeddingProvider.embedTexts([params.question]);

    if (!questionEmbedding) {
      throw new Error('Failed to generate embedding for question.');
    }

    const { data, error } = await supabase.rpc('match_document_chunks', {
      query_embedding: JSON.stringify(questionEmbedding),
      match_user_id: params.userId,
      match_threshold: params.similarityThreshold ?? env.RAG_SIMILARITY_THRESHOLD,
      match_count: params.topK ?? env.RAG_TOP_K,
      filter_document_ids:
        params.documentIds && params.documentIds.length > 0 ? params.documentIds : null,
      expected_embedding_model: embeddingProvider.model,
    });

    if (error) {
      throw new Error(`Vector retrieval failed: ${error.message}`);
    }

    return (data ?? []).map((row: Record<string, unknown>) => ({
      chunkId: row.chunk_id as string,
      documentId: row.document_id as string,
      documentName: row.document_name as string,
      versionId: row.version_id as string,
      versionNumber: row.version_number as number,
      chunkIndex: row.chunk_index as number,
      pageNumber: row.page_number as number,
      content: row.content as string,
      similarity: row.similarity as number,
    }));
  }
}
