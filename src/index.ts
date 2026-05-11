#!/usr/bin/env node

/**
 * LLM MCP Server
 * Multi-provider Model Context Protocol server.
 * Supports DeepSeek, OpenAI, Anthropic, Groq, and any OpenAI-compatible API.
 */

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig, getConfig } from './config.js';
import { ConfigError } from './errors.js';
import { LLMClient } from './llm-client.js';
import { createServer, version } from './server.js';
import { registerAllTools } from './tools/index.js';
import { registerAllPrompts } from './prompts/index.js';
import { registerAllResources } from './resources/index.js';
import { startHttpTransport } from './transport-http.js';
import { SessionStore } from './session.js';
import { UsageTracker } from './usage-tracker.js';
import { providerRegistry } from './providers/registry.js';
import {
  DeepSeekProvider,
  OpenAIProvider,
  AnthropicProvider,
  GroqProvider,
} from './providers/impl/index.js';

/**
 * Register all available providers into the registry
 */
function registerProviders(): void {
  providerRegistry.register(new DeepSeekProvider());
  providerRegistry.register(new OpenAIProvider());
  providerRegistry.register(new AnthropicProvider());
  providerRegistry.register(new GroqProvider());
}

async function main() {
  // Load and validate configuration
  try {
    loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error('Configuration Error: ' + error.message);
      for (const issue of error.issues) {
        console.error(`  - ${issue.path}: ${issue.message}`);
      }
    } else {
      console.error('Unexpected error during config load:', error);
    }
    process.exit(1);
  }

  const config = getConfig();

  // Register all providers and activate the selected one
  registerProviders();
  try {
    providerRegistry.activate(config.provider);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error('Provider Error: ' + error.message);
    } else {
      console.error('Failed to activate provider:', error);
    }
    process.exit(1);
  }

  const activeProvider = providerRegistry.getActive();
  const client = new LLMClient();
  const server = createServer();
  const stdioSessionStore = new SessionStore();

  registerAllTools(server, client, stdioSessionStore);
  registerAllPrompts(server);
  registerAllResources(server);

  // Wire usage tracker's active-session count (STDIO only)
  if (config.transport !== 'http') {
    UsageTracker.getInstance().setSessionSource(() => stdioSessionStore.list().length);
  }

  console.error(`[LLM MCP] Starting server v${version}...`);
  console.error(`[LLM MCP] Provider: ${activeProvider.displayName} (${config.provider})`);
  console.error(`[LLM MCP] Default model: ${config.defaultModel}`);
  console.error(`[LLM MCP] Available models: ${activeProvider.models.map((m) => m.id).join(', ')}`);

  // Optional connection test
  if (!config.skipConnectionTest) {
    console.error('[LLM MCP] Testing API connection...');
    const isConnected = await client.testConnection();
    if (!isConnected) {
      console.error(`[LLM MCP] Warning: Failed to connect to ${activeProvider.displayName} API`);
      console.error('[LLM MCP] Please check your API key and internet connection');
    } else {
      console.error('[LLM MCP] API connection successful');
    }
  }

  if (config.transport === 'http') {
    // HTTP transport: per-session McpServer AND per-session SessionStore
    const serverFactory = () => {
      const s = createServer();
      const sessionStore = new SessionStore();
      registerAllTools(s, client, sessionStore);
      registerAllPrompts(s);
      registerAllResources(s);
      return s;
    };
    await startHttpTransport(serverFactory, config.httpPort);
  } else {
    // Stdio transport (default)
    const transport = new StdioServerTransport();
    await server.connect(transport);

    console.error('[LLM MCP] Server running on stdio');
    console.error('[LLM MCP] Available tools: llm_chat, llm_sessions');
    console.error('[LLM MCP] Available prompts: 12 reasoning templates');
    console.error('[LLM MCP] Available resources: llm://models, llm://config, llm://usage');
  }
}

// ── Error handling ──────────────────────────────────────────────

process.on('uncaughtException', (error) => {
  console.error('[LLM MCP] Uncaught exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[LLM MCP] Unhandled rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

// ── Smithery sandbox export ─────────────────────────────────────

/**
 * Allows Smithery to scan tools/resources without real credentials.
 */
export function createSandboxServer() {
  process.env.DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || 'sandbox-key';
  process.env.SKIP_CONNECTION_TEST = 'true';
  loadConfig();

  registerProviders();
  providerRegistry.activate('deepseek');

  const client = new LLMClient();
  const server = createServer();
  const sessionStore = new SessionStore();

  registerAllTools(server, client, sessionStore);
  registerAllPrompts(server);
  registerAllResources(server);

  return server;
}

// Start the server
main().catch((error) => {
  console.error('[LLM MCP] Fatal error:', error);
  process.exit(1);
});
