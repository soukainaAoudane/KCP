import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { isValidCsrfToken, issueCsrfToken } from '../../src/lib/csrf.js';
import { dummyVerify, hashPassword, verifyPassword } from '../../src/lib/password.js';
import { randomToken, safeEqual, sha256Hex } from '../../src/lib/tokens.js';
import { LocalStorage } from '../../src/storage/storage.js';

describe('password hashing (scrypt)', () => {
  it('verifies the right password and rejects a wrong one', async () => {
    const hash = await hashPassword('Correct-Horse-9');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('Correct-Horse-9', hash)).toBe(true);
    expect(await verifyPassword('correct-horse-9', hash)).toBe(false);
  });
  it('salts every hash', async () => {
    expect(await hashPassword('same-password-1')).not.toBe(await hashPassword('same-password-1'));
  });
  it('rejects malformed or tampered hashes without throwing', async () => {
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$abc$8$1$AAAA$AAAA')).toBe(false);
    expect(await verifyPassword('x', `scrypt$${2 ** 30}$8$1$AAAA$AAAA`)).toBe(false);
  });
  it('dummyVerify never throws', async () => {
    await dummyVerify('anything');
  });
});

describe('CSRF tokens', () => {
  const secret = 'unit-test-secret-unit-test-secret-1234';
  it('accepts tokens it issued', () => {
    expect(isValidCsrfToken(secret, issueCsrfToken(secret))).toBe(true);
  });
  it('rejects tokens signed with another secret or tampered with', () => {
    const token = issueCsrfToken(secret);
    expect(isValidCsrfToken('another-secret-another-secret-123456', token)).toBe(false);
    const [raw, sig] = token.split('.');
    expect(isValidCsrfToken(secret, `${raw}x.${sig}`)).toBe(false);
  });
  it('rejects malformed values', () => {
    for (const bad of ['', 'abc', 'a.b.c', '.', 'a.']) expect(isValidCsrfToken(secret, bad)).toBe(false);
  });
});

describe('tokens', () => {
  it('generates unguessable unique tokens and stable hashes', () => {
    const a = randomToken();
    expect(a.length).toBeGreaterThan(40);
    expect(a).not.toBe(randomToken());
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('safeEqual compares in constant time semantics', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('LocalStorage', () => {
  const orgId = '123e4567-e89b-12d3-a456-426614174000';
  const key = `${orgId}/${'a'.repeat(32)}`;
  let dir: string | undefined;
  const make = async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'kcp-storage-'));
    return new LocalStorage(dir);
  };
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('stores, reads and deletes private files', async () => {
    const storage = await make();
    await storage.put(key, Buffer.from('hello'));
    expect((await storage.get(key)).toString()).toBe('hello');
    await storage.delete(key);
    await expect(storage.get(key)).rejects.toThrow();
  });
  it('refuses path traversal and malformed keys', async () => {
    const storage = await make();
    for (const bad of ['../../etc/passwd', `${orgId}/../../x`, '/etc/passwd', 'a/b', `${orgId}/${'g'.repeat(32)}`]) {
      await expect(storage.get(bad)).rejects.toThrow();
      await expect(storage.put(bad, Buffer.from('x'))).rejects.toThrow();
    }
  });
  it('never overwrites an existing object', async () => {
    const storage = await make();
    await storage.put(key, Buffer.from('one'));
    await expect(storage.put(key, Buffer.from('two'))).rejects.toThrow();
  });
});
