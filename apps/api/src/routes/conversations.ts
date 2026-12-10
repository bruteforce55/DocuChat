import {
  AskQuestionRequestSchema,
  CreateConversationRequestSchema,
} from '@docuchat/shared';
import { Router, type NextFunction, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  createRequireAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/auth.js';
import { ConversationService } from '../services/conversationService.js';

const UuidParamSchema = z.string().uuid();

export function createConversationsRouter(options?: {
  verifyToken?: TokenVerifier;
  conversationService?: ConversationService;
}) {
  const router = Router();
  const authMiddleware = options?.verifyToken
    ? createRequireAuth(options.verifyToken)
    : createRequireAuth();
  const conversationService = options?.conversationService ?? new ConversationService();

  const chatRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => (req as AuthenticatedRequest).user?.id ?? req.ip ?? 'anonymous',
    message: { error: 'Too many questions sent. Please wait a moment and try again.' },
  });

  router.use(authMiddleware);

  router.get('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const limit = Number(req.query.limit ?? 30);
      const offset = Number(req.query.offset ?? 0);
      const result = await conversationService.listConversations(
        req.user!.id,
        Number.isFinite(limit) ? limit : 30,
        Number.isFinite(offset) ? offset : 0,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = CreateConversationRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
        return;
      }

      const conversation = await conversationService.createConversation(
        req.user!.id,
        parsed.data.title,
      );
      res.status(201).json({ conversation });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const idResult = UuidParamSchema.safeParse(req.params.id);
      if (!idResult.success) {
        res.status(400).json({ error: 'Invalid conversation ID' });
        return;
      }

      const result = await conversationService.getConversationWithMessages(
        req.user!.id,
        idResult.data,
      );
      if (!result) {
        res.status(404).json({ error: 'Conversation not found' });
        return;
      }

      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const idResult = UuidParamSchema.safeParse(req.params.id);
      if (!idResult.success) {
        res.status(400).json({ error: 'Invalid conversation ID' });
        return;
      }

      const deleted = await conversationService.deleteConversation(req.user!.id, idResult.data);
      if (!deleted) {
        res.status(404).json({ error: 'Conversation not found' });
        return;
      }

      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:id/messages',
    chatRateLimiter,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const idResult = UuidParamSchema.safeParse(req.params.id);
        if (!idResult.success) {
          res.status(400).json({ error: 'Invalid conversation ID' });
          return;
        }

        const parsed = AskQuestionRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid question' });
          return;
        }

        const result = await conversationService.askInConversation({
          userId: req.user!.id,
          conversationId: idResult.data,
          question: parsed.data.question,
          documentIds: parsed.data.documentIds,
        });

        if (!result) {
          res.status(404).json({ error: 'Conversation not found' });
          return;
        }

        res.status(201).json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        if (
          message.includes('do not exist or are inaccessible') ||
          message.includes('None of the selected documents are ready')
        ) {
          res.status(400).json({ error: message });
          return;
        }
        next(err);
      }
    },
  );

  return router;
}
