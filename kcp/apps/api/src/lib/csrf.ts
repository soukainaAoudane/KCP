import { hmacHex, randomToken, safeEqual } from './tokens.js';

/** Signed double-submit token: `<random>.<hmac(random)>`. Forged cookies fail the signature. */
export function issueCsrfToken(secret: string): string {
  const raw = randomToken(24);
  return `${raw}.${hmacHex(secret, raw)}`;
}

export function isValidCsrfToken(secret: string, token: string): boolean {
  const [raw, signature, extra] = token.split('.');
  if (!raw || !signature || extra !== undefined) return false;
  return safeEqual(signature, hmacHex(secret, raw));
}
