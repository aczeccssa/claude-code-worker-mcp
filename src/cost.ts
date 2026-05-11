/**
 * Cost Calculation Module
 * Provider-agnostic cost calculation using per-model pricing from the provider registry.
 */

import { providerRegistry } from './providers/registry.js';
import type { ModelPricing } from './providers/types.js';

export type { ModelPricing };

/** Default fallback pricing (USD per 1M tokens) */
export const DEFAULT_PRICING: ModelPricing = {
  input: 0.28,
  output: 0.42,
};

/**
 * Get pricing for a model from the active provider.
 * Falls back to DEFAULT_PRICING if no active provider or model not found.
 */
export function getPricing(modelId?: string): ModelPricing {
  if (!modelId) return DEFAULT_PRICING;
  try {
    const provider = providerRegistry.getActive();
    return provider.getPricing(modelId);
  } catch {
    // No active provider yet (e.g. during tests / sandbox scanning)
    return DEFAULT_PRICING;
  }
}

// ─── Cost breakdown ────────────────────────────────────────────

export interface CostBreakdown {
  inputCost: number;
  outputCost: number;
  totalCost: number;
  cacheHitRatio?: number;
  cacheSavings?: number;
}

/**
 * Calculate cost for a request based on token usage.
 * Supports cache-aware pricing (cache_hit field). Falls back gracefully.
 */
export function calculateCost(
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    prompt_cache_hit_tokens?: number;
    prompt_cache_miss_tokens?: number;
  },
  modelId?: string
): CostBreakdown {
  const {
    prompt_tokens,
    completion_tokens,
    prompt_cache_hit_tokens,
    prompt_cache_miss_tokens,
  } = usage;

  const pricing = getPricing(modelId);

  let inputCost: number;
  let cacheHitRatio: number | undefined;
  let cacheSavings: number | undefined;

  const hasCacheData =
    prompt_cache_hit_tokens !== undefined &&
    prompt_cache_miss_tokens !== undefined;

  if (hasCacheData && pricing.cache_hit !== undefined) {
    const hitCost = (prompt_cache_hit_tokens! / 1_000_000) * pricing.cache_hit;
    const missCost = (prompt_cache_miss_tokens! / 1_000_000) * pricing.input;
    inputCost = hitCost + missCost;

    if (prompt_tokens > 0) {
      cacheHitRatio = prompt_cache_hit_tokens! / prompt_tokens;
    }

    const allMissCost = (prompt_tokens / 1_000_000) * pricing.input;
    cacheSavings = allMissCost - inputCost;
  } else {
    inputCost = (prompt_tokens / 1_000_000) * pricing.input;
  }

  const outputCost = (completion_tokens / 1_000_000) * pricing.output;

  return {
    inputCost,
    outputCost,
    totalCost: inputCost + outputCost,
    cacheHitRatio,
    cacheSavings,
  };
}

/**
 * Format a cost breakdown as a human-readable USD string
 */
export function formatCost(breakdown: CostBreakdown): string {
  const cost = breakdown.totalCost;
  let formatted = cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`;

  if (
    breakdown.cacheHitRatio !== undefined &&
    breakdown.cacheHitRatio > 0 &&
    breakdown.cacheSavings !== undefined &&
    breakdown.cacheSavings > 0
  ) {
    const pct = Math.round(breakdown.cacheHitRatio * 100);
    formatted += ` (cache hit: ${pct}%, saved ~$${breakdown.cacheSavings.toFixed(4)})`;
  }

  return formatted;
}
