import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { loadConfig, getConfig, resetConfig } from './config.js';
import { ConfigError } from './errors.js';

describe('config', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    resetConfig();
    // Clean all provider env vars
    delete process.env.LLM_PROVIDER;
    delete process.env.PROVIDER;
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.LLM_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.DEEPSEEK_BASE_URL;
    delete process.env.LLM_BASE_URL;
    delete process.env.DEFAULT_MODEL;
    delete process.env.LLM_DEFAULT_MODEL;
    delete process.env.SHOW_COST_INFO;
    delete process.env.REQUEST_TIMEOUT;
    delete process.env.MAX_RETRIES;
    delete process.env.SKIP_CONNECTION_TEST;
    delete process.env.MAX_MESSAGE_LENGTH;
    delete process.env.TRANSPORT;
    delete process.env.HTTP_PORT;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetConfig();
  });

  describe('loadConfig', () => {
    it('should load default config with DeepSeek API key', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      const config = loadConfig();
      expect(config.apiKey).toBe('test-key');
      expect(config.provider).toBe('deepseek');
      expect(config.baseUrl).toBe('https://api.deepseek.com');
      expect(config.showCostInfo).toBe(true);
      expect(config.requestTimeout).toBe(60000);
      expect(config.maxRetries).toBe(2);
    });

    it('should load custom env values', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      process.env.DEEPSEEK_BASE_URL = 'https://custom.deepseek.com';
      process.env.SHOW_COST_INFO = 'false';
      process.env.REQUEST_TIMEOUT = '30000';
      process.env.MAX_RETRIES = '5';

      const config = loadConfig();
      expect(config.baseUrl).toBe('https://custom.deepseek.com');
      expect(config.showCostInfo).toBe(false);
      expect(config.requestTimeout).toBe(30000);
      expect(config.maxRetries).toBe(5);
    });

    it('should load OpenAI provider config', () => {
      process.env.LLM_PROVIDER = 'openai';
      process.env.OPENAI_API_KEY = 'sk-test';
      const config = loadConfig();
      expect(config.provider).toBe('openai');
      expect(config.apiKey).toBe('sk-test');
      expect(config.defaultModel).toBe('gpt-4o');
    });

    it('should load Anthropic provider config', () => {
      process.env.LLM_PROVIDER = 'anthropic';
      process.env.ANTHROPIC_API_KEY = 'sk-ant-test';
      const config = loadConfig();
      expect(config.provider).toBe('anthropic');
      expect(config.apiKey).toBe('sk-ant-test');
      expect(config.defaultModel).toBe('claude-sonnet-4-5');
    });

    it('should load Groq provider config', () => {
      process.env.LLM_PROVIDER = 'groq';
      process.env.GROQ_API_KEY = 'gsk_test';
      const config = loadConfig();
      expect(config.provider).toBe('groq');
      expect(config.apiKey).toBe('gsk_test');
      expect(config.defaultModel).toBe('llama-3.3-70b-versatile');
    });

    it('should cache config (singleton)', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      const config1 = loadConfig();
      const config2 = getConfig();
      expect(config1).toBe(config2);
    });

    it('should load skipConnectionTest from env', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      process.env.SKIP_CONNECTION_TEST = 'true';
      const config = loadConfig();
      expect(config.skipConnectionTest).toBe(true);
    });

    it('should load maxMessageLength from env', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      process.env.MAX_MESSAGE_LENGTH = '50000';
      const config = loadConfig();
      expect(config.maxMessageLength).toBe(50000);
    });

    it('should default transport to stdio', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      const config = loadConfig();
      expect(config.transport).toBe('stdio');
    });

    it('should load TRANSPORT=http from env', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      process.env.TRANSPORT = 'http';
      const config = loadConfig();
      expect(config.transport).toBe('http');
    });

    it('should default httpPort to 3000', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      const config = loadConfig();
      expect(config.httpPort).toBe(3000);
    });

    it('should load HTTP_PORT from env', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      process.env.HTTP_PORT = '8080';
      const config = loadConfig();
      expect(config.httpPort).toBe(8080);
    });

    it('should reject invalid TRANSPORT value', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      process.env.TRANSPORT = 'websocket';
      expect(() => loadConfig()).toThrow(ConfigError);
    });

    it('should support LLM_API_KEY as generic key', () => {
      process.env.LLM_API_KEY = 'generic-key';
      const config = loadConfig();
      expect(config.apiKey).toBe('generic-key');
    });

    it('should override default model with DEFAULT_MODEL', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      process.env.DEFAULT_MODEL = 'deepseek-reasoner';
      const config = loadConfig();
      expect(config.defaultModel).toBe('deepseek-reasoner');
    });
  });

  describe('getConfig', () => {
    it('should throw if config not loaded', () => {
      expect(() => getConfig()).toThrow('Config not loaded');
    });
  });

  describe('resetConfig', () => {
    it('should clear cached config', () => {
      process.env.DEEPSEEK_API_KEY = 'test-key';
      loadConfig();
      resetConfig();
      expect(() => getConfig()).toThrow('Config not loaded');
    });
  });
});
