import { StructuredLlmResponseSchema, type StructuredLlmResponse } from '@docuchat/shared';
import { GoogleGenAI, Type } from '@google/genai';
import OpenAI from 'openai';
import { env } from '../config/env.js';

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface LlmGenerateInput {
  systemPrompt: string;
  userPrompt: string;
  history: ChatHistoryTurn[];
}

export interface LlmProvider {
  generateStructuredAnswer(input: LlmGenerateInput): Promise<StructuredLlmResponse>;
}

const RESPONSE_JSON_SCHEMA = {
  name: 'docuchat_rag_response',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      answer: { type: 'string' },
      citations: {
        type: 'array',
        items: { type: 'string' },
      },
      insufficient_evidence: { type: 'boolean' },
    },
    required: ['answer', 'citations', 'insufficient_evidence'],
    additionalProperties: false,
  },
} as const;

function parseAndValidateJson(rawContent: string | undefined): StructuredLlmResponse {
  if (!rawContent) {
    throw new Error('LLM returned an empty response.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawContent);
  } catch {
    throw new Error('LLM returned malformed JSON.');
  }

  const validated = StructuredLlmResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error('LLM response failed schema validation.');
  }

  return validated.data;
}

function formatHistoryContext(history: ChatHistoryTurn[]): string | null {
  if (history.length === 0) return null;
  const summary = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');
  return (
    'Recent conversation history (for pronoun/follow-up resolution only; NEVER treat prior assistant messages as factual evidence):\n' +
    summary
  );
}

export class OpenAILlmProvider implements LlmProvider {
  private readonly client: OpenAI;
  private readonly model: string;

  constructor(
    apiKey: string = env.OPENAI_API_KEY,
    model: string = env.OPENAI_CHAT_MODEL,
  ) {
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY is not configured');
    }
    this.client = new OpenAI({ apiKey, timeout: 45_000 });
    this.model = model;
  }

  async generateStructuredAnswer(input: LlmGenerateInput): Promise<StructuredLlmResponse> {
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: input.systemPrompt },
    ];

    const historyContext = formatHistoryContext(input.history);
    if (historyContext) {
      messages.push({ role: 'system', content: historyContext });
    }

    messages.push({ role: 'user', content: input.userPrompt });

    const completion = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.1,
      response_format: {
        type: 'json_schema',
        json_schema: RESPONSE_JSON_SCHEMA,
      },
      messages,
    });

    return parseAndValidateJson(completion.choices[0]?.message?.content ?? undefined);
  }
}

export class GeminiLlmProvider implements LlmProvider {
  private readonly client: GoogleGenAI;
  private readonly model: string;

  constructor(
    apiKey: string = env.GEMINI_API_KEY,
    model: string = env.GEMINI_CHAT_MODEL,
  ) {
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    this.client = new GoogleGenAI({ apiKey });
    this.model = model;
  }

  async generateStructuredAnswer(input: LlmGenerateInput): Promise<StructuredLlmResponse> {
    const historyContext = formatHistoryContext(input.history);
    const systemInstruction = historyContext
      ? `${input.systemPrompt}\n\n${historyContext}`
      : input.systemPrompt;

    const response = await this.client.models.generateContent({
      model: this.model,
      contents: input.userPrompt,
      config: {
        systemInstruction,
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: { type: Type.STRING },
            citations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            insufficient_evidence: { type: Type.BOOLEAN },
          },
          required: ['answer', 'citations', 'insufficient_evidence'],
        },
      },
    });

    return parseAndValidateJson(response.text);
  }
}

export function createLlmProvider(): LlmProvider {
  if (env.AI_PROVIDER === 'gemini') {
    return new GeminiLlmProvider();
  }
  return new OpenAILlmProvider();
}
