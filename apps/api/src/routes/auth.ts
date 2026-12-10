import { Router, type Response } from 'express';
import {
  createRequireAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/auth.js';

export function createAuthRouter(verifyToken?: TokenVerifier) {
  const router = Router();
  const authMiddleware = verifyToken ? createRequireAuth(verifyToken) : createRequireAuth();

  router.get('/me', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
    res.json({
      user: req.user,
    });
  });

  return router;
}
