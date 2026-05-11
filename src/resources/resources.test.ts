import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadConfig, resetConfig } from '../config.js';
import { UsageTracker } from '../usage-tracker.js';
import { registerModelsResource } from './models.js';
import { registerConfigResource } from './config.js';
import { registerUsageResource } from './usage.js';
import { registerAllResources } from './index.js';
import { providerRegistry } from '../providers/registry.js';

function createMockServer() {
  const resources = new Map<string, { uri: string; metadata: unknown; handler: Function }>();
  return {
    registerResource: vi.fn(
      (name: string, uri: string, metadata: unknown, handler: Function) => {
        resources.set(name, { uri, metadata, handler });
      }
    ),
    resources,
  };
}

describe('MCP Resources', () => {
  let mockServer: ReturnType<typeof createMockServer>;

  beforeEach(() => {
    resetConfig();
    providerRegistry.reset();
    process.env.DEEPSEEK_API_KEY = 'sk-test1234567890abcdef';
    loadConfig();
    mockServer = createMockServer();
    UsageTracker.resetInstance();
  });

  afterEach(() => {
    resetConfig();
    providerRegistry.reset();
    UsageTracker.resetInstance();
    delete process.env.DEEPSEEK_API_KEY;
  });

  describe('registerAllResources', () => {
    it('should register all 3 resources', () => {
      registerAllResources(mockServer as any);
      expect(mockServer.registerResource).toHaveBeenCalledTimes(3);
      expect(mockServer.resources.has('models')).toBe(true);
      expect(mockServer.resources.has('config')).toBe(true);
      expect(mockServer.resources.has('usage')).toBe(true);
    });
  });

  describe('llm://models', () => {
    it('should register with correct URI', () => {
      registerModelsResource(mockServer as any);
      expect(mockServer.resources.get('models')?.uri).toBe('llm://models');
    });

    it('should return model list as JSON (no active provider)', async () => {
      registerModelsResource(mockServer as any);
      const handler = mockServer.resources.get('models')!.handler;
      const result = await handler({ href: 'llm://models' });

      expect(result.contents).toHaveLength(1);
      expect(result.contents[0].mimeType).toBe('application/json');

      const data = JSON.parse(result.contents[0].text);
      // Without active provider, returns empty list
      expect(data.provider).toBe('none');
      expect(data.models).toHaveLength(0);
    });

    it('should return model list for active DeepSeek provider', async () => {
      const { DeepSeekProvider } = await import('../providers/impl/deepseek.js');
      const provider = new DeepSeekProvider();
      providerRegistry.register(provider);
      providerRegistry.activate('deepseek');

      registerModelsResource(mockServer as any);
      const handler = mockServer.resources.get('models')!.handler;
      const result = await handler({ href: 'llm://models' });
      const data = JSON.parse(result.contents[0].text);

      expect(data.provider).toBe('deepseek');
      expect(data.models.length).toBeGreaterThan(0);
      const chatModel = data.models.find((m: { id: string }) => m.id === 'deepseek-chat');
      expect(chatModel).toBeDefined();
      expect(chatModel.capabilities).toContain('function_calling');
    });
  });

  describe('llm://config', () => {
    it('should register with correct URI', () => {
      registerConfigResource(mockServer as any);
      expect(mockServer.resources.get('config')?.uri).toBe('llm://config');
    });

    it('should return masked API key', async () => {
      registerConfigResource(mockServer as any);
      const handler = mockServer.resources.get('config')!.handler;
      const result = await handler({ href: 'llm://config' });
      const data = JSON.parse(result.contents[0].text);

      expect(data.apiKey).not.toContain('test1234567890ab');
      expect(data.apiKey).toContain('****');
    });

    it('should include provider field', async () => {
      registerConfigResource(mockServer as any);
      const handler = mockServer.resources.get('config')!.handler;
      const result = await handler({ href: 'llm://config' });
      const data = JSON.parse(result.contents[0].text);

      expect(data.provider).toBe('deepseek');
      expect(data.defaultModel).toBeDefined();
    });

    it('should include session and fallback config', async () => {
      registerConfigResource(mockServer as any);
      const handler = mockServer.resources.get('config')!.handler;
      const result = await handler({ href: 'llm://config' });
      const data = JSON.parse(result.contents[0].text);

      expect(data.sessionTtlMinutes).toBe(30);
      expect(data.maxSessions).toBe(100);
      expect(data.fallbackEnabled).toBe(true);
    });
  });

  describe('llm://usage', () => {
    it('should register with correct URI', () => {
      registerUsageResource(mockServer as any);
      expect(mockServer.resources.get('usage')?.uri).toBe('llm://usage');
    });

    it('should return zero stats initially', async () => {
      registerUsageResource(mockServer as any);
      const handler = mockServer.resources.get('usage')!.handler;
      const result = await handler({ href: 'llm://usage' });
      const data = JSON.parse(result.contents[0].text);

      expect(data.totalRequests).toBe(0);
      expect(data.totalTokens).toBe(0);
      expect(data.totalCost).toBe(0);
      expect(data.cacheHitRatio).toBe(0);
    });

    it('should reflect tracked usage', async () => {
      const tracker = UsageTracker.getInstance();
      tracker.trackRequest(
        { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150,
          prompt_cache_hit_tokens: 80, prompt_cache_miss_tokens: 20 },
        0.0035
      );

      registerUsageResource(mockServer as any);
      const handler = mockServer.resources.get('usage')!.handler;
      const result = await handler({ href: 'llm://usage' });
      const data = JSON.parse(result.contents[0].text);

      expect(data.totalRequests).toBe(1);
      expect(data.totalTokens).toBe(150);
      expect(data.totalCost).toBe(0.0035);
    });
  });
});
