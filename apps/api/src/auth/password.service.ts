import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

/** Argon2id with OWASP-recommended parameters (19 MiB, t=2, p=1). */
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  private dummyHash: Promise<string> | null = null;

  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  async verify(hashValue: string | null | undefined, password: string): Promise<boolean> {
    if (!hashValue) {
      // Equalize timing for unknown users / passwordless accounts.
      this.dummyHash ??= hash('freshhome-timing-equalizer', OPTIONS);
      await verify(await this.dummyHash, password).catch(() => false);
      return false;
    }
    try {
      return await verify(hashValue, password);
    } catch {
      return false;
    }
  }
}
