import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import type { ConversationService } from '../../services/conversationService.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const CONV_A_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

describe('Conversations Routes & Ownership Isolation', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const convs = new Map<string, { userId: string; title: string }>([
      [CONV_A_ID, { userId: USER_A, title: 'User A Chat' }],
    ]);

    const fakeConversationService = {
      listConversations: async (userId: string) => ({
        conversations: Array.from(convs.entries())
          .filter(([, c]) => c.userId === userId)
          .map(([id, c]) => ({
            id,
            userId: c.userId,
            title: c.title,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })),
        total: 1,
      }),
      getConversationWithMessages: async (userId: string, conversationId: string) => {
        const conv = convs.get(conversationId);
        if (!conv || conv.userId !== userId) return null;
        return {
          conversation: {
            id: conversationId,
            userId,
            title: conv.title,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          messages: [],
        };
      },
      deleteConversation: async (userId: string, conversationId: string) => {
        const conv = convs.get(conversationId);
        if (!conv || conv.userId !== userId) return false;
        convs.delete(conversationId);
        return true;
      },
      askInConversation: async ({
        userId,
        conversationId,
      }: {
        userId: string;
        conversationId: string;
      }) => {
        const conv = convs.get(conversationId);
        if (!conv || conv.userId !== userId) return null;
        return {
          userMessage: {
            id: '1',
            conversationId,
            role: 'user' as const,
            content: 'hi',
            citations: [],
            createdAt: new Date().toISOString(),
          },
          assistantMessage: {
            id: '2',
            conversationId,
            role: 'assistant' as const,
            content: 'hello',
            citations: [],
            createdAt: new Date().toISOString(),
          },
          insufficientEvidence: false,
        };
      },
    } as unknown as ConversationService;

    const app = createApp({
      verifyToken: async (token: string) => {
        if (token === 'token-a') return { id: USER_A, email: 'a@example.com' };
        if (token === 'token-b') return { id: USER_B, email: 'b@example.com' };
        return null;
      },
      conversationService: fakeConversationService,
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

  it('prevents User B from reading, messaging, or deleting User A conversation', async () => {
    const getRes = await fetch(`${baseUrl}/api/conversations/${CONV_A_ID}`, {
      headers: { Authorization: 'Bearer token-b' },
    });
    expect(getRes.status).toBe(404);

    const postRes = await fetch(`${baseUrl}/api/conversations/${CONV_A_ID}/messages`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-b',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ question: 'Tell me User A secrets' }),
    });
    expect(postRes.status).toBe(404);

    const delRes = await fetch(`${baseUrl}/api/conversations/${CONV_A_ID}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer token-b' },
    });
    expect(delRes.status).toBe(404);
  });

  it('rejects empty questions with 400', async () => {
    const res = await fetch(`${baseUrl}/api/conversations/${CONV_A_ID}/messages`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ question: '   ' }),
    });
    expect(res.status).toBe(400);
  });
});
