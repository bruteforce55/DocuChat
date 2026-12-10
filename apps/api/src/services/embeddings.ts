import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { env } from '../config/env.js';

export interface EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  embedTexts(texts: string[]): Promise<number[][]>;
}

const DEFAULT_BATCH_SIZE = 64;
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 500;

function isTransientError(err: unknown): boolean {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const status = (err as { status?: number }).status;
    if (status === 429 || (typeof status === 'number' && status >= 500)) {
      return true;
    }
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    return (
      msg.includes('timeout') ||
      msg.includes('econnreset') ||
      msg.includes('rate limit') ||
      msg.includes('429') ||
      msg.includes('resource_exhausted')
    );
  }
  return false;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runDeduplicatedBatches(
  texts: string[],
  dimensions: number,
  embedBatch: (batch: string[]) => Promise<number[][]>,
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const uniqueTexts: string[] = [];
  const indexByText = new Map<string, number>();
  const mapping: number[] = [];

  for (const text of texts) {
    let uniqueIdx = indexByText.get(text);
    if (uniqueIdx === undefined) {
      uniqueIdx = uniqueTexts.length;
      uniqueTexts.push(text);
      indexByText.set(text, uniqueIdx);
    }
    mapping.push(uniqueIdx);
  }

  const uniqueEmbeddings: number[][] = new Array(uniqueTexts.length);

  for (let start = 0; start < uniqueTexts.length; start += DEFAULT_BATCH_SIZE) {
    const batch = uniqueTexts.slice(start, start + DEFAULT_BATCH_SIZE);
    let lastError: unknown;
    let vectors: number[][] | null = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        vectors = await embedBatch(batch);
        break;
      } catch (err) {
        lastError = err;
        if (attempt < MAX_RETRIES && isTransientError(err)) {
          const jitter = Math.floor(Math.random() * 200);
          await sleep(BASE_DELAY_MS * Math.pow(2, attempt) + jitter);
          continue;
        }
        throw err;
      }
    }

    if (!vectors) throw lastError;

    for (let i = 0; i < vectors.length; i++) {
      const vector = vectors[i]!;
      if (vector.length !== dimensions) {
        throw new Error(
          `Embedding dimension mismatch: expected ${dimensions}, received ${vector.length}`,
        );
      }
      uniqueEmbeddings[start + i] = vector;
    }
  }

  return mapping.map((idx) => uniqueEmbeddings[idx]!);
}

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  private readonly client: OpenAI;

  constructor(
    apiKey: string = env.OPENAI_API_KEY,
    model: string = env.OPENAI_EMBEDDING_MODEL,
    dimensions: number = env.EMBEDDING_DIMENSIONS,
  ) {
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY is not configured');
    }
    this.client = new OpenAI({ apiKey, timeout: 30_000 });
    this.model = model;
    this.dimensions = dimensions;
  }

  async embedTexts(texts: string[]): Promise<number[][]> {
    return runDeduplicatedBatches(texts, this.dimensions, async (batch) => {
      const response = await this.client.embeddings.create({
        model: this.model,
        input: batch,
        dimensions: this.dimensions,
      });

      const sorted = [...response.data].sort((a, b) => a.index - b.index);
      if (sorted.length !== batch.length) {
        throw new Error(
          `Embedding count mismatch: expected ${batch.length}, received ${sorted.length}`,
        );
      }
      return sorted.map((item) => item.embedding);
    });
  }
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  private readonly client: GoogleGenAI;

  constructor(
    apiKey: string = env.GEMINI_API_KEY,
    model: string = env.GEMINI_EMBEDDING_MODEL,
    dimensions: number = env.EMBEDDING_DIMENSIONS,
  ) {
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    this.client = new GoogleGenAI({ apiKey });
    this.model = model;
    this.dimensions = dimensions;
  }

  async embedTexts(texts: string[]): Promise<number[][]> {
    return runDeduplicatedBatches(texts, this.dimensions, async (batch) => {
      const response = await this.client.models.embedContent({
        model: this.model,
        contents: batch,
        config: {
          outputDimensionality: this.dimensions,
        },
      });

      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== batch.length) {
        throw new Error(
          `Embedding count mismatch: expected ${batch.length}, received ${embeddings.length}`,
        );
      }

      return embeddings.map((item) => {
        if (!item.values) {
          throw new Error('Gemini returned an empty embedding vector.');
        }
        return item.values;
      });
    });
  }
}

export function createEmbeddingProvider(): EmbeddingProvider {
  if (env.AI_PROVIDER === 'gemini') {
    return new GeminiEmbeddingProvider();
  }
  return new OpenAIEmbeddingProvider();
}
