/** Upload rules shared by API validation and UI hints. Pure (no Node or DOM APIs). */

type SignatureKind = 'pdf' | 'png' | 'jpeg' | 'zip' | 'text';

export const ALLOWED_FILE_TYPES: Record<string, { mime: string; kind: SignatureKind }> = {
  pdf: { mime: 'application/pdf', kind: 'pdf' },
  png: { mime: 'image/png', kind: 'png' },
  jpg: { mime: 'image/jpeg', kind: 'jpeg' },
  jpeg: { mime: 'image/jpeg', kind: 'jpeg' },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    kind: 'zip',
  },
  xlsx: {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    kind: 'zip',
  },
  pptx: {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    kind: 'zip',
  },
  txt: { mime: 'text/plain', kind: 'text' },
  csv: { mime: 'text/csv', kind: 'text' },
  md: { mime: 'text/markdown', kind: 'text' },
};

export const ALLOWED_EXTENSIONS_LABEL = Object.keys(ALLOWED_FILE_TYPES).join(', ');

export function getExtension(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** Removes path parts and unsafe characters; never returns an empty name. */
export function sanitizeFileName(fileName: string): string {
  const base = (fileName.split(/[\\/]/).pop() ?? '').normalize('NFC');
  const cleaned = base
    .replace(/[^\p{L}\p{N} ._()-]/gu, '_')
    .replace(/^[. ]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'fichier';
  if (cleaned.length <= 120) return cleaned;
  const ext = getExtension(cleaned);
  const suffix = ext ? `.${ext}` : '';
  return cleaned.slice(0, 120 - suffix.length) + suffix;
}

const startsWith = (bytes: Uint8Array, signature: readonly number[]): boolean =>
  bytes.length >= signature.length && signature.every((value, index) => bytes[index] === value);

function looksLikeText(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 8192);
  for (let i = 0; i < limit; i += 1) {
    const b = bytes[i] as number;
    if (b === 0x09 || b === 0x0a || b === 0x0d) continue;
    if (b < 0x20 || b === 0x7f) return false;
  }
  return true;
}

export type SniffResult =
  | { ok: true; mime: string; extension: string }
  | { ok: false; reason: string };

/**
 * Validates extension allow-list, size and magic bytes. The declared (client) MIME type is never
 * trusted: the returned `mime` comes from the allow-list.
 */
export function sniffFile(fileName: string, bytes: Uint8Array, maxBytes: number): SniffResult {
  if (bytes.length === 0) return { ok: false, reason: 'Le fichier est vide.' };
  if (bytes.length > maxBytes) {
    return { ok: false, reason: `Le fichier dépasse la taille maximale autorisée.` };
  }
  const extension = getExtension(fileName);
  const rule = ALLOWED_FILE_TYPES[extension];
  if (!rule) {
    return {
      ok: false,
      reason: `Type de fichier non autorisé. Extensions acceptées : ${ALLOWED_EXTENSIONS_LABEL}.`,
    };
  }
  const matches =
    (rule.kind === 'pdf' && startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) ||
    (rule.kind === 'png' && startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
    (rule.kind === 'jpeg' && startsWith(bytes, [0xff, 0xd8, 0xff])) ||
    (rule.kind === 'zip' && startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) ||
    (rule.kind === 'text' && looksLikeText(bytes));
  if (!matches) {
    return { ok: false, reason: 'Le contenu du fichier ne correspond pas à son extension.' };
  }
  return { ok: true, mime: rule.mime, extension };
}
