/**
 * Tool: llm_chat
 * Chat completion with any configured LLM provider.
 * Supports multi-turn conversations via session_id.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getConfig } from '../config.js';
import { calculateCost, formatCost } from '../cost.js';
import {
  ExtendedMessageSchema,
  ChatInputWithToolsSchema,
  ToolDefinitionSchema,
  ToolChoiceSchema,
  ThinkingSchema,
  ContentSchema,
} from '../schemas.js';
import type { LLMClient } from '../llm-client.js';
import type { LLMChatInput, ChatMessage } from '../types.js';
import { getErrorMessage, getTextContent } from '../types.js';
import type { SessionStore } from '../session.js';
import { UsageTracker } from '../usage-tracker.js';
import { providerRegistry } from '../providers/registry.js';

interface LLMChatInputWithSession extends LLMChatInput {
  session_id?: string;
}

function validateMessageLength(input: LLMChatInput): void {
  const maxLen = getConfig().maxMessageLength;
  for (const msg of input.messages) {
    const textLen = getTextContent(msg.content).length;
    if (textLen > maxLen) {
      throw new Error(
        `Message content exceeds maximum length of ${maxLen} characters`
      );
    }
  }
}

export function registerChatTool(
  server: McpServer,
  client: LLMClient,
  sessionStore: SessionStore
): void {
  const cfg = getConfig();

  server.registerTool(
    'llm_chat',
    {
      title: 'LLM Chat Completion',
      description:
        'Chat with any configured LLM provider (DeepSeek, OpenAI, Anthropic, Groq, and more). ' +
        'Features: multi-turn sessions (session_id), function calling (tools parameter), thinking/reasoning mode, ' +
        'JSON output mode, multimodal input (when enabled), automatic cost tracking, and model fallback with circuit breaker resilience.',
      inputSchema: {
        messages: z
          .array(ExtendedMessageSchema)
          .min(1)
          .describe(
            'Array of conversation messages. Each message has role (system/user/assistant/tool) and content (string or array of content parts for multimodal). Tool messages require tool_call_id.'
          ),
        model: z
          .string()
          .optional()
          .describe(
            'Model to use (provider-specific). Defaults to the configured DEFAULT_MODEL. Examples: deepseek-chat, gpt-4o, claude-sonnet-4-5, llama-3.3-70b-versatile.'
          ),
        temperature: z
          .number()
          .min(0)
          .max(2)
          .optional()
          .describe('Sampling temperature (0-2). Higher = more creative. Default: 1.0.'),
        max_tokens: z
          .number()
          .min(1)
          .max(200_000)
          .optional()
          .describe('Maximum tokens to generate.'),
        stream: z
          .boolean()
          .optional()
          .default(false)
          .describe('Enable streaming mode. Returns the full response after streaming completes.'),
        tools: z
          .array(ToolDefinitionSchema)
          .max(128)
          .optional()
          .describe(
            'Array of tool definitions for function calling. Each tool has type "function" and a function object with name, description, and parameters (JSON Schema).'
          ),
        tool_choice: ToolChoiceSchema.optional().describe(
          'Controls which tool the model calls. "auto" (default), "none", "required", or {type:"function",function:{name:"..."}}'
        ),
        thinking: ThinkingSchema.describe(
          'Enable thinking/reasoning mode (provider-specific). Use {type: "enabled"} to activate. When enabled, temperature/top_p/frequency_penalty/presence_penalty are automatically ignored.'
        ),
        json_mode: z
          .boolean()
          .optional()
          .describe(
            'Enable JSON output mode. The model will output valid JSON. Include the word "json" in your prompt for best results.'
          ),
        session_id: z
          .string()
          .optional()
          .describe(
            'Session ID for multi-turn conversations. When provided, previous messages from this session are prepended automatically. ' +
            'If the session does not exist, it is created. Omit for stateless single-turn requests.'
          ),
      },
      outputSchema: {
        content: z.string(),
        reasoning_content: z.string().optional(),
        model: z.string(),
        usage: z.object({
          prompt_tokens: z.number(),
          completion_tokens: z.number(),
          total_tokens: z.number(),
          prompt_cache_hit_tokens: z.number().optional(),
          prompt_cache_miss_tokens: z.number().optional(),
        }),
        finish_reason: z.string(),
        tool_calls: z
          .array(
            z.object({
              id: z.string(),
              type: z.literal('function'),
              function: z.object({
                name: z.string(),
                arguments: z.string(),
              }),
            })
          )
          .optional(),
        session_id: z.string().optional(),
        cost_usd: z.number().optional(),
        provider: z.string().optional(),
      },
    },
    async (input: LLMChatInputWithSession) => {
      try {
        validateMessageLength(input);

        const validated = ChatInputWithToolsSchema.parse(input);

        // Resolve model: use input model or fall back to default
        const resolvedModel = validated.model || cfg.defaultModel;

        // Multimodal guard
        if (!cfg.enableMultimodal) {
          for (const msg of validated.messages) {
            if (Array.isArray(msg.content)) {
              throw new Error(
                'Multimodal content (image/array) is not enabled. Set ENABLE_MULTIMODAL=true to use multimodal input.'
              );
            }
          }
        }

        // JSON mode guard
        if (validated.json_mode) {
          const hasJsonWord = validated.messages.some((m) =>
            getTextContent(m.content).toLowerCase().includes('json')
          );
          if (!hasJsonWord) {
            console.error(
              '[LLM MCP] Warning: json_mode enabled but no "json" word found in messages. Results may be unreliable.'
            );
          }
        }

        // Session management
        let allMessages: ChatMessage[] = validated.messages as ChatMessage[];

        if (validated.session_id) {
          sessionStore.create(validated.session_id);
          const previousMessages = sessionStore.getMessages(validated.session_id);
          allMessages = [...previousMessages, ...validated.messages] as ChatMessage[];
          console.error(
            `[LLM MCP] Session: id=${validated.session_id}, previous=${previousMessages.length}, total=${allMessages.length}`
          );
        }

        console.error(
          `[LLM MCP] Request: provider=${cfg.provider}, model=${resolvedModel}, messages=${allMessages.length}, stream=${validated.stream}` +
            (validated.tools ? `, tools=${validated.tools.length}` : '') +
            (validated.thinking ? `, thinking=${validated.thinking.type}` : '') +
            (validated.json_mode ? ', json_mode=true' : '') +
            (validated.session_id ? `, session=${validated.session_id}` : '')
        );

        const clientParams = {
          model: resolvedModel,
          messages: allMessages,
          temperature: validated.temperature,
          max_tokens: validated.max_tokens,
          tools: validated.tools,
          tool_choice: validated.tool_choice,
          thinking: validated.thinking,
          response_format: validated.json_mode
            ? ({ type: 'json_object' } as const)
            : undefined,
        };

        const response = validated.stream
          ? await client.createStreamingChatCompletion(clientParams)
          : await client.createChatCompletion(clientParams);

        console.error(
          `[LLM MCP] Response: tokens=${response.usage.total_tokens}, finish=${response.finish_reason}` +
            (response.tool_calls ? `, tool_calls=${response.tool_calls.length}` : '') +
            (response.fallback ? `, fallback=${response.fallback.fallbackModel}` : '')
        );

        const costBreakdown = calculateCost(response.usage, response.model);

        // Update session
        if (validated.session_id) {
          const session = sessionStore.get(validated.session_id);
          if (session) {
            sessionStore.addMessages(validated.session_id, validated.messages as ChatMessage[]);
            sessionStore.addMessages(validated.session_id, [
              {
                role: 'assistant',
                content: response.content,
                ...(response.tool_calls ? { tool_calls: response.tool_calls } : {}),
              },
            ]);
            session.totalCost += costBreakdown.totalCost;
            session.requestCount++;
          }
        }

        UsageTracker.getInstance().trackRequest(response.usage, costBreakdown.totalCost);

        // Format response text
        let responseText = '';

        if (response.reasoning_content) {
          responseText += `<thinking>\n${response.reasoning_content}\n</thinking>\n\n`;
        }

        responseText += response.content;

        if (response.tool_calls?.length) {
          responseText += '\n\n**Function Calls:**\n';
          for (const tc of response.tool_calls) {
            responseText += `\`${tc.function.name}\`\n`;
            responseText += `- Call ID: ${tc.id}\n`;
            responseText += `- Arguments: ${tc.function.arguments}\n\n`;
          }
        }

        if (cfg.showCostInfo) {
          responseText += `\n---\n**Request Information:**\n`;
          responseText += `- **Provider:** ${cfg.provider}\n`;
          responseText += `- **Model:** ${response.model}\n`;
          responseText += `- **Tokens:** ${response.usage.total_tokens} (${response.usage.prompt_tokens} prompt + ${response.usage.completion_tokens} completion)\n`;
          responseText += `- **Cost:** ${formatCost(costBreakdown)}`;
          if (response.fallback) {
            responseText += `\n- **Fallback:** ${response.fallback.originalModel} → ${response.fallback.fallbackModel}`;
          }
          if (response.tool_calls?.length) {
            responseText += `\n- **Tool Calls:** ${response.tool_calls.length}`;
          }
          if (validated.session_id) {
            const session = sessionStore.get(validated.session_id);
            if (session) {
              responseText += `\n- **Session:** ${validated.session_id} (${session.messages.length} messages, ${session.requestCount} requests, $${session.totalCost.toFixed(4)} total)`;
            }
          }
        }

        return {
          content: [{ type: 'text' as const, text: responseText }],
          structuredContent: {
            content: response.content,
            reasoning_content: response.reasoning_content,
            model: response.model,
            usage: response.usage,
            finish_reason: response.finish_reason,
            tool_calls: response.tool_calls,
            cost_usd: parseFloat(costBreakdown.totalCost.toFixed(6)),
            provider: cfg.provider,
            ...(validated.session_id ? { session_id: validated.session_id } : {}),
          } as unknown as Record<string, unknown>,
        };
      } catch (error: unknown) {
        console.error('[LLM MCP] Error:', error);
        return {
          content: [{ type: 'text' as const, text: `Error: ${getErrorMessage(error)}` }],
          isError: true,
        };
      }
    }
  );
}
