/**
 * LLM Client
 * Thin facade over the active provider from the registry.
 * Keeps the rest of the codebase decoupled from provider details.
 */

import { providerRegistry } from './providers/registry.js';
import type { CompletionParams, CompletionResponse } from './providers/types.js';
import type { CircuitBreakerStatus } from './types.js';

export class LLMClient {
  /**
   * Non-streaming chat completion via the active provider
   */
  async createChatCompletion(
    params: CompletionParams
  ): Promise<CompletionResponse> {
    return providerRegistry.getActive().createCompletion(params);
  }

  /**
   * Streaming chat completion (buffered) via the active provider
   */
  async createStreamingChatCompletion(
    params: CompletionParams
  ): Promise<CompletionResponse> {
    return providerRegistry.getActive().createStreamingCompletion(params);
  }

  /**
   * Test API connection via the active provider
   */
  async testConnection(): Promise<boolean> {
    return providerRegistry.getActive().testConnection();
  }

  /**
   * Circuit breaker status (provider may not expose this — returns empty object if unavailable)
   */
  getCircuitBreakerStatus(): Record<string, CircuitBreakerStatus> {
    const provider = providerRegistry.getActive();
    if ('getCircuitBreakerStatus' in provider && typeof (provider as { getCircuitBreakerStatus: () => Record<string, CircuitBreakerStatus> }).getCircuitBreakerStatus === 'function') {
      return (provider as { getCircuitBreakerStatus: () => Record<string, CircuitBreakerStatus> }).getCircuitBreakerStatus();
    }
    return {};
  }
}
