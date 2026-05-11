/**
 * Abstract Base Provider
 * Shared logic for all providers: circuit breaker, fallback, error wrapping
 */

import { CircuitBreaker } from '../circuit-breaker.js';
import {
  ApiError,
  CircuitBreakerOpenError,
  FallbackExhaustedError,
} from '../errors.js';
import { getConfig } from '../config.js';
import { getErrorMessage } from '../utils.js';
import type {
  IModelProvider,
  ModelDefinition,
  ModelPricing,
  CompletionParams,
  CompletionResponse,
} from './types.js';

/**
 * Determine whether an error should trigger fallback / retry
 */
export function isRetryableError(error: unknown): boolean {
  if (error instanceof CircuitBreakerOpenError) return true;
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    if (msg.includes('429') || msg.includes('rate limit')) return true;
    if (msg.includes('503') || msg.includes('service unavailable')) return true;
    if (msg.includes('502') || msg.includes('bad gateway')) return true;
    if (msg.includes('timeout') || msg.includes('timed out')) return true;
    if (msg.includes('econnrefused') || msg.includes('econnreset')) return true;
  }
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as { status: number }).status;
    if (status === 429 || status === 502 || status === 503) return true;
  }
  return false;
}

/**
 * Abstract base class providing circuit-breaker + fallback plumbing.
 *
 * Concrete providers extend this and implement:
 *   - `id`, `displayName`, `models`
 *   - `executeCompletion(params, stream)` — raw API call
 *   - `validateConfig()`
 *   - `testConnection()`
 *   - `getPricing(modelId)`
 *   - `getFallbackOrder()` — return fallback model ids per primary model
 */
export abstract class BaseProvider implements IModelProvider {
  abstract readonly id: string;
  abstract readonly displayName: string;
  abstract readonly models: ModelDefinition[];

  private circuitBreakers = new Map<string, CircuitBreaker>();

  // ── Abstract methods ─────────────────────────────────────────

  abstract validateConfig(): void;
  abstract testConnection(): Promise<boolean>;
  abstract getPricing(modelId: string): ModelPricing;

  /**
   * Raw (non-streaming) completion — no circuit breaker / fallback wrapping.
   * Implementations should throw on failure.
   */
  protected abstract executeCompletion(
    params: CompletionParams
  ): Promise<CompletionResponse>;

  /**
   * Raw streaming completion — no circuit breaker / fallback wrapping.
   */
  protected abstract executeStreamingCompletion(
    params: CompletionParams
  ): Promise<CompletionResponse>;

  /**
   * Return fallback model ids for a given primary model.
   * Default: empty (no fallback). Override to enable.
   */
  protected getFallbackOrder(_modelId: string): string[] {
    return [];
  }

  // ── Public API ───────────────────────────────────────────────

  async createCompletion(params: CompletionParams): Promise<CompletionResponse> {
    return this.withFallback(params, (p) =>
      this.getCircuitBreaker(p.model).execute(() => this.executeCompletion(p))
    );
  }

  async createStreamingCompletion(
    params: CompletionParams
  ): Promise<CompletionResponse> {
    return this.withFallback(params, (p) =>
      this.getCircuitBreaker(p.model).execute(() =>
        this.executeStreamingCompletion(p)
      )
    );
  }

  // ── Circuit Breaker ──────────────────────────────────────────

  private getCircuitBreaker(model: string): CircuitBreaker {
    let cb = this.circuitBreakers.get(model);
    if (!cb) {
      const config = getConfig();
      cb = new CircuitBreaker(
        config.circuitBreakerThreshold,
        config.circuitBreakerResetTimeout
      );
      this.circuitBreakers.set(model, cb);
    }
    return cb;
  }

  getCircuitBreakerStatus() {
    const status: Record<string, ReturnType<CircuitBreaker['getStatus']>> = {};
    for (const [model, cb] of this.circuitBreakers) {
      status[model] = cb.getStatus();
    }
    return status;
  }

  // ── Fallback Logic ───────────────────────────────────────────

  private async withFallback(
    params: CompletionParams,
    attempt: (p: CompletionParams) => Promise<CompletionResponse>
  ): Promise<CompletionResponse> {
    const config = getConfig();

    try {
      return await attempt(params);
    } catch (primaryErr: unknown) {
      const fallbackCandidates = this.getFallbackOrder(params.model);
      if (
        config.fallbackEnabled &&
        isRetryableError(primaryErr) &&
        fallbackCandidates.length > 0
      ) {
        const fallbackModel = fallbackCandidates[0];
        const reason = getErrorMessage(primaryErr);
        console.error(
          `[LLM MCP] Primary model ${params.model} failed (${reason}), falling back to ${fallbackModel}`
        );

        try {
          const fallbackParams = { ...params, model: fallbackModel };
          const result = await attempt(fallbackParams);
          return {
            ...result,
            fallback: {
              originalModel: params.model,
              fallbackModel,
              reason,
            },
          };
        } catch (fallbackErr: unknown) {
          console.error(
            `[LLM MCP] Fallback model ${fallbackModel} also failed:`,
            fallbackErr
          );
          throw new FallbackExhaustedError(
            `All models failed. Primary (${params.model}): ${reason}. Fallback (${fallbackModel}): ${getErrorMessage(fallbackErr)}`,
            [params.model, fallbackModel]
          );
        }
      }

      // Not retryable or fallback disabled
      if (primaryErr instanceof ApiError) throw primaryErr;
      if (primaryErr instanceof FallbackExhaustedError) throw primaryErr;
      const message = getErrorMessage(primaryErr);
      const cause =
        primaryErr instanceof Error ? primaryErr : undefined;
      throw new ApiError(`${this.displayName} API Error: ${message}`, { cause });
    }
  }
}
