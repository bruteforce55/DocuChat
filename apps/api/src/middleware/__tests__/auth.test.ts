import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';

describe('JWT Authentication Middleware', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApp({
      verifyToken: async (token: string) => {
        if (token === 'valid-user-a-token') {
          return { id: '11111111-1111-4111-8111-111111111111', email: 'usera@example.com' };
        }
        return null;
      },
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

  it('rejects requests without an Authorization header', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`);
    expect(res.status).toBe(401);
  });

  it('rejects requests with a non-Bearer Authorization header', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Basic abc123' },
    });
    expect(res.status).toBe(401);
  });

  it('rejects requests with an invalid or expired token', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer expired-or-fake-token' },
    });
    expect(res.status).toBe(401);
  });

  it('accepts a valid token and ignores spoofed userId query params', async () => {
    const res = await fetch(
      `${baseUrl}/api/auth/me?userId=99999999-9999-4999-8999-999999999999`,
      {
        headers: { Authorization: 'Bearer valid-user-a-token' },
      },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { id: string; email: string } };
    expect(body.user).toEqual({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'usera@example.com',
    });
  });
});
