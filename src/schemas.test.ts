import { describe, it, expect } from 'vitest';
import {
  MessageSchema,
  ChatInputSchema,
  ExtendedMessageSchema,
  ToolDefinitionSchema,
  ToolChoiceSchema,
  ChatInputWithToolsSchema,
  FunctionDefinitionSchema,
  ThinkingSchema,
  ContentPartSchema,
  ContentSchema,
  TextContentPartSchema,
  ImageContentPartSchema,
} from './schemas.js';
import { getTextContent } from './types.js';

describe('schemas', () => {
  describe('MessageSchema', () => {
    it('should accept valid user message', () => {
      const result = MessageSchema.safeParse({ role: 'user', content: 'Hello' });
      expect(result.success).toBe(true);
    });

    it('should accept valid system message', () => {
      const result = MessageSchema.safeParse({ role: 'system', content: 'You are helpful' });
      expect(result.success).toBe(true);
    });

    it('should accept valid assistant message', () => {
      const result = MessageSchema.safeParse({ role: 'assistant', content: 'Hi there' });
      expect(result.success).toBe(true);
    });

    it('should reject invalid role', () => {
      const result = MessageSchema.safeParse({ role: 'invalid', content: 'Hello' });
      expect(result.success).toBe(false);
    });

    it('should reject missing content', () => {
      const result = MessageSchema.safeParse({ role: 'user' });
      expect(result.success).toBe(false);
    });
  });

  describe('ChatInputSchema', () => {
    it('should accept valid input with defaults', () => {
      const result = ChatInputSchema.parse({
        messages: [{ role: 'user', content: 'Hi' }],
      });
      // model is now optional (open string)
      expect(result.stream).toBe(false);
    });

    it('should accept any model string', () => {
      const result = ChatInputSchema.parse({
        messages: [{ role: 'user', content: 'Hi' }],
        model: 'gpt-4o',
        temperature: 0.5,
        max_tokens: 1000,
        stream: true,
      });
      expect(result.model).toBe('gpt-4o');
      expect(result.temperature).toBe(0.5);
      expect(result.max_tokens).toBe(1000);
      expect(result.stream).toBe(true);
    });

    it('should accept deepseek models', () => {
      const result = ChatInputSchema.safeParse({
        messages: [{ role: 'user', content: 'Hi' }],
        model: 'deepseek-chat',
      });
      expect(result.success).toBe(true);
    });

    it('should accept anthropic models', () => {
      const result = ChatInputSchema.safeParse({
        messages: [{ role: 'user', content: 'Hi' }],
        model: 'claude-sonnet-4-5',
      });
      expect(result.success).toBe(true);
    });

    it('should reject empty messages array', () => {
      const result = ChatInputSchema.safeParse({ messages: [] });
      expect(result.success).toBe(false);
    });

    it('should reject temperature above 2', () => {
      const result = ChatInputSchema.safeParse({
        messages: [{ role: 'user', content: 'Hi' }],
        temperature: 3,
      });
      expect(result.success).toBe(false);
    });

    it('should reject temperature below 0', () => {
      const result = ChatInputSchema.safeParse({
        messages: [{ role: 'user', content: 'Hi' }],
        temperature: -1,
      });
      expect(result.success).toBe(false);
    });

    it('should reject max_tokens of 0', () => {
      const result = ChatInputSchema.safeParse({
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 0,
      });
      expect(result.success).toBe(false);
    });

    it('should accept large max_tokens (provider handles limit)', () => {
      const result = ChatInputSchema.safeParse({
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 200_000,
      });
      expect(result.success).toBe(true);
    });

    it('should accept thinking parameter', () => {
      const result = ChatInputSchema.safeParse({
        messages: [{ role: 'user', content: 'Hi' }],
        thinking: { type: 'enabled' },
      });
      expect(result.success).toBe(true);
    });

    it('should accept json_mode parameter', () => {
      const result = ChatInputSchema.safeParse({
        messages: [{ role: 'user', content: 'Return JSON' }],
        json_mode: true,
      });
      expect(result.success).toBe(true);
    });
  });

  describe('ThinkingSchema', () => {
    it('should accept enabled', () => {
      expect(ThinkingSchema.safeParse({ type: 'enabled' }).success).toBe(true);
    });

    it('should accept disabled', () => {
      expect(ThinkingSchema.safeParse({ type: 'disabled' }).success).toBe(true);
    });

    it('should accept undefined', () => {
      expect(ThinkingSchema.safeParse(undefined).success).toBe(true);
    });

    it('should reject invalid type', () => {
      expect(ThinkingSchema.safeParse({ type: 'auto' }).success).toBe(false);
    });
  });

  describe('ContentPartSchema', () => {
    it('should accept text content part', () => {
      const result = TextContentPartSchema.safeParse({ type: 'text', text: 'Hello' });
      expect(result.success).toBe(true);
    });

    it('should accept image content part', () => {
      const result = ImageContentPartSchema.safeParse({
        type: 'image_url',
        image_url: { url: 'https://example.com/image.png' },
      });
      expect(result.success).toBe(true);
    });

    it('should accept image with detail parameter', () => {
      const result = ImageContentPartSchema.safeParse({
        type: 'image_url',
        image_url: { url: 'https://example.com/image.png', detail: 'high' },
      });
      expect(result.success).toBe(true);
    });

    it('should reject invalid detail value', () => {
      const result = ImageContentPartSchema.safeParse({
        type: 'image_url',
        image_url: { url: 'https://example.com/image.png', detail: 'ultra' },
      });
      expect(result.success).toBe(false);
    });

    it('should reject unknown content part type', () => {
      const result = ContentPartSchema.safeParse({ type: 'video', url: 'https://example.com/video.mp4' });
      expect(result.success).toBe(false);
    });
  });

  describe('ContentSchema', () => {
    it('should accept string content', () => {
      expect(ContentSchema.safeParse('Hello').success).toBe(true);
    });

    it('should accept array of content parts', () => {
      const result = ContentSchema.safeParse([
        { type: 'text', text: 'Describe this image' },
        { type: 'image_url', image_url: { url: 'https://example.com/img.png' } },
      ]);
      expect(result.success).toBe(true);
    });

    it('should reject empty array', () => {
      expect(ContentSchema.safeParse([]).success).toBe(false);
    });
  });

  describe('getTextContent', () => {
    it('should return string content as-is', () => {
      expect(getTextContent('Hello world')).toBe('Hello world');
    });

    it('should extract text from single text part', () => {
      expect(getTextContent([{ type: 'text', text: 'Hello' }])).toBe('Hello');
    });

    it('should concatenate multiple text parts', () => {
      const result = getTextContent([
        { type: 'text', text: 'Hello ' },
        { type: 'text', text: 'world' },
      ]);
      expect(result).toBe('Hello world');
    });

    it('should skip image parts and return only text', () => {
      const result = getTextContent([
        { type: 'text', text: 'Describe this:' },
        { type: 'image_url', image_url: { url: 'https://example.com/img.png' } },
      ]);
      expect(result).toBe('Describe this:');
    });

    it('should return empty string for image-only content', () => {
      const result = getTextContent([
        { type: 'image_url', image_url: { url: 'https://example.com/img.png' } },
      ]);
      expect(result).toBe('');
    });

    it('should return empty string for empty string input', () => {
      expect(getTextContent('')).toBe('');
    });
  });

  describe('ExtendedMessageSchema', () => {
    it('should accept tool role with tool_call_id', () => {
      const result = ExtendedMessageSchema.safeParse({
        role: 'tool',
        content: '{"result": "ok"}',
        tool_call_id: 'call_123',
      });
      expect(result.success).toBe(true);
    });

    it('should accept all roles', () => {
      for (const role of ['system', 'user', 'assistant', 'tool']) {
        const result = ExtendedMessageSchema.safeParse({ role, content: 'test' });
        expect(result.success).toBe(true);
      }
    });

    it('should accept multimodal content array', () => {
      const result = ExtendedMessageSchema.safeParse({
        role: 'user',
        content: [
          { type: 'text', text: 'What is in this image?' },
          { type: 'image_url', image_url: { url: 'https://example.com/photo.jpg' } },
        ],
      });
      expect(result.success).toBe(true);
    });
  });

  describe('FunctionDefinitionSchema', () => {
    it('should accept minimal definition', () => {
      expect(FunctionDefinitionSchema.safeParse({ name: 'test_fn' }).success).toBe(true);
    });

    it('should reject empty name', () => {
      expect(FunctionDefinitionSchema.safeParse({ name: '' }).success).toBe(false);
    });
  });

  describe('ToolDefinitionSchema', () => {
    it('should accept valid tool definition', () => {
      const result = ToolDefinitionSchema.safeParse({
        type: 'function',
        function: { name: 'get_weather', description: 'Get weather' },
      });
      expect(result.success).toBe(true);
    });

    it('should reject wrong type', () => {
      expect(ToolDefinitionSchema.safeParse({ type: 'other', function: { name: 'test' } }).success).toBe(false);
    });
  });

  describe('ToolChoiceSchema', () => {
    it('should accept "auto"', () => {
      expect(ToolChoiceSchema.safeParse('auto').success).toBe(true);
    });

    it('should accept "none"', () => {
      expect(ToolChoiceSchema.safeParse('none').success).toBe(true);
    });

    it('should accept "required"', () => {
      expect(ToolChoiceSchema.safeParse('required').success).toBe(true);
    });

    it('should accept specific function choice', () => {
      const result = ToolChoiceSchema.safeParse({
        type: 'function',
        function: { name: 'get_weather' },
      });
      expect(result.success).toBe(true);
    });

    it('should reject invalid string', () => {
      expect(ToolChoiceSchema.safeParse('always').success).toBe(false);
    });
  });

  describe('ChatInputWithToolsSchema', () => {
    it('should accept input without tools', () => {
      const result = ChatInputWithToolsSchema.safeParse({
        messages: [{ role: 'user', content: 'Hi' }],
      });
      expect(result.success).toBe(true);
    });

    it('should apply stream default', () => {
      const result = ChatInputWithToolsSchema.parse({
        messages: [{ role: 'user', content: 'Hi' }],
      });
      expect(result.stream).toBe(false);
    });

    it('should accept input with tools and tool_choice', () => {
      const result = ChatInputWithToolsSchema.safeParse({
        messages: [{ role: 'user', content: 'What is the weather?' }],
        tools: [{
          type: 'function',
          function: { name: 'get_weather', parameters: { type: 'object', properties: { location: { type: 'string' } } } },
        }],
        tool_choice: 'auto',
      });
      expect(result.success).toBe(true);
    });

    it('should reject more than 128 tools', () => {
      const tools = Array.from({ length: 129 }, (_, i) => ({
        type: 'function' as const,
        function: { name: `tool_${i}` },
      }));
      const result = ChatInputWithToolsSchema.safeParse({
        messages: [{ role: 'user', content: 'Hi' }],
        tools,
      });
      expect(result.success).toBe(false);
    });

    it('should accept exactly 128 tools', () => {
      const tools = Array.from({ length: 128 }, (_, i) => ({
        type: 'function' as const,
        function: { name: `tool_${i}` },
      }));
      const result = ChatInputWithToolsSchema.safeParse({
        messages: [{ role: 'user', content: 'Hi' }],
        tools,
      });
      expect(result.success).toBe(true);
    });
  });
});
