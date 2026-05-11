/**
 * Anthropic Provider
 * Supports Claude 3.5, Claude 3, and future Claude models via the Messages API.
 * Uses the OpenAI-compatible endpoint so we only need the `openai` SDK.
 *
 * Environment variables:
 *   ANTHROPIC_API_KEY   – required
 *   ANTHROPIC_BASE_URL  – optional override (default https://api.anthropic.com/v1)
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

const ANTHROPIC_MODELS: ModelDefinition[] = [
  {
    id: 'claude-opus-4-5',
    name: 'Claude Opus 4.5',
    description: 'Most intelligent Claude model for highly complex tasks',
    contextLength: 200_000,
    maxOutputTokens: 32_000,
    capabilities: ['chat', 'reasoning', 'function_calling', 'json_mode', 'streaming', 'multimodal'],
    pricing: { cache_hit: 1.5, input: 15.0, output: 75.0 },
  },
  {
    id: 'claude-sonnet-4-5',
    name: 'Claude Sonnet 4.5',
    description: 'High intelligence with speed and efficiency balance',
    contextLength: 200_000,
    maxOutputTokens: 16_000,
    capabilities: ['chat', 'function_calling', 'json_mode', 'streaming', 'multimodal'],
    pricing: { cache_hit: 0.3, input: 3.0, output: 15.0 },
  },
  {
    id: 'claude-haiku-3-5',
    name: 'Claude Haiku 3.5',
    description: 'Fast and compact model for near-instant responsiveness',
    contextLength: 200_000,
    maxOutputTokens: 8_096,
    capabilities: ['chat', 'function_calling', 'json_mode', 'streaming', 'multimodal'],
    pricing: { cache_hit: 0.08, input: 0.8, output: 4.0 },
  },
  {
    id: 'claude-3-5-sonnet-20241022',
    name: 'Claude 3.5 Sonnet (Oct 2024)',
    description: 'Strongest Claude 3.5 model for complex tasks',
    contextLength: 200_000,
    maxOutputTokens: 8_096,
    capabilities: ['chat', 'function_calling', 'json_mode', 'streaming', 'multimodal'],
    pricing: { cache_hit: 0.3, input: 3.0, output: 15.0 },
  },
  {
    id: 'claude-3-5-haiku-20241022',
    name: 'Claude 3.5 Haiku (Oct 2024)',
    description: 'Fastest Claude 3.5 model',
    contextLength: 200_000,
    maxOutputTokens: 8_096,
    capabilities: ['chat', 'function_calling', 'json_mode', 'streaming', 'multimodal'],
    pricing: { cache_hit: 0.08, input: 0.8, output: 4.0 },
  },
];

const ANTHROPIC_BASE_URL = 'https://api.anthropic.com/v1';

// ─── Provider ────────────────────────────────────────────────────

export class AnthropicProvider extends BaseProvider {
  readonly id = 'anthropic';
  readonly displayName = 'Anthropic';
  readonly models = ANTHROPIC_MODELS;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private client: any = null;

  // ── Config validation ─────────────────────────────────────────

  validateConfig(): void {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) {
      throw new ConfigError(
        'Anthropic provider requires ANTHROPIC_API_KEY.\n' +
          'Please set: export ANTHROPIC_API_KEY="sk-ant-..."'
      );
    }
  }

  private getClient(): any {
    if (!this.client) {
      const config = getConfig();
      // Anthropic exposes an OpenAI-compatible endpoint
      this.client = new (OpenAI as any)({
        apiKey: process.env.ANTHROPIC_API_KEY!,
        baseURL: process.env.ANTHROPIC_BASE_URL || ANTHROPIC_BASE_URL,
        defaultHeaders: {
          'anthropic-version': '2023-06-01',
          'anthropic-beta': 'messages-2023-12-15',
        },
        timeout: config.requestTimeout,
        maxRetries: config.maxRetries,
      });
    }
    return this.client;
  }

  // ── Pricing ───────────────────────────────────────────────────

  getPricing(modelId: string): ModelPricing {
    const model = this.models.find((m) => m.id === modelId);
    return model?.pricing ?? { cache_hit: 0.3, input: 3.0, output: 15.0 };
  }

  // ── Fallback order ────────────────────────────────────────────

  protected getFallbackOrder(modelId: string): string[] {
    const order: Record<string, string[]> = {
      'claude-opus-4-5': ['claude-sonnet-4-5'],
      'claude-3-5-sonnet-20241022': ['claude-3-5-haiku-20241022'],
      'claude-sonnet-4-5': ['claude-haiku-3-5'],
    };
    return order[modelId] ?? [];
  }

  // ── Connection test ───────────────────────────────────────────

  async testConnection(): Promise<boolean> {
    try {
      const resp = await this.executeCompletion({
        model: 'claude-haiku-3-5',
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
      max_tokens: params.max_tokens ?? 4096,
      temperature: params.temperature ?? 1.0,
      stream,
    };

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
    if (!choice) throw new ApiError('No choices in Anthropic response');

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
        prompt_cache_hit_tokens: raw.usage?.cache_read_input_tokens,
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
    return new ApiError(`Anthropic API error: ${msg}`, { cause });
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
    cache_read_input_tokens?: number;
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
