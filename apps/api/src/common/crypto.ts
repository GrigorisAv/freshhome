import { createHash, randomBytes, randomInt } from 'node:crypto';
import { INVITE_CODE_ALPHABET } from '@freshhome/shared';

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** 256-bit URL-safe random token. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/** 8 characters from an unambiguous 32-symbol alphabet (40 bits), uniformly sampled. */
export function randomInviteCode(): string {
  let out = '';
  for (let i = 0; i < 8; i++) out += INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)];
  return out;
}
