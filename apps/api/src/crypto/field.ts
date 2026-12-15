import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Formato do blob: versão(1) | iv(12) | tag(16) | texto cifrado.
 * AES-256-GCM: a tag autentica o conteúdo, então qualquer alteração é detectada.
 */
const VERSION = 1;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + IV_BYTES + TAG_BYTES;

function assertKey(key: Buffer): void {
  if (key.length !== KEY_BYTES) {
    throw new Error(`A chave precisa ter ${KEY_BYTES} bytes.`);
  }
}

function seal(key: Buffer, data: Buffer): Buffer {
  assertKey(key);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), encrypted]);
}

function open(key: Buffer, blob: Buffer): Buffer {
  assertKey(key);
  if (blob.length < HEADER_BYTES || blob.readUInt8(0) !== VERSION) {
    throw new Error('Blob cifrado inválido.');
  }
  const iv = blob.subarray(1, 1 + IV_BYTES);
  const tag = blob.subarray(1 + IV_BYTES, HEADER_BYTES);
  const encrypted = blob.subarray(HEADER_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

/** Gera uma chave de dados aleatória de 32 bytes. */
export function generateDataKey(): Buffer {
  return randomBytes(KEY_BYTES);
}

/** Envelopa a chave de dados do usuário com a chave-mestra. */
export function wrapKey(master: Buffer, dataKey: Buffer): Buffer {
  return seal(master, dataKey);
}

export function unwrapKey(master: Buffer, wrapped: Buffer): Buffer {
  return open(master, wrapped);
}

export function encryptField(key: Buffer, plaintext: string): Buffer {
  return seal(key, Buffer.from(plaintext, 'utf8'));
}

export function decryptField(key: Buffer, blob: Buffer): string {
  return open(key, blob).toString('utf8');
}
