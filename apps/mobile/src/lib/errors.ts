import type { TFunction } from 'i18next';
import el from '@/i18n/el';
import { ApiError } from './http';

type ErrorKey = keyof typeof el.errors;

/** Maps any thrown value to a localized, human message. Never shows raw server text. */
export function errorMessage(t: TFunction, e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code in el.errors) return t(`errors.${e.code as ErrorKey}`);
    if (e.status === 429) return t('errors.RATE_LIMITED');
  }
  return t('errors.generic');
}

/** Field-level messages from server validation issues (values are i18n keys like "validation.email"). */
export function fieldErrors(t: TFunction, e: unknown): Record<string, string> {
  if (!(e instanceof ApiError) || !e.issues?.length) return {};
  const out: Record<string, string> = {};
  for (const i of e.issues) {
    const key = i.message.startsWith('validation.') ? i.message.slice('validation.'.length) : null;
    if (key && key in el.validation) out[i.path] = t(`validation.${key as keyof typeof el.validation}`);
  }
  return out;
}
