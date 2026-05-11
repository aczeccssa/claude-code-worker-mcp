/**
 * Provider Abstraction Types
 * Core interfaces and types for the multi-provider LLM system
 */

// ─── Model Definition ──────────────────────────────────────────

/**
 * Capability flags a model may support
 */
export type ModelCapability =
  | 'chat'
  | 'reasoning'
  | 'chain_of_thought'
  | 'function_calling'
  | 'json_mode'
  | 'thinking_mode'
  | 'streaming'
  | 'multimodal'
  | 'fim';

/**
 * Pricing per 1M tokens (USD)
 */
export interface ModelPricing {
  /** Cached / prompt-cache-hit input tokens */
  cache_hit?: number;
  /** Regular / cache-miss input tokens */
  input: number;
  /** Output tokens */
  output: number;
}

/**
 * Static definition of a model offered by a provider
 */
export interface ModelDefinition {
  /** Model identifier sent to the API (e.g. "gpt-4o") */
  id: string;
  /** Human-readable name */
  name: string;
  /** Short description */
  description: string;
  /** Maximum context window (tokens) */
  contextLength: number;
  /** Maximum output tokens */
  maxOutputTokens: number;
  /** Supported capabilities */
  capabilities: ModelCapability[];
  /** Pricing per 1M tokens */
  pricing: ModelPricing;
  /**
   * Optional: internal model to route to (e.g. deepseek-reasoner → deepseek-chat+thinking).
   * When set, the provider should transparently use `routesTo` as the actual API model.
   */
  routesTo?: string;
}

// ─── Request / Response ────────────────────────────────────────

export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface TextContentPart {
  type: 'text';
  text: string;
}

export interface ImageContentPart {
  type: 'image_url';
  image_url: { url: string; detail?: 'auto' | 'low' | 'high' };
}

export type ContentPart = TextContentPart | ImageContentPart;

export interface ChatMessage {
  role: MessageRole;
  content: string | ContentPart[];
  tool_call_id?: string;
  tool_calls?: ToolCall[];
}

export interface FunctionDefinition {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
  strict?: boolean;
}

export interface ToolDefinition {
  type: 'function';
  function: FunctionDefinition;
}

export type ToolChoice =
  | 'auto'
  | 'none'
  | 'required'
  | { type: 'function'; function: { name: string } };

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

/**
 * Unified completion request — provider-agnostic
 */
export interface CompletionParams {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  frequency_penalty?: number;
  presence_penalty?: number;
  stop?: string | string[];
  tools?: ToolDefinition[];
  tool_choice?: ToolChoice;
  /** Provider-specific: enable chain-of-thought / thinking */
  thinking?: { type: 'enabled' | 'disabled' };
  /** Provider-specific: force JSON output */
  response_format?: { type: 'json_object' };
  stream?: boolean;
}

/**
 * Token usage from a completion response
 */
export interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  /** Cache-aware fields (DeepSeek, OpenAI) */
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
}

/**
 * Unified completion response — provider-agnostic
 */
export interface CompletionResponse {
  /** Main text content */
  content: string;
  /** Chain-of-thought / reasoning content (if supported) */
  reasoning_content?: string;
  /** Actual model string returned by the API */
  model: string;
  usage: TokenUsage;
  finish_reason: string;
  tool_calls?: ToolCall[];
  /** Set when fallback was used */
  fallback?: FallbackInfo;
}

export interface FallbackInfo {
  originalModel: string;
  fallbackModel: string;
  reason: string;
}

// ─── Provider Interface ────────────────────────────────────────

/**
 * Every LLM provider must implement this interface.
 */
export interface IModelProvider {
  /** Unique identifier (e.g. "deepseek", "openai", "anthropic", "groq") */
  readonly id: string;
  /** Human-readable display name */
  readonly displayName: string;
  /** List of models this provider offers */
  readonly models: ModelDefinition[];

  /**
   * Validate that the provider is correctly configured.
   * Throws ConfigError if required environment variables are missing.
   */
  validateConfig(): void;

  /**
   * Non-streaming chat completion
   */
  createCompletion(params: CompletionParams): Promise<CompletionResponse>;

  /**
   * Streaming chat completion (buffered — returns full response after stream ends)
   */
  createStreamingCompletion(params: CompletionParams): Promise<CompletionResponse>;

  /**
   * Quick connectivity / auth check. Returns true if OK, false otherwise.
   */
  testConnection(): Promise<boolean>;

  /**
   * Get pricing for a specific model id.
   * Falls back to a sensible default if the model is unknown.
   */
  getPricing(modelId: string): ModelPricing;
}
