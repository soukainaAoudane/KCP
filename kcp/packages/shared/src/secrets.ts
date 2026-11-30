/**
 * Heuristic detection of credentials pasted into ordinary knowledge entries.
 * This is a warning aid, not a guarantee: it cannot replace a secrets vault.
 */
const SECRET_PATTERNS: { label: string; pattern: RegExp }[] = [
  { label: 'mot de passe', pattern: /\b(password|passwd|mot de passe|mdp|pwd)\b\s*[:=]\s*\S+/i },
  { label: 'clé API', pattern: /\b(api[_ -]?key|apikey|secret[_ -]?key|client[_ -]?secret)\b\s*[:=]\s*\S+/i },
  { label: 'jeton', pattern: /\b(access[_ -]?token|auth[_ -]?token|bearer)\b\s*[:=]?\s*[A-Za-z0-9._-]{16,}/i },
  { label: 'clé privée', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: 'clé AWS', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: 'clé de type sk-', pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { label: 'URL avec identifiants', pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i },
];

export function detectSecrets(...texts: (string | null | undefined)[]): string[] {
  const haystack = texts.filter(Boolean).join('\n');
  return SECRET_PATTERNS.filter(({ pattern }) => pattern.test(haystack)).map(({ label }) => label);
}
