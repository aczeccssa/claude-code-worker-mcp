/**
 * Shared utility helpers
 */

/**
 * Extract a string message from an unknown thrown value
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

/**
 * Extract plain text from a message content value (string or ContentPart array)
 */
export function getTextContent(
  content: string | Array<{ type: string; text?: string }>
): string {
  if (typeof content === 'string') return content;
  return content
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
    .map((p) => p.text)
    .join('');
}
