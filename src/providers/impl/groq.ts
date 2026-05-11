/**
 * Groq Provider
 * OpenAI-compatible endpoint — extremely fast inference.
 *
 * Environment variables:
 *   GROQ_API_KEY   – required
 *   GROQ_BASE_URL  – optional override (default https://api.groq.com/openai/v1)
 */

import OpenAI from 'openai';
import { ConfigError, ApiError } from '../../errors.js';
import { getConfig } from '../../config.js';
import { BaseProvider } from '../base.js';
import type {
  ModelDefinition,
  ModelPricing,
  CompletionParams,
  CompletionResponse,
  ToolCall,
} from '../types.js';

// ─── Model catalogue ─────────────────────────────────────────────

const GROQ_MODELS: ModelDefinition[] = [
  {
    id: 'llama-3.3-70b-versatile',
    name: 'Llama 3.3 70B Versatile',
    description: 'Meta Llama 3.3 70B — versatile, high-capability open model',
    contextLength: 128_000,
    maxOutputTokens: 32_768,
    capabilities: ['chat', 'function_calling', 'json_mode', 'streaming'],
    pricing: { input: 0.59, output: 0.79 },
  },
  {
    id: 'llama-3.1-8b-instant',
    name: 'Llama 3.1 8B Instant',
    description: 'Ultra-fast Llama 3.1 8B for latency-sensitive tasks',
    contextLength: 128_000,
    maxOutputTokens: 8_192,
    capabilities: ['chat', 'function_calling', 'json_mode', 'streaming'],
    pricing: { input: 0.05, output: 0.08 },
  },
  {
    id: 'mixtral-8x7b-32768',
    name: 'Mixtral 8x7B',
    description: 'Mixture-of-Experts model with large context window',
    contextLength: 32_768,
    maxOutputTokens: 32_768,
    capabilities: ['chat', 'function_calling', 'json_mode', 'streaming'],
    pricing: { input: 0.24, output: 0.24 },
  },
  {
    id: 'gemma2-9b-it',
    name: 'Gemma 2 9B IT',
    description: "Google's Gemma 2 9B instruction-tuned model",
    contextLength: 8_192,
    maxOutputTokens: 8_192,
    capabilities: ['chat', 'streaming'],
    pricing: { input: 0.2, output: 0.2 },
  },
  {
    id: 'deepseek-r1-distill-llama-70b',
    name: 'DeepSeek R1 Distill Llama 70B',
    description: 'DeepSeek R1 reasoning model distilled into Llama 70B',
    contextLength: 128_000,
    maxOutputTokens: 16_000,
    capabilities: ['chat', 'reasoning', 'chain_of_thought', 'streaming'],
    pricing: { input: 0.75, output: 0.99 },
  },
];

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

// ─── Provider ────────────────────────────────────────────────────

export class GroqProvider extends BaseProvider {
  readonly id = 'groq';
  readonly displayName = 'Groq';
  readonly models = GROQ_MODELS;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private client: any = null;

  // ── Config validation ─────────────────────────────────────────

  validateConfig(): void {
    const key = process.env.GROQ_API_KEY;
    if (!key) {
      throw new ConfigError(
        'Groq provider requires GROQ_API_KEY.\n' +
          'Please set: export GROQ_API_KEY="gsk_..."'
      );
    }
  }

  private getClient(): any {
    if (!this.client) {
      const config = getConfig();
      this.client = new (OpenAI as any)({
        apiKey: process.env.GROQ_API_KEY!,
        baseURL: process.env.GROQ_BASE_URL || GROQ_BASE_URL,
        timeout: config.requestTimeout,
        maxRetries: config.maxRetries,
      });
    }
    return this.client;
  }

  // ── Pricing ───────────────────────────────────────────────────

  getPricing(modelId: string): ModelPricing {
    const model = this.models.find((m) => m.id === modelId);
    return model?.pricing ?? { input: 0.59, output: 0.79 };
  }

  // ── Fallback order ────────────────────────────────────────────

  protected getFallbackOrder(modelId: string): string[] {
    const order: Record<string, string[]> = {
      'llama-3.3-70b-versatile': ['llama-3.1-8b-instant'],
      'mixtral-8x7b-32768': ['llama-3.1-8b-instant'],
    };
    return order[modelId] ?? [];
  }

  // ── Connection test ───────────────────────────────────────────

  async testConnection(): Promise<boolean> {
    try {
      const resp = await this.executeCompletion({
        model: 'llama-3.1-8b-instant',
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 5,
      });
      return !!resp.content;
    } catch {
      return false;
    }
  }

  // ── Internal completion ───────────────────────────────────────

  protected async executeCompletion(
    params: CompletionParams
  ): Promise<CompletionResponse> {
    try {
      const req = this.buildRequestParams(params, false);
      const raw = await this.getClient().chat.completions.create(
        req as unknown as OpenAI.ChatCompletionCreateParams
      );
      return this.parseResponse(raw as unknown as RawResponse);
    } catch (err) {
      throw this.wrapError(err);
    }
  }

  protected async executeStreamingCompletion(
    params: CompletionParams
  ): Promise<CompletionResponse> {
    try {
      const req = this.buildRequestParams(params, true);
      const stream = await this.getClient().chat.completions.create(
        req as unknown as OpenAI.ChatCompletionCreateParams
      );
      return await this.consumeStream(params.model, stream as AsyncIterable<StreamChunk>);
    } catch (err) {
      throw this.wrapError(err);
    }
  }

  // ── Request builder ───────────────────────────────────────────

  private buildRequestParams(
    params: CompletionParams,
    stream: boolean
  ): Record<string, unknown> {
    const req: Record<string, unknown> = {
      model: params.model,
      messages: params.messages,
      temperature: params.temperature ?? 1.0,
      stream,
    };

    if (params.max_tokens) req.max_tokens = params.max_tokens;
    if (params.top_p !== undefined) req.top_p = params.top_p;
    if (params.stop) req.stop = params.stop;
    if (params.response_format) req.response_format = params.response_format;
    if (params.tools?.length) req.tools = params.tools;
    if (params.tool_choice !== undefined) req.tool_choice = params.tool_choice;

    return req;
  }

  // ── Response parser ───────────────────────────────────────────

  private parseResponse(raw: RawResponse): CompletionResponse {
    const choice = raw.choices[0];
    if (!choice) throw new ApiError('No choices in Groq response');

    const tool_calls: ToolCall[] | undefined = choice.message.tool_calls?.map((tc) => ({
      id: tc.id,
      type: 'function' as const,
      function: { name: tc.function.name, arguments: tc.function.arguments },
    }));

    return {
      content: choice.message.content || '',
      model: raw.model,
      usage: {
        prompt_tokens: raw.usage?.prompt_tokens ?? 0,
        completion_tokens: raw.usage?.completion_tokens ?? 0,
        total_tokens: raw.usage?.total_tokens ?? 0,
      },
      finish_reason: choice.finish_reason || 'stop',
      tool_calls: tool_calls?.length ? tool_calls : undefined,
    };
  }

  // ── Stream consumer ───────────────────────────────────────────

  private async consumeStream(
    requestedModel: string,
    stream: AsyncIterable<StreamChunk>
  ): Promise<CompletionResponse> {
    let content = '';
    let modelName = requestedModel;
    let finishReason = 'stop';
    let usage: CompletionResponse['usage'] = {
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
    };

    const toolCallsMap = new Map<
      number,
      { id: string; type: 'function'; function: { name: string; arguments: string } }
    >();

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      if (!choice) continue;

      if (choice.delta?.content) content += choice.delta.content;

      if (choice.delta?.tool_calls) {
        for (const tc of choice.delta.tool_calls) {
          const existing = toolCallsMap.get(tc.index);
          if (existing) {
            if (tc.function?.name) existing.function.name += tc.function.name;
            if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
          } else {
            toolCallsMap.set(tc.index, {
              id: tc.id || '',
              type: 'function',
              function: { name: tc.function?.name || '', arguments: tc.function?.arguments || '' },
            });
          }
        }
      }

      if (choice.finish_reason) finishReason = choice.finish_reason;
      if (chunk.model) modelName = chunk.model;
      if (chunk.usage) {
        usage = {
          prompt_tokens: chunk.usage.prompt_tokens,
          completion_tokens: chunk.usage.completion_tokens,
          total_tokens: chunk.usage.total_tokens,
        };
      }
    }

    return {
      content,
      model: modelName,
      usage,
      finish_reason: finishReason,
      tool_calls:
        toolCallsMap.size > 0
          ? [...toolCallsMap.entries()].sort(([a], [b]) => a - b).map(([, tc]) => tc)
          : undefined,
    };
  }

  // ── Error wrapper ─────────────────────────────────────────────

  private wrapError(err: unknown): Error {
    if (err instanceof ApiError) return err;
    const msg = err instanceof Error ? err.message : String(err);
    const cause = err instanceof Error ? err : undefined;
    return new ApiError(`Groq API error: ${msg}`, { cause });
  }
}

// ─── Internal raw-response types ─────────────────────────────────

interface RawResponse {
  model: string;
  choices: Array<{
    message: {
      content: string | null;
      role: string;
      tool_calls?: Array<{
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }>;
    };
    finish_reason: string;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

interface StreamChunk {
  model?: string;
  choices: Array<{
    delta: {
      content?: string;
      tool_calls?: Array<{
        index: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}
