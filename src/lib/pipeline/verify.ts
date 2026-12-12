/**
 * Excerpt verification — the anti-hallucination gate.
 * A claim is kept only if its excerpt occurs verbatim in the fetched page text,
 * after normalising whitespace, typographic quotes/dashes and the "## " heading markers.
 */

export function normalizeForMatch(s: string): string {
  return s
    .replace(/^## /gm, "")
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/…/g, "...")
    .replace(/[  -​  　]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function excerptFound(excerpt: string, pageText: string): boolean {
  const e = normalizeForMatch(excerpt);
  if (e.length < 3) return false;
  return normalizeForMatch(pageText).includes(e);
}
