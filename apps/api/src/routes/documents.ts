import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  createRequireAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/auth.js';
import { DocumentService } from '../services/documentService.js';
import { validateUploadedPdf } from '../utils/fileValidation.js';

const UuidParamSchema = z.string().uuid();

async function removeTempFile(filePath?: string) {
  if (!filePath) return;
  await fs.promises.unlink(filePath).catch(() => undefined);
}

export function createDocumentsRouter(options?: {
  verifyToken?: TokenVerifier;
  documentService?: DocumentService;
}) {
  const router = Router();
  const authMiddleware = options?.verifyToken
    ? createRequireAuth(options.verifyToken)
    : createRequireAuth();
  const documentService = options?.documentService ?? new DocumentService();

  const maxFileSizeBytes = Math.round(env.MAX_FILE_SIZE_MB * 1024 * 1024);

  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        cb(null, os.tmpdir());
      },
      filename: (_req, _file, cb) => {
        cb(null, `docuchat-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`);
      },
    }),
    limits: {
      fileSize: maxFileSizeBytes,
      files: 10,
    },
  });

  router.use(authMiddleware);

  router.get('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const limit = Number(req.query.limit ?? 20);
      const offset = Number(req.query.offset ?? 0);
      const result = await documentService.listDocuments(
        req.user!.id,
        Number.isFinite(limit) ? limit : 20,
        Number.isFinite(offset) ? offset : 0,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const idResult = UuidParamSchema.safeParse(req.params.id);
      if (!idResult.success) {
        res.status(400).json({ error: 'Invalid document ID' });
        return;
      }
      const details = await documentService.getDocumentDetails(req.user!.id, idResult.data);
      if (!details) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }
      res.json(details);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/:id/download',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const idResult = UuidParamSchema.safeParse(req.params.id);
        if (!idResult.success) {
          res.status(400).json({ error: 'Invalid document ID' });
          return;
        }
        const url = await documentService.getSignedDownloadUrl(req.user!.id, idResult.data);
        if (!url) {
          res.status(404).json({ error: 'Document or active version not found' });
          return;
        }
        res.json({ url });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/upload',
    upload.array('files', 10),
    async (req: AuthenticatedRequest, res: Response) => {
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) {
        res.status(400).json({ error: 'No PDF files were uploaded' });
        return;
      }

      const results: Array<{
        fileName: string;
        success: boolean;
        document?: unknown;
        error?: string;
      }> = [];

      try {
        for (const file of files) {
          try {
            const validation = await validateUploadedPdf(file, maxFileSizeBytes);
            if (!validation.valid) {
              results.push({
                fileName: path.basename(file.originalname),
                success: false,
                error: validation.reason,
              });
              continue;
            }

            const doc = await documentService.uploadAndIngest({
              userId: req.user!.id,
              originalName: path.basename(file.originalname),
              safeName: validation.safeName,
              filePath: file.path,
              fileSize: file.size,
              mimeType: 'application/pdf',
              checksum: validation.checksum,
            });

            results.push({
              fileName: path.basename(file.originalname),
              success: true,
              document: doc,
            });
          } catch (err) {
            results.push({
              fileName: path.basename(file.originalname),
              success: false,
              error: err instanceof Error ? err.message : 'Failed to process document',
            });
          } finally {
            await removeTempFile(file.path);
          }
        }

        const anySucceeded = results.some((r) => r.success);
        res.status(anySucceeded ? 201 : 400).json({ results });
      } finally {
        await Promise.all(files.map((f) => removeTempFile(f.path)));
      }
    },
  );

  router.post(
    '/:id/replace',
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
      const file = req.file;
      try {
        const idResult = UuidParamSchema.safeParse(req.params.id);
        if (!idResult.success) {
          res.status(400).json({ error: 'Invalid document ID' });
          return;
        }
        if (!file) {
          res.status(400).json({ error: 'No replacement PDF file was uploaded' });
          return;
        }

        const validation = await validateUploadedPdf(file, maxFileSizeBytes);
        if (!validation.valid) {
          res.status(400).json({ error: validation.reason });
          return;
        }

        const updated = await documentService.replaceDocument(idResult.data, {
          userId: req.user!.id,
          originalName: path.basename(file.originalname),
          safeName: validation.safeName,
          filePath: file.path,
          fileSize: file.size,
          mimeType: 'application/pdf',
          checksum: validation.checksum,
        });

        res.json({ document: updated });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to replace document';
        const status = message === 'Document not found' ? 404 : 400;
        res.status(status).json({ error: message });
      } finally {
        await removeTempFile(file?.path);
      }
    },
  );

  router.delete('/:id', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const idResult = UuidParamSchema.safeParse(req.params.id);
      if (!idResult.success) {
        res.status(400).json({ error: 'Invalid document ID' });
        return;
      }

      const deleted = await documentService.deleteDocument(req.user!.id, idResult.data);
      if (!deleted) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }

      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  // Handle Multer upload errors (e.g. file too large)
  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res
          .status(413)
          .json({ error: `File exceeds the ${env.MAX_FILE_SIZE_MB} MB size limit.` });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  });

  return router;
}
