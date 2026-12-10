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
    return msg.includes('timeout') || msg.includes('econnreset') || msg.includes('rate limit');
  }
  return false;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  private readonly client: OpenAI;

  constructor(
    apiKey: string = env.OPENAI_API_KEY,
    model: string = env.OPENAI_EMBEDDING_MODEL,
    dimensions: number = env.OPENAI_EMBEDDING_DIMENSIONS,
  ) {
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY is not configured');
    }
    this.client = new OpenAI({ apiKey, timeout: 30_000 });
    this.model = model;
    this.dimensions = dimensions;
  }

  async embedTexts(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];

    // Deduplicate identical strings within the call to avoid redundant API usage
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
      const vectors = await this.embedBatchWithRetry(batch);

      for (let i = 0; i < vectors.length; i++) {
        const vector = vectors[i]!;
        if (vector.length !== this.dimensions) {
          throw new Error(
            `Embedding dimension mismatch: expected ${this.dimensions}, received ${vector.length}`,
          );
        }
        uniqueEmbeddings[start + i] = vector;
      }
    }

    return mapping.map((idx) => uniqueEmbeddings[idx]!);
  }

  private async embedBatchWithRetry(batch: string[]): Promise<number[][]> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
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
      } catch (err) {
        lastError = err;
        if (attempt < MAX_RETRIES && isTransientError(err)) {
          const jitter = Math.floor(Math.random() * 200);
          const delay = BASE_DELAY_MS * Math.pow(2, attempt) + jitter;
          await sleep(delay);
          continue;
        }
        throw err;
      }
    }

    throw lastError;
  }
}
