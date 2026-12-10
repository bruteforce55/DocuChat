import type { NextFunction, Request, Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';

export interface AuthenticatedUser {
  id: string;
  email: string | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export type TokenVerifier = (token: string) => Promise<AuthenticatedUser | null>;

async function defaultTokenVerifier(token: string): Promise<AuthenticatedUser | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    return null;
  }

  return {
    id: data.user.id,
    email: data.user.email ?? null,
  };
}

export function createRequireAuth(verifyToken: TokenVerifier = defaultTokenVerifier) {
  return async function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing or invalid authorization header' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Missing bearer token' });
      return;
    }

    try {
      const user = await verifyToken(token);
      if (!user) {
        res.status(401).json({ error: 'Invalid or expired authentication token' });
        return;
      }

      // Always derive user identity strictly from verified JWT, never from body/query.
      req.user = user;
      next();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Authentication verification failed';
      if (message.includes('not configured')) {
        res.status(503).json({ error: 'Authentication service is not configured' });
        return;
      }
      res.status(401).json({ error: 'Authentication verification failed' });
    }
  };
}

export const requireAuth = createRequireAuth();
