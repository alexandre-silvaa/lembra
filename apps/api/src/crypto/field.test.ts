import { describe, expect, it } from 'vitest';
import { decryptField, encryptField, generateDataKey, unwrapKey, wrapKey } from './field.js';

describe('criptografia de campos', () => {
  it('cifra e decifra (inclui acentos e emoji)', () => {
    const k = generateDataKey();
    expect(decryptField(k, encryptField(k, 'Café ☕ 😀'))).toBe('Café ☕ 😀');
  });

  it('o mesmo texto gera blobs diferentes (IV aleatório)', () => {
    const k = generateDataKey();
    expect(encryptField(k, 'a').equals(encryptField(k, 'a'))).toBe(false);
  });

  it('o blob não contém o texto original', () => {
    const k = generateDataKey();
    expect(encryptField(k, 'segredo-visivel').toString('utf8')).not.toContain('segredo-visivel');
  });

  it('blob adulterado lança erro', () => {
    const k = generateDataKey();
    const blob = encryptField(k, 'x');
    const last = blob.length - 1;
    blob.writeUInt8(blob.readUInt8(last) ^ 1, last);
    expect(() => decryptField(k, blob)).toThrow();
  });

  it('chave errada lança erro', () => {
    expect(() => decryptField(generateDataKey(), encryptField(generateDataKey(), 'x'))).toThrow();
  });

  it('blob truncado ou com versão desconhecida lança erro', () => {
    const k = generateDataKey();
    expect(() => decryptField(k, Buffer.alloc(5))).toThrow();
    const blob = encryptField(k, 'x');
    blob.writeUInt8(9, 0);
    expect(() => decryptField(k, blob)).toThrow();
  });

  it('recusa chave que não tem 32 bytes', () => {
    expect(() => encryptField(Buffer.alloc(16), 'x')).toThrow();
  });

  it('gera chaves de dados de 32 bytes e diferentes entre si', () => {
    const a = generateDataKey();
    expect(a).toHaveLength(32);
    expect(a.equals(generateDataKey())).toBe(false);
  });

  it('wrap/unwrap devolve a mesma chave e falha com outra mestra', () => {
    const master = generateDataKey();
    const dataKey = generateDataKey();
    expect(unwrapKey(master, wrapKey(master, dataKey)).equals(dataKey)).toBe(true);
    expect(() => unwrapKey(generateDataKey(), wrapKey(master, dataKey))).toThrow();
  });
});
