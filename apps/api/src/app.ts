import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { env, getServiceStatus } from './config/env.js';
import type { TokenVerifier } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createConversationsRouter } from './routes/conversations.js';
import { createDocumentsRouter } from './routes/documents.js';
import type { ConversationService } from './services/conversationService.js';
import type { DocumentService } from './services/documentService.js';

export interface CreateAppOptions {
  verifyToken?: TokenVerifier;
  documentService?: DocumentService;
  conversationService?: ConversationService;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));

  app.get('/health', (_req: Request, res: Response) => {
    const services = getServiceStatus();
    res.json({
      status: 'ok',
      service: 'docuchat-api',
      timestamp: new Date().toISOString(),
      configured: services,
    });
  });

  app.use('/api/auth', createAuthRouter(options.verifyToken));
  app.use(
    '/api/documents',
    createDocumentsRouter({
      verifyToken: options.verifyToken,
      documentService: options.documentService,
    }),
  );
  app.use(
    '/api/conversations',
    createConversationsRouter({
      verifyToken: options.verifyToken,
      conversationService: options.conversationService,
    }),
  );

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API Error]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

export default createApp();
