/**
 * Resource: llm://models
 * Lists all models available from the active provider
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { providerRegistry } from '../providers/registry.js';

function buildModelsData() {
  try {
    const provider = providerRegistry.getActive();
    return {
      provider: provider.id,
      providerName: provider.displayName,
      models: provider.models.map((m) => ({
        id: m.id,
        name: m.name,
        description: m.description,
        context_length: m.contextLength,
        max_output_tokens: m.maxOutputTokens,
        capabilities: m.capabilities,
        pricing_per_million_tokens: {
          input_cache_hit: m.pricing.cache_hit,
          input: m.pricing.input,
          output: m.pricing.output,
        },
        ...(m.routesTo ? { routes_to: m.routesTo } : {}),
      })),
    };
  } catch {
    // No active provider (sandbox / pre-init scan)
    return { provider: 'none', models: [] };
  }
}

export function registerModelsResource(server: McpServer): void {
  server.registerResource(
    'models',
    'llm://models',
    {
      title: 'LLM Models',
      description:
        'List of available models for the active provider, with capabilities, context limits, and pricing information.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [{
        uri: uri.href,
        mimeType: 'application/json',
        text: JSON.stringify(buildModelsData(), null, 2),
      }],
    })
  );
}
