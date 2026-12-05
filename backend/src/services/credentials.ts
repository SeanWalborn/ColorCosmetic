import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const parameters = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 64, parameters, (error, value) => {
    if (error) reject(error);
    else resolve(value);
  }));
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt-v1:${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}

export async function verifyPassword(password: string, hash?: string | null) {
  const [version, salt, expected] = hash?.split(':') ?? [];
  const valid = version === 'scrypt-v1' && /^[0-9a-f]{32}$/.test(salt) && /^[0-9a-f]{128}$/.test(expected);
  const actual = await derive(password, valid ? Buffer.from(salt, 'hex') : Buffer.alloc(16));
  return valid && timingSafeEqual(actual, Buffer.from(expected, 'hex'));
}

export const makeToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
