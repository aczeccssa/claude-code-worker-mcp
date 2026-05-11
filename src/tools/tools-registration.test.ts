import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadConfig, resetConfig } from '../config.js';
import { SessionStore } from '../session.js';
import { registerAllTools } from './index.js';

function createMockServer() {
  const tools = new Map<string, unknown>();
  return {
    registerTool: vi.fn(
      (name: string, meta: unknown, _handler: Function) => {
        tools.set(name, { meta });
      }
    ),
    tools,
  };
}

describe('registerAllTools', () => {
  let mockServer: ReturnType<typeof createMockServer>;
  let store: SessionStore;

  beforeEach(() => {
    resetConfig();
    process.env.DEEPSEEK_API_KEY = 'sk-test1234567890abcdef';
    loadConfig();
    mockServer = createMockServer();
    store = new SessionStore();
  });

  afterEach(() => {
    resetConfig();
  });

  it('should register exactly 2 tools', () => {
    registerAllTools(mockServer as any, {} as any, store);
    expect(mockServer.registerTool).toHaveBeenCalledTimes(2);
  });

  it('should register llm_chat and llm_sessions', () => {
    registerAllTools(mockServer as any, {} as any, store);
    expect(mockServer.tools.has('llm_chat')).toBe(true);
    expect(mockServer.tools.has('llm_sessions')).toBe(true);
  });

  it('should not register old deepseek tool names', () => {
    registerAllTools(mockServer as any, {} as any, store);
    expect(mockServer.tools.has('deepseek_chat')).toBe(false);
    expect(mockServer.tools.has('deepseek_sessions')).toBe(false);
  });
});
