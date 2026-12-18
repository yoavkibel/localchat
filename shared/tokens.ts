/** Cheap, dependency-free token estimate (~3.6 chars/token for English prose and code). */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.6);
}
