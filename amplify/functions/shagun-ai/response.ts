import { normalizeName } from '../../../src/lib/normalize';

const decorativeNames = new Set([
  'shubh vivah', 'best wishes', 'shagun', 'with love', 'congratulations',
  'happy married life', 'blessings',
]);

export function parseModelObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, index + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function extractedName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = Array.from(value.trim()).slice(0, 60).join('').trimEnd();
  const normalized = normalizeName(name);
  return normalized && !decorativeNames.has(normalized) ? name : null;
}

export function canUseFallback(error: unknown): boolean {
  const { name, message } = (typeof error === 'string' ? { message: error } : error ?? {}) as { name?: string; message?: string };
  return /access\s*denied|resource\s*not\s*found|model access/i.test(`${name ?? ''} ${message ?? ''}`)
    || (/ValidationException/i.test(name ?? '') && /\bmodels?\b|modelId|inference profile/i.test(message ?? ''));
}
