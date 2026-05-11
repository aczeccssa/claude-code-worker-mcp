/**
 * Tool Registration Aggregator
 * Registers all tools with the MCP server
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { LLMClient } from '../llm-client.js';
import type { SessionStore } from '../session.js';
import { registerChatTool } from './llm-chat.js';
import { registerSessionsTool } from './llm-sessions.js';

export function registerAllTools(
  server: McpServer,
  client: LLMClient,
  sessionStore: SessionStore
): void {
  registerChatTool(server, client, sessionStore);
  registerSessionsTool(server, sessionStore);
}
