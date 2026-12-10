import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load root .env if present (monorepo root is 4 levels up from src/config/env.ts)
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

const optionalPositiveInt = (fallback: number) =>
  z.preprocess(
    (val) => (val === '' || val === undefined ? fallback : val),
    z.coerce.number().int().positive(),
  );

const optionalNonNegativeInt = (fallback: number) =>
  z.preprocess(
    (val) => (val === '' || val === undefined ? fallback : val),
    z.coerce.number().int().nonnegative(),
  );

const optionalPositiveNumber = (fallback: number) =>
  z.preprocess(
    (val) => (val === '' || val === undefined ? fallback : val),
    z.coerce.number().positive(),
  );

const optionalThreshold = (fallback: number) =>
  z.preprocess(
    (val) => (val === '' || val === undefined ? fallback : val),
    z.coerce.number().min(0).max(1),
  );

const EnvSchema = z.object({
  PORT: optionalPositiveInt(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),

  SUPABASE_URL: z.string().default(''),
  SUPABASE_ANON_KEY: z.string().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(''),
  SUPABASE_STORAGE_BUCKET: z.string().default('documents'),

  AI_PROVIDER: z.enum(['gemini', 'openai']).default('gemini'),
  EMBEDDING_DIMENSIONS: optionalPositiveInt(1536),

  GEMINI_API_KEY: z.string().default(''),
  GEMINI_EMBEDDING_MODEL: z.string().default('gemini-embedding-001'),
  GEMINI_CHAT_MODEL: z.string().default('gemini-3.5-flash-lite'),

  OPENAI_API_KEY: z.string().default(''),
  OPENAI_EMBEDDING_MODEL: z.string().default('text-embedding-3-small'),
  OPENAI_CHAT_MODEL: z.string().default('gpt-4o-mini'),

  MAX_FILE_SIZE_MB: optionalPositiveNumber(20),
  CHUNK_TARGET_TOKENS: optionalPositiveInt(800),
  CHUNK_OVERLAP_TOKENS: optionalNonNegativeInt(120),
  RAG_TOP_K: optionalPositiveInt(6),
  RAG_SIMILARITY_THRESHOLD: optionalThreshold(0.32),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export const env: AppEnv = EnvSchema.parse(process.env);

export function getServiceStatus() {
  return {
    supabaseConfigured: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY),
    aiProvider: env.AI_PROVIDER,
    aiConfigured:
      env.AI_PROVIDER === 'gemini' ? Boolean(env.GEMINI_API_KEY) : Boolean(env.OPENAI_API_KEY),
  };
}
