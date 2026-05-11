import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { calculateCost, formatCost, DEFAULT_PRICING, getPricing } from './cost.js';
import { loadConfig, resetConfig } from './config.js';
import { providerRegistry } from './providers/registry.js';

describe('cost', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    resetConfig();
    providerRegistry.reset();
    delete process.env.LLM_PROVIDER;
    delete process.env.DEEPSEEK_API_KEY;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetConfig();
    providerRegistry.reset();
  });

  describe('DEFAULT_PRICING', () => {
    it('should have default pricing fields', () => {
      expect(DEFAULT_PRICING.input).toBeGreaterThan(0);
      expect(DEFAULT_PRICING.output).toBeGreaterThan(0);
    });
  });

  describe('getPricing', () => {
    it('should return DEFAULT_PRICING when no active provider', () => {
      const pricing = getPricing('deepseek-chat');
      expect(pricing).toBe(DEFAULT_PRICING);
    });

    it('should return DEFAULT_PRICING when model is undefined', () => {
      const pricing = getPricing();
      expect(pricing).toBe(DEFAULT_PRICING);
    });

    it('should return provider pricing when provider is active', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      loadConfig();
      const { DeepSeekProvider } = require('./providers/impl/deepseek.js');
      const provider = new DeepSeekProvider();
      providerRegistry.register(provider);
      providerRegistry.activate('deepseek');
      const pricing = getPricing('deepseek-chat');
      expect(pricing.input).toBeDefined();
      expect(pricing.output).toBeDefined();
    });
  });

  describe('calculateCost', () => {
    it('should calculate cost without cache fields (backward compat)', () => {
      const result = calculateCost({
        prompt_tokens: 1_000_000,
        completion_tokens: 1_000_000,
      });
      // Uses DEFAULT_PRICING: $0.28/1M input + $0.42/1M output = $0.70
      expect(result.inputCost).toBeCloseTo(0.28);
      expect(result.outputCost).toBeCloseTo(0.42);
      expect(result.totalCost).toBeCloseTo(0.70);
      expect(result.cacheHitRatio).toBeUndefined();
      expect(result.cacheSavings).toBeUndefined();
    });

    it('should calculate cost with cache hit/miss fields when cache_hit pricing available', () => {
      // Without active provider, falls back to DEFAULT_PRICING which has no cache_hit
      // so it uses input pricing for all prompt tokens
      const result = calculateCost({
        prompt_tokens: 1_000_000,
        completion_tokens: 1_000_000,
        prompt_cache_hit_tokens: 800_000,
        prompt_cache_miss_tokens: 200_000,
      });
      expect(result.totalCost).toBeGreaterThan(0);
      expect(result.inputCost).toBeGreaterThan(0);
      expect(result.outputCost).toBeGreaterThan(0);
    });

    it('should calculate cost for smaller token counts', () => {
      const result = calculateCost({
        prompt_tokens: 1000,
        completion_tokens: 500,
      });
      const expectedInput = (1000 / 1_000_000) * DEFAULT_PRICING.input;
      const expectedOutput = (500 / 1_000_000) * DEFAULT_PRICING.output;
      expect(result.totalCost).toBeCloseTo(expectedInput + expectedOutput);
    });

    it('should return 0 for zero tokens', () => {
      const result = calculateCost({
        prompt_tokens: 0,
        completion_tokens: 0,
      });
      expect(result.totalCost).toBe(0);
    });

    it('should handle only prompt tokens', () => {
      const result = calculateCost({
        prompt_tokens: 1_000_000,
        completion_tokens: 0,
      });
      expect(result.totalCost).toBeCloseTo(DEFAULT_PRICING.input);
    });

    it('should handle only completion tokens', () => {
      const result = calculateCost({
        prompt_tokens: 0,
        completion_tokens: 1_000_000,
      });
      expect(result.totalCost).toBeCloseTo(DEFAULT_PRICING.output);
    });

    it('should accept model parameter', () => {
      const result = calculateCost({
        prompt_tokens: 1_000_000,
        completion_tokens: 1_000_000,
      }, 'deepseek-chat');
      expect(result.totalCost).toBeGreaterThan(0);
    });

    it('should work without model parameter (backward compat)', () => {
      const result = calculateCost({
        prompt_tokens: 1_000_000,
        completion_tokens: 1_000_000,
      });
      expect(result.totalCost).toBeGreaterThan(0);
    });
  });

  describe('formatCost', () => {
    it('should format small values with 4 decimal places', () => {
      expect(formatCost({ inputCost: 0, outputCost: 0.001, totalCost: 0.001 })).toBe('$0.0010');
      expect(formatCost({ inputCost: 0, outputCost: 0.0001, totalCost: 0.0001 })).toBe('$0.0001');
    });

    it('should format large values with 2 decimal places', () => {
      expect(formatCost({ inputCost: 0.5, outputCost: 1.0, totalCost: 1.5 })).toBe('$1.50');
    });

    it('should format zero as small value', () => {
      expect(formatCost({ inputCost: 0, outputCost: 0, totalCost: 0 })).toBe('$0.0000');
    });

    it('should format boundary value (0.01) with 2 decimals', () => {
      expect(formatCost({ inputCost: 0, outputCost: 0.01, totalCost: 0.01 })).toBe('$0.01');
    });

    it('should format values just below boundary with 4 decimals', () => {
      expect(formatCost({ inputCost: 0, outputCost: 0.0099, totalCost: 0.0099 })).toBe('$0.0099');
    });

    it('should show cache savings when available', () => {
      const result = formatCost({
        inputCost: 0.0784,
        outputCost: 0.42,
        totalCost: 0.4984,
        cacheHitRatio: 0.8,
        cacheSavings: 0.2016,
      });
      expect(result).toBe('$0.50 (cache hit: 80%, saved ~$0.2016)');
    });

    it('should not show cache info when ratio is 0', () => {
      const result = formatCost({
        inputCost: 0.28,
        outputCost: 0.42,
        totalCost: 0.70,
        cacheHitRatio: 0,
        cacheSavings: 0,
      });
      expect(result).toBe('$0.70');
    });

    it('should not show cache info when fields are undefined', () => {
      const result = formatCost({
        inputCost: 0.28,
        outputCost: 0.42,
        totalCost: 0.70,
      });
      expect(result).toBe('$0.70');
    });
  });
});
