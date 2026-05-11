/**
 * LLM MCP Server — Shared Types
 * Re-exports provider-agnostic types from the providers layer
 * and adds session / usage / circuit-breaker types.
 */

// ─── Re-export provider core types ────────────────────────────
export type {
  MessageRole,
  TextContentPart,
  ImageContentPart,
  ContentPart,
  ChatMessage,
  FunctionDefinition,
  ToolDefinition,
  ToolChoice,
  ToolCall,
  CompletionParams,
  CompletionResponse,
  TokenUsage,
  FallbackInfo,
  ModelDefinition,
  ModelPricing,
  ModelCapability,
  IModelProvider,
} from './providers/types.js';

// ─── Session types ─────────────────────────────────────────────

export interface Session {
  id: string;
  messages: import('./providers/types.js').ChatMessage[];
  createdAt: number;
  lastAccessedAt: number;
  totalCost: number;
  requestCount: number;
}

export interface SessionInfo {
  id: string;
  messageCount: number;
  createdAt: number;
  lastAccessedAt: number;
  totalCost: number;
  requestCount: number;
}

// ─── Circuit Breaker types ─────────────────────────────────────

export type CircuitBreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerStatus {
  state: CircuitBreakerState;
  failureCount: number;
  lastFailureTime: number;
}

// ─── Usage Tracking types ──────────────────────────────────────

export interface UsageStats {
  totalRequests: number;
  totalTokens: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalCost: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
  activeSessions: number;
}

// ─── Tool input type ───────────────────────────────────────────

/**
 * Input schema for the llm_chat tool
 */
export interface LLMChatInput {
  messages: Array<{
    role: string;
    content: string | import('./providers/types.js').ContentPart[];
    tool_call_id?: string;
  }>;
  model?: string;
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  tools?: Array<{
    type: 'function';
    function: {
      name: string;
      description?: string;
      parameters?: Record<string, unknown>;
      strict?: boolean;
    };
  }>;
  tool_choice?:
    | 'auto'
    | 'none'
    | 'required'
    | { type: 'function'; function: { name: string } };
  thinking?: { type: 'enabled' | 'disabled' };
  json_mode?: boolean;
  session_id?: string;
}

// ─── Error response ────────────────────────────────────────────

export interface LLMError {
  error: {
    message: string;
    type: string;
    code: string;
  };
}

// ─── Type guards ───────────────────────────────────────────────

/**
 * Check if a message object has a reasoning_content field
 */
export function hasReasoningContent(
  message: unknown
): message is { reasoning_content: string } {
  return (
    typeof message === 'object' &&
    message !== null &&
    'reasoning_content' in message &&
    typeof (message as Record<string, unknown>).reasoning_content === 'string'
  );
}

/**
 * Extract error message from unknown thrown value
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

/**
 * Extract plain text from content (string or ContentPart[])
 */
export function getTextContent(
  content: string | Array<{ type: string; text?: string }>
): string {
  if (typeof content === 'string') return content;
  return content
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
    .map((p) => p.text)
    .join('');
}
