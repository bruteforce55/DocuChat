import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import type { DocumentService } from '../../services/documentService.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const DOC_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('Documents Routes & Ownership Isolation', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const ownershipDocs = new Map<string, { userId: string; name: string }>([
      [DOC_A_ID, { userId: USER_A, name: 'secret-a.pdf' }],
    ]);

    const fakeDocumentService = {
      listDocuments: async (userId: string) => ({
        documents: Array.from(ownershipDocs.entries())
          .filter(([, d]) => d.userId === userId)
          .map(([id, d]) => ({
            id,
            userId: d.userId,
            name: d.name,
            activeVersionId: null,
            status: 'ready' as const,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })),
        total: 1,
      }),
      getDocumentDetails: async (userId: string, documentId: string) => {
        const doc = ownershipDocs.get(documentId);
        if (!doc || doc.userId !== userId) return null;
        return { document: { id: documentId, userId, name: doc.name }, versions: [] };
      },
      getSignedDownloadUrl: async (userId: string, documentId: string) => {
        const doc = ownershipDocs.get(documentId);
        if (!doc || doc.userId !== userId) return null;
        return 'https://signed.example.com/file.pdf';
      },
      deleteDocument: async (userId: string, documentId: string) => {
        const doc = ownershipDocs.get(documentId);
        if (!doc || doc.userId !== userId) return false;
        ownershipDocs.delete(documentId);
        return true;
      },
    } as unknown as DocumentService;

    const app = createApp({
      verifyToken: async (token: string) => {
        if (token === 'token-a') return { id: USER_A, email: 'a@example.com' };
        if (token === 'token-b') return { id: USER_B, email: 'b@example.com' };
        return null;
      },
      documentService: fakeDocumentService,
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('allows User A to view and download their own document', async () => {
    const detailsRes = await fetch(`${baseUrl}/api/documents/${DOC_A_ID}`, {
      headers: { Authorization: 'Bearer token-a' },
    });
    expect(detailsRes.status).toBe(200);

    const downloadRes = await fetch(`${baseUrl}/api/documents/${DOC_A_ID}/download`, {
      headers: { Authorization: 'Bearer token-a' },
    });
    expect(downloadRes.status).toBe(200);
  });

  it('prevents User B from viewing, downloading, or deleting User A documents', async () => {
    const detailsRes = await fetch(`${baseUrl}/api/documents/${DOC_A_ID}`, {
      headers: { Authorization: 'Bearer token-b' },
    });
    expect(detailsRes.status).toBe(404);

    const downloadRes = await fetch(`${baseUrl}/api/documents/${DOC_A_ID}/download`, {
      headers: { Authorization: 'Bearer token-b' },
    });
    expect(downloadRes.status).toBe(404);

    const deleteRes = await fetch(`${baseUrl}/api/documents/${DOC_A_ID}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer token-b' },
    });
    expect(deleteRes.status).toBe(404);
  });

  it('rejects invalid UUID document IDs with 400', async () => {
    const res = await fetch(`${baseUrl}/api/documents/not-a-uuid`, {
      headers: { Authorization: 'Bearer token-a' },
    });
    expect(res.status).toBe(400);
  });

  it('rejects spoofed non-PDF file uploads', async () => {
    const form = new FormData();
    form.append('files', new Blob(['not a pdf'], { type: 'application/pdf' }), 'spoof.pdf');

    const res = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      headers: { Authorization: 'Bearer token-a' },
      body: form,
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { results: Array<{ success: boolean; error: string }> };
    expect(body.results[0]?.success).toBe(false);
  });
});
