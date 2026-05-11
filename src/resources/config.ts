/**
 * Resource: llm://config
 * Shows current server configuration (API keys masked)
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getConfig } from '../config.js';

function maskApiKey(key: string): string {
  if (!key || key.length <= 8) return '****';
  return key.slice(0, 3) + '****' + key.slice(-4);
}

export function registerConfigResource(server: McpServer): void {
  server.registerResource(
    'config',
    'llm://config',
    {
      title: 'LLM Server Configuration',
      description:
        'Current server configuration including provider, base URL, timeouts, session settings, and fallback status. API keys are masked.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const config = getConfig();
      const safeConfig = {
        provider: config.provider,
        apiKey: maskApiKey(config.apiKey),
        baseUrl: config.baseUrl,
        defaultModel: config.defaultModel,
        requestTimeout: config.requestTimeout,
        maxRetries: config.maxRetries,
        showCostInfo: config.showCostInfo,
        maxMessageLength: config.maxMessageLength,
        sessionTtlMinutes: config.sessionTtlMinutes,
        maxSessions: config.maxSessions,
        maxSessionMessages: config.maxSessionMessages,
        fallbackEnabled: config.fallbackEnabled,
        skipConnectionTest: config.skipConnectionTest,
        circuitBreakerThreshold: config.circuitBreakerThreshold,
        circuitBreakerResetTimeout: config.circuitBreakerResetTimeout,
        enableMultimodal: config.enableMultimodal,
        transport: config.transport,
        httpPort: config.httpPort,
      };

      return {
        contents: [{
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(safeConfig, null, 2),
        }],
      };
    }
  );
}
