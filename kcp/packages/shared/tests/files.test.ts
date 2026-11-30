import { describe, expect, it } from 'vitest';
import { getExtension, sanitizeFileName, sniffFile } from '../src/files.js';

const bytes = (...values: number[]) => Uint8Array.from(values);
const pdf = bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34);
const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0);
const jpg = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10);
const zip = bytes(0x50, 0x4b, 0x03, 0x04, 0, 0);
const text = Uint8Array.from(Buffer.from('Bonjour, éléments à transmettre\n'));
const MAX = 1024 * 1024;

describe('sniffFile', () => {
  it('accepts valid files and derives the MIME type from the allow-list', () => {
    expect(sniffFile('guide.pdf', pdf, MAX)).toEqual({ ok: true, mime: 'application/pdf', extension: 'pdf' });
    expect(sniffFile('logo.PNG', png, MAX).ok).toBe(true);
    expect(sniffFile('photo.jpeg', jpg, MAX).ok).toBe(true);
    expect(sniffFile('budget.xlsx', zip, MAX).ok).toBe(true);
    expect(sniffFile('notes.txt', text, MAX).ok).toBe(true);
    expect(sniffFile('liste.csv', text, MAX).ok).toBe(true);
  });
  it('rejects dangerous or unknown extensions', () => {
    for (const name of ['virus.exe', 'page.html', 'logo.svg', 'run.js', 'shell.php', 'a.bat', 'noext', 'x.pdf.exe']) {
      expect(sniffFile(name, pdf, MAX).ok).toBe(false);
    }
  });
  it('rejects content that does not match the extension', () => {
    expect(sniffFile('fake.pdf', png, MAX).ok).toBe(false);
    expect(sniffFile('fake.png', pdf, MAX).ok).toBe(false);
    expect(sniffFile('fake.docx', pdf, MAX).ok).toBe(false);
    expect(sniffFile('fake.jpg', text, MAX).ok).toBe(false);
  });
  it('rejects binary content disguised as text', () => {
    expect(sniffFile('notes.txt', bytes(0x4d, 0x5a, 0x00, 0x03), MAX).ok).toBe(false);
  });
  it('rejects empty and oversized files', () => {
    expect(sniffFile('a.pdf', new Uint8Array(0), MAX).ok).toBe(false);
    expect(sniffFile('a.pdf', pdf, 4).ok).toBe(false);
  });
});

describe('file names', () => {
  it('extracts lowercase extensions', () => {
    expect(getExtension('Rapport.Final.PDF')).toBe('pdf');
    expect(getExtension('.hidden')).toBe('');
    expect(getExtension('C:\\temp\\x.docx')).toBe('docx');
  });
  it('removes paths and unsafe characters', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('C:\\Users\\a\\budget 2026.xlsx')).toBe('budget 2026.xlsx');
    // the '/' in '</script>' is treated as a path separator, so only the last segment survives
    expect(sanitizeFileName('<script>alert(1)</script>.pdf')).toBe('script_.pdf');
    expect(sanitizeFileName('a<b>c|d:e.txt')).toBe('a_b_c_d_e.txt');
    expect(sanitizeFileName('...')).toBe('fichier');
    expect(sanitizeFileName('')).toBe('fichier');
  });
  it('keeps accents and truncates long names while preserving the extension', () => {
    expect(sanitizeFileName('Procédure été.pdf')).toBe('Procédure été.pdf');
    const long = sanitizeFileName(`${'a'.repeat(300)}.pdf`);
    expect(long.length).toBe(120);
    expect(long.endsWith('.pdf')).toBe(true);
  });
});
