/**
 * OpenAI Provider
 * Supports GPT-4o, GPT-4o-mini, o1, o3-mini, and any OpenAI-compatible model.
 *
 * Environment variables:
 *   OPENAI_API_KEY   – required
 *   OPENAI_BASE_URL  – optional override (e.g. Azure, local proxy)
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

const OPENAI_MODELS: ModelDefinition[] = [
  {
    id: 'gpt-4o',
    name: 'GPT-4o',
    description: 'Most capable GPT-4 model optimised for speed and intelligence',
    contextLength: 128_000,
    maxOutputTokens: 16_384,
    capabilities: ['chat', 'function_calling', 'json_mode', 'streaming', 'multimodal'],
    pricing: { cache_hit: 1.25, input: 2.5, output: 10.0 },
  },
  {
    id: 'gpt-4o-mini',
    name: 'GPT-4o Mini',
    description: 'Affordable and intelligent small model for fast, lightweight tasks',
    contextLength: 128_000,
    maxOutputTokens: 16_384,
    capabilities: ['chat', 'function_calling', 'json_mode', 'streaming', 'multimodal'],
    pricing: { cache_hit: 0.075, input: 0.15, output: 0.6 },
  },
  {
    id: 'o1',
    name: 'OpenAI o1',
    description: 'Advanced reasoning model with chain-of-thought',
    contextLength: 200_000,
    maxOutputTokens: 100_000,
    capabilities: ['chat', 'reasoning', 'chain_of_thought', 'function_calling'],
    pricing: { cache_hit: 7.5, input: 15.0, output: 60.0 },
  },
  {
    id: 'o3-mini',
    name: 'OpenAI o3-mini',
    description: 'Small reasoning model — fast and cost-efficient',
    contextLength: 200_000,
    maxOutputTokens: 100_000,
    capabilities: ['chat', 'reasoning', 'chain_of_thought', 'function_calling', 'streaming'],
    pricing: { cache_hit: 0.55, input: 1.1, output: 4.4 },
  },
  {
    id: 'gpt-4-turbo',
    name: 'GPT-4 Turbo',
    description: 'Legacy GPT-4 with vision and large context',
    contextLength: 128_000,
    maxOutputTokens: 4_096,
    capabilities: ['chat', 'function_calling', 'json_mode', 'streaming', 'multimodal'],
    pricing: { input: 10.0, output: 30.0 },
  },
];

// ─── Provider ────────────────────────────────────────────────────

export class OpenAIProvider extends BaseProvider {
  readonly id = 'openai';
  readonly displayName = 'OpenAI';
  readonly models = OPENAI_MODELS;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private client: any = null;

  // ── Config validation ─────────────────────────────────────────

  validateConfig(): void {
    const key = process.env.OPENAI_API_KEY;
    if (!key) {
      throw new ConfigError(
        'OpenAI provider requires OPENAI_API_KEY.\n' +
          'Please set: export OPENAI_API_KEY="sk-..."'
      );
    }
  }

  private getClient(): any {
    if (!this.client) {
      const config = getConfig();
      this.client = new (OpenAI as any)({
        apiKey: process.env.OPENAI_API_KEY!,
        baseURL: process.env.OPENAI_BASE_URL || undefined,
        timeout: config.requestTimeout,
        maxRetries: config.maxRetries,
      });
    }
    return this.client;
  }

  // ── Pricing ───────────────────────────────────────────────────

  getPricing(modelId: string): ModelPricing {
    const model = this.models.find((m) => m.id === modelId);
    // Fallback for unknown/custom OpenAI-compatible models
    return model?.pricing ?? { input: 2.5, output: 10.0 };
  }

  // ── Fallback order ────────────────────────────────────────────

  protected getFallbackOrder(modelId: string): string[] {
    const order: Record<string, string[]> = {
      'gpt-4o': ['gpt-4o-mini'],
      'o1': ['o3-mini'],
      'o3-mini': ['gpt-4o-mini'],
    };
    return order[modelId] ?? [];
  }

  // ── Connection test ───────────────────────────────────────────

  async testConnection(): Promise<boolean> {
    try {
      const resp = await this.executeCompletion({
        model: 'gpt-4o-mini',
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
      stream,
    };

    // o1/o3 models don't support some sampling params
    const isReasoningModel = params.model.startsWith('o1') || params.model.startsWith('o3');

    if (!isReasoningModel) {
      req.temperature = params.temperature ?? 1.0;
      req.top_p = params.top_p;
      req.frequency_penalty = params.frequency_penalty;
      req.presence_penalty = params.presence_penalty;
    }

    if (params.max_tokens) req.max_tokens = params.max_tokens;
    if (params.stop) req.stop = params.stop;
    if (params.response_format) req.response_format = params.response_format;
    if (params.tools?.length) req.tools = params.tools;
    if (params.tool_choice !== undefined) req.tool_choice = params.tool_choice;

    return req;
  }

  // ── Response parser ───────────────────────────────────────────

  private parseResponse(raw: RawResponse): CompletionResponse {
    const choice = raw.choices[0];
    if (!choice) throw new ApiError('No choices in OpenAI response');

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
        prompt_cache_hit_tokens: raw.usage?.prompt_tokens_details?.cached_tokens,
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
    return new ApiError(`OpenAI API error: ${msg}`, { cause });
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
    prompt_tokens_details?: { cached_tokens?: number };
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
