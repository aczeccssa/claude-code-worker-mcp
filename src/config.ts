/**
 * Centralized Configuration
 * Loads and validates configuration from environment variables.
 * Provider-agnostic: API key is resolved per-provider at activation time.
 */

import { z } from 'zod';
import { ConfigError } from './errors.js';

const ConfigSchema = z.object({
  // ── Provider selection ───────────────────────────────────────
  /** Active provider: deepseek | openai | anthropic | groq */
  provider: z.string().default('deepseek'),

  // ── Legacy / generic API key (used by DeepSeek provider) ─────
  /** Generic API key — maps to DEEPSEEK_API_KEY when provider=deepseek */
  apiKey: z.string().default(''),
  /** Base URL override — maps to DEEPSEEK_BASE_URL when provider=deepseek */
  baseUrl: z.string().url().default('https://api.deepseek.com'),

  // ── Default model ─────────────────────────────────────────────
  /** Default model id — must be valid for the active provider */
  defaultModel: z.string().default('deepseek-chat'),

  // ── Request behaviour ─────────────────────────────────────────
  showCostInfo: z.boolean().default(true),
  requestTimeout: z.number().positive().default(60000),
  maxRetries: z.number().min(0).max(10).default(2),
  skipConnectionTest: z.boolean().default(false),
  maxMessageLength: z.number().positive().default(100_000),

  // ── Session management ────────────────────────────────────────
  sessionTtlMinutes: z.number().positive().default(30),
  maxSessions: z.number().positive().default(100),
  maxSessionMessages: z.number().positive().default(200),

  // ── Resilience ────────────────────────────────────────────────
  fallbackEnabled: z.boolean().default(true),
  circuitBreakerThreshold: z.number().positive().default(5),
  circuitBreakerResetTimeout: z.number().positive().default(30000),

  // ── Feature flags ─────────────────────────────────────────────
  enableMultimodal: z.boolean().default(false),

  // ── Transport ─────────────────────────────────────────────────
  transport: z.enum(['stdio', 'http']).default('stdio'),
  httpPort: z.number().positive().default(3000),
});

export type Config = z.infer<typeof ConfigSchema>;

let cachedConfig: Config | null = null;

/**
 * Resolve the generic apiKey / baseUrl from provider-specific env vars
 * so that legacy DEEPSEEK_API_KEY keeps working while new vars are also
 * supported (OPENAI_API_KEY, ANTHROPIC_API_KEY, GROQ_API_KEY).
 */
function resolveApiKey(provider: string): string {
  switch (provider) {
    case 'openai':
      return process.env.OPENAI_API_KEY || '';
    case 'anthropic':
      return process.env.ANTHROPIC_API_KEY || '';
    case 'groq':
      return process.env.GROQ_API_KEY || '';
    case 'deepseek':
    default:
      // Support both old DEEPSEEK_API_KEY and new LLM_API_KEY
      return (
        process.env.DEEPSEEK_API_KEY ||
        process.env.LLM_API_KEY ||
        ''
      );
  }
}

function resolveBaseUrl(provider: string): string {
  switch (provider) {
    case 'openai':
      return process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
    case 'anthropic':
      return process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com/v1';
    case 'groq':
      return process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1';
    case 'deepseek':
    default:
      return (
        process.env.DEEPSEEK_BASE_URL ||
        process.env.LLM_BASE_URL ||
        'https://api.deepseek.com'
      );
  }
}

function resolveDefaultModel(provider: string, explicitDefault?: string): string {
  if (explicitDefault) return explicitDefault;
  switch (provider) {
    case 'openai':    return 'gpt-4o';
    case 'anthropic': return 'claude-sonnet-4-5';
    case 'groq':      return 'llama-3.3-70b-versatile';
    case 'deepseek':
    default:          return 'deepseek-chat';
  }
}

/**
 * Load configuration from environment variables.
 * Validates with Zod and caches the result.
 * Throws ConfigError if validation fails.
 */
export function loadConfig(): Config {
  const provider = (
    process.env.LLM_PROVIDER ||
    process.env.PROVIDER ||
    'deepseek'
  ).toLowerCase();

  const explicitDefault = process.env.DEFAULT_MODEL || process.env.LLM_DEFAULT_MODEL;

  const raw = {
    provider,
    apiKey: resolveApiKey(provider),
    baseUrl: resolveBaseUrl(provider),
    defaultModel: resolveDefaultModel(provider, explicitDefault),
    showCostInfo: process.env.SHOW_COST_INFO !== 'false',
    requestTimeout: process.env.REQUEST_TIMEOUT
      ? parseInt(process.env.REQUEST_TIMEOUT, 10)
      : 60000,
    maxRetries: process.env.MAX_RETRIES
      ? parseInt(process.env.MAX_RETRIES, 10)
      : 2,
    skipConnectionTest: process.env.SKIP_CONNECTION_TEST === 'true',
    maxMessageLength: process.env.MAX_MESSAGE_LENGTH
      ? parseInt(process.env.MAX_MESSAGE_LENGTH, 10)
      : 100_000,
    sessionTtlMinutes: process.env.SESSION_TTL_MINUTES
      ? parseInt(process.env.SESSION_TTL_MINUTES, 10)
      : 30,
    maxSessions: process.env.MAX_SESSIONS
      ? parseInt(process.env.MAX_SESSIONS, 10)
      : 100,
    fallbackEnabled: process.env.FALLBACK_ENABLED !== 'false',
    circuitBreakerThreshold: process.env.CIRCUIT_BREAKER_THRESHOLD
      ? parseInt(process.env.CIRCUIT_BREAKER_THRESHOLD, 10)
      : 5,
    circuitBreakerResetTimeout: process.env.CIRCUIT_BREAKER_RESET_TIMEOUT
      ? parseInt(process.env.CIRCUIT_BREAKER_RESET_TIMEOUT, 10)
      : 30000,
    maxSessionMessages: process.env.MAX_SESSION_MESSAGES
      ? parseInt(process.env.MAX_SESSION_MESSAGES, 10)
      : 200,
    enableMultimodal: process.env.ENABLE_MULTIMODAL === 'true',
    transport: (process.env.TRANSPORT || 'stdio') as 'stdio' | 'http',
    httpPort: process.env.HTTP_PORT ? parseInt(process.env.HTTP_PORT, 10) : 3000,
  };

  const result = ConfigSchema.safeParse(raw);

  if (!result.success) {
    const issues = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    throw new ConfigError(`Configuration validation failed`, issues);
  }

  cachedConfig = result.data;
  return cachedConfig;
}

/**
 * Get the cached configuration.
 * Throws if loadConfig() hasn't been called yet.
 */
export function getConfig(): Config {
  if (!cachedConfig) {
    throw new Error('Config not loaded. Call loadConfig() first.');
  }
  return cachedConfig;
}

/**
 * Reset cached configuration (for testing).
 */
export function resetConfig(): void {
  cachedConfig = null;
}
