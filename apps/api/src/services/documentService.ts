import fs from 'node:fs';
import type { DocumentRecord } from '@docuchat/shared';
import { env } from '../config/env.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { chunkExtractedPages } from './chunker.js';
import { createEmbeddingProvider, type EmbeddingProvider } from './embeddings.js';
import { PdfJsExtractor, type PdfExtractor } from './pdfExtractor.js';

export interface DocumentUploadInput {
  userId: string;
  originalName: string;
  safeName: string;
  filePath: string;
  fileSize: number;
  mimeType: string;
  checksum: string;
}

export interface DocumentServiceDeps {
  extractor?: PdfExtractor;
  getEmbeddingProvider?: () => EmbeddingProvider;
}

function sanitizeErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    // Avoid leaking stack traces or internal API keys
    return err.message
      .replace(/sk-[a-zA-Z0-9_-]+/g, '[redacted]')
      .replace(/AIza[a-zA-Z0-9_-]+/g, '[redacted]')
      .slice(0, 400);
  }
  return 'Document processing failed';
}

export class DocumentService {
  private readonly extractor: PdfExtractor;
  private readonly getEmbeddingProvider: () => EmbeddingProvider;

  constructor(deps: DocumentServiceDeps = {}) {
    this.extractor = deps.extractor ?? new PdfJsExtractor();
    this.getEmbeddingProvider =
      deps.getEmbeddingProvider ?? (() => createEmbeddingProvider());
  }

  async listDocuments(
    userId: string,
    limit = 20,
    offset = 0,
  ): Promise<{ documents: DocumentRecord[]; total: number }> {
    const supabase = getSupabaseAdmin();
    const safeLimit = Math.max(1, Math.min(limit, 100));
    const safeOffset = Math.max(0, offset);

    const { data: docs, error, count } = await supabase
      .from('documents')
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .range(safeOffset, safeOffset + safeLimit - 1);

    if (error) {
      throw new Error(`Failed to list documents: ${error.message}`);
    }

    const docIds = (docs ?? []).map((d) => d.id as string);
    const latestVersionByDoc = new Map<
      string,
      { version_number: number; file_size: number; error_message: string | null }
    >();

    if (docIds.length > 0) {
      const { data: versions } = await supabase
        .from('document_versions')
        .select('document_id, version_number, file_size, error_message')
        .in('document_id', docIds)
        .eq('user_id', userId)
        .order('version_number', { ascending: false });

      for (const v of versions ?? []) {
        const docId = v.document_id as string;
        if (!latestVersionByDoc.has(docId)) {
          latestVersionByDoc.set(docId, {
            version_number: v.version_number as number,
            file_size: v.file_size as number,
            error_message: (v.error_message as string | null) ?? null,
          });
        }
      }
    }

    const records: DocumentRecord[] = (docs ?? []).map((d) => {
      const v = latestVersionByDoc.get(d.id as string);
      return {
        id: d.id as string,
        userId: d.user_id as string,
        name: d.name as string,
        activeVersionId: (d.active_version_id as string | null) ?? null,
        status: d.status as DocumentRecord['status'],
        latestVersionNumber: v?.version_number,
        fileSize: v?.file_size,
        errorMessage: v?.error_message ?? null,
        createdAt: d.created_at as string,
        updatedAt: d.updated_at as string,
      };
    });

    return { documents: records, total: count ?? records.length };
  }

  async getDocumentDetails(userId: string, documentId: string) {
    const supabase = getSupabaseAdmin();

    const { data: doc, error } = await supabase
      .from('documents')
      .select('*')
      .eq('id', documentId)
      .eq('user_id', userId)
      .single();

    if (error || !doc) {
      return null;
    }

    const { data: versions } = await supabase
      .from('document_versions')
      .select(
        'id, version_number, file_size, mime_type, checksum, status, error_message, embedding_model, created_at',
      )
      .eq('document_id', documentId)
      .eq('user_id', userId)
      .order('version_number', { ascending: false });

    return {
      document: {
        id: doc.id as string,
        userId: doc.user_id as string,
        name: doc.name as string,
        activeVersionId: (doc.active_version_id as string | null) ?? null,
        status: doc.status as DocumentRecord['status'],
        createdAt: doc.created_at as string,
        updatedAt: doc.updated_at as string,
      },
      versions: versions ?? [],
    };
  }

  async getSignedDownloadUrl(userId: string, documentId: string): Promise<string | null> {
    const supabase = getSupabaseAdmin();

    const { data: doc, error } = await supabase
      .from('documents')
      .select('id, active_version_id')
      .eq('id', documentId)
      .eq('user_id', userId)
      .single();

    if (error || !doc || !doc.active_version_id) {
      return null;
    }

    const { data: version } = await supabase
      .from('document_versions')
      .select('storage_path')
      .eq('id', doc.active_version_id as string)
      .eq('user_id', userId)
      .single();

    if (!version) {
      return null;
    }

    const { data: signed, error: signError } = await supabase.storage
      .from(env.SUPABASE_STORAGE_BUCKET)
      .createSignedUrl(version.storage_path as string, 60);

    if (signError || !signed) {
      throw new Error('Failed to generate download URL');
    }

    return signed.signedUrl;
  }

  async uploadAndIngest(input: DocumentUploadInput): Promise<DocumentRecord> {
    const supabase = getSupabaseAdmin();

    const { data: doc, error: docError } = await supabase
      .from('documents')
      .insert({
        user_id: input.userId,
        name: input.originalName,
        status: 'uploading',
      })
      .select('*')
      .single();

    if (docError || !doc) {
      throw new Error(`Failed to create document record: ${docError?.message ?? 'unknown error'}`);
    }

    const documentId = doc.id as string;
    const storagePath = `${input.userId}/${documentId}/v1/${input.safeName}`;

    const { data: version, error: versionError } = await supabase
      .from('document_versions')
      .insert({
        document_id: documentId,
        user_id: input.userId,
        version_number: 1,
        storage_path: storagePath,
        file_size: input.fileSize,
        mime_type: input.mimeType,
        checksum: input.checksum,
        status: 'uploaded',
      })
      .select('*')
      .single();

    if (versionError || !version) {
      await supabase.from('documents').delete().eq('id', documentId).eq('user_id', input.userId);
      throw new Error(
        `Failed to create document version: ${versionError?.message ?? 'unknown error'}`,
      );
    }

    const versionId = version.id as string;

    try {
      await this.uploadFileToStorage(storagePath, input.filePath, input.mimeType);

      await supabase
        .from('documents')
        .update({ status: 'processing' })
        .eq('id', documentId)
        .eq('user_id', input.userId);

      await supabase
        .from('document_versions')
        .update({ status: 'processing' })
        .eq('id', versionId)
        .eq('user_id', input.userId);

      const embeddingModel = await this.ingestVersion({
        userId: input.userId,
        documentId,
        versionId,
        filePath: input.filePath,
      });

      await supabase
        .from('document_versions')
        .update({ status: 'ready', embedding_model: embeddingModel, error_message: null })
        .eq('id', versionId)
        .eq('user_id', input.userId);

      const { data: updatedDoc } = await supabase
        .from('documents')
        .update({ active_version_id: versionId, status: 'ready' })
        .eq('id', documentId)
        .eq('user_id', input.userId)
        .select('*')
        .single();

      return {
        id: documentId,
        userId: input.userId,
        name: input.originalName,
        activeVersionId: versionId,
        status: 'ready',
        latestVersionNumber: 1,
        fileSize: input.fileSize,
        errorMessage: null,
        createdAt: (updatedDoc?.created_at as string) ?? (doc.created_at as string),
        updatedAt: (updatedDoc?.updated_at as string) ?? (doc.updated_at as string),
      };
    } catch (err) {
      const errorMessage = sanitizeErrorMessage(err);
      await supabase
        .from('document_chunks')
        .delete()
        .eq('version_id', versionId)
        .eq('user_id', input.userId);
      await supabase
        .from('document_versions')
        .update({ status: 'failed', error_message: errorMessage })
        .eq('id', versionId)
        .eq('user_id', input.userId);
      await supabase
        .from('documents')
        .update({ status: 'failed' })
        .eq('id', documentId)
        .eq('user_id', input.userId);

      throw new Error(errorMessage);
    }
  }

  /**
   * Atomically replaces an existing document with a new version.
   * Keeps the previous active version live while the replacement is processed;
   * if the replacement fails, the previous active version remains intact.
   */
  async replaceDocument(
    documentId: string,
    input: DocumentUploadInput,
  ): Promise<DocumentRecord> {
    const supabase = getSupabaseAdmin();

    const { data: doc, error: docError } = await supabase
      .from('documents')
      .select('*')
      .eq('id', documentId)
      .eq('user_id', input.userId)
      .single();

    if (docError || !doc) {
      throw new Error('Document not found');
    }

    const previousActiveVersionId = (doc.active_version_id as string | null) ?? null;

    const { data: latestVersions } = await supabase
      .from('document_versions')
      .select('version_number')
      .eq('document_id', documentId)
      .eq('user_id', input.userId)
      .order('version_number', { ascending: false })
      .limit(1);

    const nextVersionNumber = ((latestVersions?.[0]?.version_number as number | undefined) ?? 0) + 1;
    const storagePath = `${input.userId}/${documentId}/v${nextVersionNumber}/${input.safeName}`;

    const { data: newVersion, error: versionError } = await supabase
      .from('document_versions')
      .insert({
        document_id: documentId,
        user_id: input.userId,
        version_number: nextVersionNumber,
        storage_path: storagePath,
        file_size: input.fileSize,
        mime_type: input.mimeType,
        checksum: input.checksum,
        status: 'uploaded',
      })
      .select('*')
      .single();

    if (versionError || !newVersion) {
      throw new Error(
        `Failed to create replacement version: ${versionError?.message ?? 'unknown error'}`,
      );
    }

    const newVersionId = newVersion.id as string;

    try {
      await this.uploadFileToStorage(storagePath, input.filePath, input.mimeType);

      await supabase
        .from('document_versions')
        .update({ status: 'processing' })
        .eq('id', newVersionId)
        .eq('user_id', input.userId);

      const embeddingModel = await this.ingestVersion({
        userId: input.userId,
        documentId,
        versionId: newVersionId,
        filePath: input.filePath,
      });

      await supabase
        .from('document_versions')
        .update({ status: 'ready', embedding_model: embeddingModel, error_message: null })
        .eq('id', newVersionId)
        .eq('user_id', input.userId);

      // Atomically switch active_version_id only after new version is ready
      const { data: updatedDoc } = await supabase
        .from('documents')
        .update({
          active_version_id: newVersionId,
          status: 'ready',
          name: input.originalName,
        })
        .eq('id', documentId)
        .eq('user_id', input.userId)
        .select('*')
        .single();

      // Mark previous version as superseded and clean up its chunks & storage object
      if (previousActiveVersionId && previousActiveVersionId !== newVersionId) {
        const { data: prevVersion } = await supabase
          .from('document_versions')
          .select('storage_path')
          .eq('id', previousActiveVersionId)
          .eq('user_id', input.userId)
          .single();

        await supabase
          .from('document_versions')
          .update({ status: 'superseded' })
          .eq('id', previousActiveVersionId)
          .eq('user_id', input.userId);

        await supabase
          .from('document_chunks')
          .delete()
          .eq('version_id', previousActiveVersionId)
          .eq('user_id', input.userId);

        if (prevVersion?.storage_path) {
          await supabase.storage
            .from(env.SUPABASE_STORAGE_BUCKET)
            .remove([prevVersion.storage_path as string]);
        }
      }

      return {
        id: documentId,
        userId: input.userId,
        name: input.originalName,
        activeVersionId: newVersionId,
        status: 'ready',
        latestVersionNumber: nextVersionNumber,
        fileSize: input.fileSize,
        errorMessage: null,
        createdAt: (updatedDoc?.created_at as string) ?? (doc.created_at as string),
        updatedAt: (updatedDoc?.updated_at as string) ?? (doc.updated_at as string),
      };
    } catch (err) {
      const errorMessage = sanitizeErrorMessage(err);
      await supabase
        .from('document_chunks')
        .delete()
        .eq('version_id', newVersionId)
        .eq('user_id', input.userId);
      await supabase
        .from('document_versions')
        .update({ status: 'failed', error_message: errorMessage })
        .eq('id', newVersionId)
        .eq('user_id', input.userId);

      // Leave previous active version intact if one existed
      if (!previousActiveVersionId) {
        await supabase
          .from('documents')
          .update({ status: 'failed' })
          .eq('id', documentId)
          .eq('user_id', input.userId);
      }

      throw new Error(errorMessage);
    }
  }

  async deleteDocument(userId: string, documentId: string): Promise<boolean> {
    const supabase = getSupabaseAdmin();

    const { data: doc, error: docError } = await supabase
      .from('documents')
      .select('id')
      .eq('id', documentId)
      .eq('user_id', userId)
      .single();

    if (docError || !doc) {
      return false;
    }

    const { data: versions } = await supabase
      .from('document_versions')
      .select('storage_path')
      .eq('document_id', documentId)
      .eq('user_id', userId);

    const storagePaths = (versions ?? [])
      .map((v) => v.storage_path as string)
      .filter(Boolean);

    // Delete database record first (cascades to document_versions and document_chunks)
    // so retrieval is blocked immediately even if storage cleanup experiences partial failure.
    const { error: deleteError } = await supabase
      .from('documents')
      .delete()
      .eq('id', documentId)
      .eq('user_id', userId);

    if (deleteError) {
      throw new Error(`Failed to delete document: ${deleteError.message}`);
    }

    if (storagePaths.length > 0) {
      const { error: storageError } = await supabase.storage
        .from(env.SUPABASE_STORAGE_BUCKET)
        .remove(storagePaths);
      if (storageError) {
        console.error(
          `[DocumentService] Partial storage cleanup failure for document ${documentId}:`,
          storageError.message,
        );
      }
    }

    return true;
  }

  private async uploadFileToStorage(
    storagePath: string,
    filePath: string,
    mimeType: string,
  ): Promise<void> {
    const supabase = getSupabaseAdmin();
    const stream = fs.createReadStream(filePath);

    const { error } = await supabase.storage
      .from(env.SUPABASE_STORAGE_BUCKET)
      .upload(storagePath, stream, {
        contentType: mimeType,
        upsert: false,
        duplex: 'half',
      });

    if (error) {
      throw new Error(`Storage upload failed: ${error.message}`);
    }
  }

  private async ingestVersion(params: {
    userId: string;
    documentId: string;
    versionId: string;
    filePath: string;
  }): Promise<string> {
    const pages = await this.extractor.extractPages(params.filePath);
    const chunks = chunkExtractedPages(pages, {
      targetTokens: env.CHUNK_TARGET_TOKENS,
      overlapTokens: env.CHUNK_OVERLAP_TOKENS,
    });

    if (chunks.length === 0) {
      throw new Error('Document produced no indexable text chunks.');
    }

    const embeddingProvider = this.getEmbeddingProvider();
    const embeddings = await embeddingProvider.embedTexts(chunks.map((c) => c.content));

    const supabase = getSupabaseAdmin();
    const INSERT_BATCH_SIZE = 100;

    for (let i = 0; i < chunks.length; i += INSERT_BATCH_SIZE) {
      const batchRows = chunks.slice(i, i + INSERT_BATCH_SIZE).map((chunk, idx) => ({
        user_id: params.userId,
        document_id: params.documentId,
        version_id: params.versionId,
        chunk_index: chunk.chunkIndex,
        content: chunk.content,
        page_number: chunk.pageNumber,
        embedding: JSON.stringify(embeddings[i + idx]!),
        metadata: {
          ...chunk.metadata,
          embeddingModel: embeddingProvider.model,
        },
      }));

      const { error } = await supabase.from('document_chunks').insert(batchRows);
      if (error) {
        throw new Error(`Failed to store document chunks: ${error.message}`);
      }
    }

    return embeddingProvider.model;
  }
}
