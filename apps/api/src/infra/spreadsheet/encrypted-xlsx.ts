import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { readCompoundFile, writeEncryptedCompoundFile } from './compound-file.js';

/**
 * `.xlsx` com senha de abertura, na "cifra ágil" do Excel 2010 em diante ([MS-OFFCRYPTO] §2.3.4.10 a §2.3.4.15):
 * AES-256-CBC e SHA-512, com 100.000 voltas na senha. É o que o próprio Excel grava. O algoritmo é o do formato, não uma
 * escolha da API; o `crypto` do Node faz as contas.
 */
const SPIN_COUNT = 100_000;
/** Teto do formato. */
const MAX_SPIN_COUNT = 10_000_000;
const SEGMENT = 4096;
const BLOCK = 16;
const KEY_BYTES = 32;
const HASH_BYTES = 64;

/** Identificam o uso de cada chave derivada. */
const VERIFIER_INPUT = Buffer.from('fea7d2763b4b9e79', 'hex');
const VERIFIER_HASH = Buffer.from('d7aa0f6d3061344e', 'hex');
const PACKAGE_KEY = Buffer.from('146e0be7abacd0d6', 'hex');
const HMAC_KEY = Buffer.from('5fb2ad010cb9e1f6', 'hex');
const HMAC_VALUE = Buffer.from('a0677f02b22c8433', 'hex');

export class WrongPasswordError extends Error {
  constructor() {
    super('xlsx_wrong_password');
    this.name = 'WrongPasswordError';
  }
}

const sha512 = (...parts: Uint8Array[]) => parts.reduce((hash, part) => hash.update(part), createHash('sha512')).digest();
const uint32 = (value: number) => {
  const out = Buffer.alloc(4);
  out.writeUInt32LE(value);
  return out;
};

function aes(mode: 'encrypt' | 'decrypt', key: Buffer, iv: Buffer, data: Buffer): Buffer {
  const cipher = mode === 'encrypt' ? createCipheriv('aes-256-cbc', key, iv) : createDecipheriv('aes-256-cbc', key, iv);
  cipher.setAutoPadding(false);
  return Buffer.concat([cipher.update(data), cipher.final()]);
}

/** As voltas na senha levam décimos de segundo: cede a vez no caminho, para não parar as outras requisições. */
async function stretch(password: string, salt: Buffer, spinCount: number): Promise<Buffer> {
  let hash = sha512(salt, Buffer.from(password, 'utf16le'));
  for (let i = 0; i < spinCount; i++) {
    hash = sha512(uint32(i), hash);
    if (i % 2000 === 1999) await nextTurn();
  }
  return hash;
}
const keyFor = (stretched: Buffer, purpose: Buffer) => sha512(stretched, purpose).subarray(0, KEY_BYTES);

/** Cada trecho de 4 KiB tem o próprio vetor inicial. */
function segments(mode: 'encrypt' | 'decrypt', key: Buffer, salt: Buffer, data: Buffer): Buffer {
  const out: Buffer[] = [];
  for (let i = 0; i * SEGMENT < data.length; i++) {
    out.push(aes(mode, key, sha512(salt, uint32(i)).subarray(0, BLOCK), data.subarray(i * SEGMENT, (i + 1) * SEGMENT)));
  }
  return Buffer.concat(out);
}

function attributes(xml: string, tag: string): (name: string) => string {
  const element = new RegExp(`<(?:\\w+:)?${tag}\\s[^>]*`).exec(xml)?.[0] ?? '';
  return (name) => {
    const value = new RegExp(`\\s${name}="([^"]*)"`).exec(element)?.[1];
    if (value === undefined) throw new Error(`xlsx_encryption_${tag}_${name}`);
    return value;
  };
}

/** Abre um `.xlsx` com senha. Aceita só a cifra que o Excel usa hoje. */
export async function decryptXlsx(file: Buffer, password: string): Promise<Buffer> {
  const streams = readCompoundFile(file);
  const info = streams.get('EncryptionInfo');
  const encrypted = streams.get('EncryptedPackage');
  if (!info || !encrypted || info.readUInt32LE(0) !== 0x0004_0004) throw new Error('xlsx_encryption_unsupported');
  const xml = info.toString('utf8', 8);
  const data = attributes(xml, 'keyData');
  const own = attributes(xml, 'encryptedKey');
  for (const get of [data, own]) {
    if (get('cipherAlgorithm') !== 'AES' || get('cipherChaining') !== 'ChainingModeCBC' || get('hashAlgorithm') !== 'SHA512' || get('keyBits') !== '256') throw new Error('xlsx_encryption_unsupported');
  }
  const spinCount = Number(own('spinCount'));
  if (!(spinCount >= 0 && spinCount <= MAX_SPIN_COUNT)) throw new Error('xlsx_encryption_unsupported');

  const salt = Buffer.from(own('saltValue'), 'base64');
  const stretched = await stretch(password, salt, spinCount);
  const open = (purpose: Buffer, name: string) => aes('decrypt', keyFor(stretched, purpose), salt, Buffer.from(own(name), 'base64'));
  const input = open(VERIFIER_INPUT, 'encryptedVerifierHashInput');
  if (!sha512(input).equals(open(VERIFIER_HASH, 'encryptedVerifierHashValue').subarray(0, HASH_BYTES))) throw new WrongPasswordError();

  const key = open(PACKAGE_KEY, 'encryptedKeyValue').subarray(0, KEY_BYTES);
  const size = Number(encrypted.readBigUInt64LE(0));
  return segments('decrypt', key, Buffer.from(data('saltValue'), 'base64'), encrypted.subarray(8)).subarray(0, size);
}

/** Fecha um `.xlsx` com senha. Chave e sais novos a cada arquivo. */
export async function encryptXlsx(xlsx: Buffer, password: string): Promise<Buffer> {
  const dataSalt = randomBytes(BLOCK);
  const key = randomBytes(KEY_BYTES);
  const size = Buffer.alloc(8);
  size.writeBigUInt64LE(BigInt(xlsx.length));
  const padding = Buffer.alloc((BLOCK - (xlsx.length % BLOCK)) % BLOCK);
  const encrypted = Buffer.concat([size, segments('encrypt', key, dataSalt, Buffer.concat([xlsx, padding]))]);

  const hmacKey = randomBytes(HASH_BYTES);
  const seal = (purpose: Buffer, value: Buffer) => aes('encrypt', key, sha512(dataSalt, purpose).subarray(0, BLOCK), value).toString('base64');

  const salt = randomBytes(BLOCK);
  const stretched = await stretch(password, salt, SPIN_COUNT);
  const lock = (purpose: Buffer, value: Buffer) => aes('encrypt', keyFor(stretched, purpose), salt, value).toString('base64');
  const verifier = randomBytes(BLOCK);

  const algorithm = `saltSize="${BLOCK}" blockSize="${BLOCK}" keyBits="256" hashSize="${HASH_BYTES}" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512"`;
  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
    '<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password" xmlns:c="http://schemas.microsoft.com/office/2006/keyEncryptor/certificate">' +
    `<keyData ${algorithm} saltValue="${dataSalt.toString('base64')}"/>` +
    `<dataIntegrity encryptedHmacKey="${seal(HMAC_KEY, hmacKey)}" encryptedHmacValue="${seal(HMAC_VALUE, createHmac('sha512', hmacKey).update(encrypted).digest())}"/>` +
    '<keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password">' +
    `<p:encryptedKey spinCount="${SPIN_COUNT}" ${algorithm} saltValue="${salt.toString('base64')}" encryptedVerifierHashInput="${lock(VERIFIER_INPUT, verifier)}" encryptedVerifierHashValue="${lock(VERIFIER_HASH, sha512(verifier))}" encryptedKeyValue="${lock(PACKAGE_KEY, key)}"/>` +
    '</keyEncryptor></keyEncryptors></encryption>';
  return writeEncryptedCompoundFile(Buffer.concat([uint32(0x0004_0004), uint32(0x40), Buffer.from(xml)]), encrypted);
}
