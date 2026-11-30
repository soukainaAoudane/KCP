import { describe, expect, it } from 'vitest';
import { detectSecrets } from '../src/secrets.js';

describe('detectSecrets', () => {
  it('flags passwords, keys, tokens and private keys', () => {
    expect(detectSecrets('password: Sup3rSecret!')).toContain('mot de passe');
    expect(detectSecrets('mot de passe = azerty123')).toContain('mot de passe');
    expect(detectSecrets('API_KEY=abcd1234')).toContain('clé API');
    expect(detectSecrets('-----BEGIN RSA PRIVATE KEY-----')).toContain('clé privée');
    expect(detectSecrets('AKIAIOSFODNN7EXAMPLE')).toContain('clé AWS');
    expect(detectSecrets('postgres://admin:hunter2@db.local/app')).toContain('URL avec identifiants');
  });
  it('does not flag ordinary documentation', () => {
    expect(detectSecrets('Pour réinitialiser le mot de passe, contacter le responsable IT.')).toEqual([]);
    expect(detectSecrets('Le budget annuel est de 25 000 MAD', null, undefined)).toEqual([]);
  });
  it('scans several texts at once', () => {
    expect(detectSecrets('titre', 'secret_key: abc')).toContain('clé API');
  });
});
