/**
 * DeepSeek Provider
 * Wraps the DeepSeek API (OpenAI-compatible) with circuit breaker + fallback.
 *
 * Environment variables:
 *   DEEPSEEK_API_KEY   – required
 *   DEEPSEEK_BASE_URL  – optional, default https://api.deepseek.com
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

// ─── Model catalogue ────────────────────────────────────────────

const DEEPSEEK_MODELS: ModelDefinition[] = [
  {
    id: 'deepseek-chat',
    name: 'DeepSeek Chat (V3)',
    description: 'General-purpose chat model with function calling support',
    contextLength: 131_072,
    maxOutputTokens: 8_192,
    capabilities: ['chat', 'function_calling', 'json_mode', 'thinking_mode', 'streaming', 'fim'],
    pricing: { cache_hit: 0.028, input: 0.28, output: 0.42 },
  },
  {
    id: 'deepseek-reasoner',
    name: 'DeepSeek Reasoner (V3)',
    description:
      'Advanced reasoning model with chain-of-thought. Transparently routed to chat + thinking mode.',
    contextLength: 131_072,
    maxOutputTokens: 65_536,
    capabilities: ['chat', 'reasoning', 'chain_of_thought', 'json_mode', 'function_calling', 'streaming'],
    pricing: { cache_hit: 0.028, input: 0.28, output: 0.42 },
    // Transparently route to deepseek-chat + thinking enabled
    routesTo: 'deepseek-chat',
  },
];

/** Parameters incompatible with thinking mode */
const THINKING_INCOMPATIBLE = [
  'temperature',
  'top_p',
  'frequency_penalty',
  'presence_penalty',
] as const;

// ─── Provider ───────────────────────────────────────────────────

export class DeepSeekProvider extends BaseProvider {
  readonly id = 'deepseek';
  readonly displayName = 'DeepSeek';
  readonly models = DEEPSEEK_MODELS;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private client: any = null;

  // ── Config validation ────────────────────────────────────────

  validateConfig(): void {
    const key = process.env.DEEPSEEK_API_KEY || getConfig().apiKey;
    if (!key) {
      throw new ConfigError(
        'DeepSeek provider requires DEEPSEEK_API_KEY.\n' +
          'Please set: export DEEPSEEK_API_KEY="your-api-key-here"'
      );
    }
  }

  private getClient(): any {
    if (!this.client) {
      const config = getConfig();
      this.client = new (OpenAI as any)({
        apiKey: config.apiKey,
        baseURL: config.baseUrl,
        timeout: config.requestTimeout,
        maxRetries: config.maxRetries,
      });
    }
    return this.client;
  }

  // ── Pricing ──────────────────────────────────────────────────

  getPricing(modelId: string): ModelPricing {
    const model = this.models.find((m) => m.id === modelId);
    return model?.pricing ?? { cache_hit: 0.028, input: 0.28, output: 0.42 };
  }

  // ── Fallback order ───────────────────────────────────────────

  protected getFallbackOrder(modelId: string): string[] {
    const order: Record<string, string[]> = {
      'deepseek-chat': ['deepseek-reasoner'],
      'deepseek-reasoner': ['deepseek-chat'],
    };
    return order[modelId] ?? [];
  }

  // ── Connection test ──────────────────────────────────────────

  async testConnection(): Promise<boolean> {
    try {
      const response = await this.executeCompletion({
        model: 'deepseek-chat',
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 10,
      });
      return !!response.content;
    } catch {
      return false;
    }
  }

  // ── Internal completion ──────────────────────────────────────

  protected async executeCompletion(
    params: CompletionParams
  ): Promise<CompletionResponse> {
    const requestParams = this.buildRequestParams(params, false);
    try {
      const raw = await this.getClient().chat.completions.create(
        requestParams as any
      );
      return this.parseResponse(raw as unknown as RawResponse);
    } catch (err) {
      throw this.wrapError(err);
    }
  }

  protected async executeStreamingCompletion(
    params: CompletionParams
  ): Promise<CompletionResponse> {
    const requestParams = this.buildRequestParams(params, true);
    try {
      const stream = await this.getClient().chat.completions.create(
        requestParams as any
      );
      return await this.consumeStream(params.model, stream as AsyncIterable<StreamChunk>);
    } catch (err) {
      throw this.wrapError(err);
    }
  }

  // ── Request builder ──────────────────────────────────────────

  private buildRequestParams(
    params: CompletionParams,
    stream: boolean
  ): Record<string, unknown> {
    // deepseek-reasoner → deepseek-chat + thinking
    let effectiveModel = params.model;
    let effectiveThinking = params.thinking;

    if (params.model === 'deepseek-reasoner') {
      effectiveModel = 'deepseek-chat';
      effectiveThinking = { type: 'enabled' };
      console.error('[LLM MCP] DeepSeek: routing reasoner → chat + thinking');
    }

    const isThinking = effectiveThinking?.type === 'enabled';

    if (isThinking) {
      const filtered = THINKING_INCOMPATIBLE.filter(
        (k) => params[k as keyof CompletionParams] !== undefined
      );
      if (filtered.length) {
        console.error(
          `[LLM MCP] DeepSeek: thinking mode active, ignoring: ${filtered.join(', ')}`
        );
      }
    }

    const req: Record<string, unknown> = {
      model: effectiveModel,
      messages: params.messages,
      temperature: isThinking ? undefined : (params.temperature ?? 1.0),
      max_tokens: params.max_tokens,
      top_p: isThinking ? undefined : params.top_p,
      frequency_penalty: isThinking ? undefined : params.frequency_penalty,
      presence_penalty: isThinking ? undefined : params.presence_penalty,
      stop: params.stop,
      stream,
    };

    if (isThinking) req.thinking = effectiveThinking;
    if (params.response_format) req.response_format = params.response_format;
    if (params.tools?.length) req.tools = params.tools;
    if (params.tool_choice !== undefined) req.tool_choice = params.tool_choice;

    return req;
  }

  // ── Response parser ──────────────────────────────────────────

  private parseResponse(raw: RawResponse): CompletionResponse {
    const choice = raw.choices[0];
    if (!choice) throw new ApiError('No choices in DeepSeek response');

    const reasoning_content =
      typeof (choice.message as { reasoning_content?: string }).reasoning_content === 'string'
        ? (choice.message as { reasoning_content: string }).reasoning_content
        : undefined;

    const tool_calls: ToolCall[] | undefined = choice.message.tool_calls?.map((tc) => ({
      id: tc.id,
      type: 'function' as const,
      function: { name: tc.function.name, arguments: tc.function.arguments },
    }));

    return {
      content: choice.message.content || '',
      reasoning_content,
      model: raw.model,
      usage: {
        prompt_tokens: raw.usage?.prompt_tokens ?? 0,
        completion_tokens: raw.usage?.completion_tokens ?? 0,
        total_tokens: raw.usage?.total_tokens ?? 0,
        prompt_cache_hit_tokens: raw.usage?.prompt_cache_hit_tokens,
        prompt_cache_miss_tokens: raw.usage?.prompt_cache_miss_tokens,
      },
      finish_reason: choice.finish_reason || 'stop',
      tool_calls: tool_calls?.length ? tool_calls : undefined,
    };
  }

  // ── Stream consumer ──────────────────────────────────────────

  private async consumeStream(
    requestedModel: string,
    stream: AsyncIterable<StreamChunk>
  ): Promise<CompletionResponse> {
    let content = '';
    let reasoningContent = '';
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
      if (
        choice.delta &&
        typeof (choice.delta as { reasoning_content?: string }).reasoning_content === 'string'
      ) {
        reasoningContent += (choice.delta as { reasoning_content: string }).reasoning_content;
      }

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
          prompt_cache_hit_tokens: chunk.usage.prompt_cache_hit_tokens,
          prompt_cache_miss_tokens: chunk.usage.prompt_cache_miss_tokens,
        };
      }
    }

    const tool_calls =
      toolCallsMap.size > 0
        ? [...toolCallsMap.entries()]
            .sort(([a], [b]) => a - b)
            .map(([, tc]) => tc)
        : undefined;

    return {
      content,
      reasoning_content: reasoningContent || undefined,
      model: modelName,
      usage,
      finish_reason: finishReason,
      tool_calls,
    };
  }

  // ── Error wrapper ─────────────────────────────────────────────

  private wrapError(err: unknown): Error {
    if (err instanceof ApiError) return err;
    const msg = err instanceof Error ? err.message : String(err);
    const cause = err instanceof Error ? err : undefined;
    return new ApiError(`DeepSeek API error: ${msg}`, { cause });
  }
}

// ─── Internal raw-response types ────────────────────────────────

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
      reasoning_content?: string;
    };
    finish_reason: string;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    prompt_cache_hit_tokens?: number;
    prompt_cache_miss_tokens?: number;
  };
}

interface StreamChunk {
  model?: string;
  choices: Array<{
    delta: {
      content?: string;
      reasoning_content?: string;
      tool_calls?: Array<{
        index: number;
        id?: string;
        type?: 'function';
        function?: { name?: string; arguments?: string };
      }>;
    };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    prompt_cache_hit_tokens?: number;
    prompt_cache_miss_tokens?: number;
  };
}
