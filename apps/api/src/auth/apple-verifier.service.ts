import { createPublicKey, verify as cryptoVerify, type JsonWebKey } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { Errors } from '../common/errors.js';

interface AppleJwk extends JsonWebKey {
  kid: string;
  alg: string;
}

export interface AppleIdentity {
  subject: string;
  email: string | null;
  emailVerified: boolean;
}

const APPLE_ISSUER = 'https://appleid.apple.com';
const APPLE_KEYS_URL = 'https://appleid.apple.com/auth/keys';

/** Verifies Sign in with Apple identity tokens (RS256 JWT) against Apple's published JWKS. */
@Injectable()
export class AppleVerifierService {
  private keys: { fetchedAt: number; keys: AppleJwk[] } | null = null;

  constructor(@Inject(ENV) private readonly env: Env) {}

  get isConfigured(): boolean {
    return !!this.env.APPLE_BUNDLE_ID;
  }

  async verify(identityToken: string): Promise<AppleIdentity> {
    if (!this.env.APPLE_BUNDLE_ID) throw Errors.appleNotConfigured();
    const parts = identityToken.split('.');
    if (parts.length !== 3) throw Errors.appleTokenInvalid();
    const [h, p, s] = parts as [string, string, string];
    let header: { kid?: string; alg?: string };
    let payload: { iss?: string; aud?: string; exp?: number; sub?: string; email?: string; email_verified?: boolean | string };
    try {
      header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
      payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    } catch {
      throw Errors.appleTokenInvalid();
    }
    if (header.alg !== 'RS256' || !header.kid) throw Errors.appleTokenInvalid();
    const jwk = await this.findKey(header.kid);
    if (!jwk) throw Errors.appleTokenInvalid();
    const ok = cryptoVerify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'));
    if (!ok) throw Errors.appleTokenInvalid();
    if (payload.iss !== APPLE_ISSUER || payload.aud !== this.env.APPLE_BUNDLE_ID) throw Errors.appleTokenInvalid();
    if (!payload.exp || payload.exp * 1000 < Date.now() || !payload.sub) throw Errors.appleTokenInvalid();
    return {
      subject: payload.sub,
      email: payload.email?.toLowerCase() ?? null,
      emailVerified: payload.email_verified === true || payload.email_verified === 'true',
    };
  }

  private async findKey(kid: string): Promise<AppleJwk | undefined> {
    const fresh = this.keys && Date.now() - this.keys.fetchedAt < 3_600_000;
    if (!fresh || !this.keys!.keys.some((k) => k.kid === kid)) {
      const res = await fetch(APPLE_KEYS_URL);
      if (!res.ok) throw Errors.appleTokenInvalid();
      const body = (await res.json()) as { keys: AppleJwk[] };
      this.keys = { fetchedAt: Date.now(), keys: body.keys };
    }
    return this.keys!.keys.find((k) => k.kid === kid);
  }
}
