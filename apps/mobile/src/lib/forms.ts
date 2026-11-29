import type { TFunction } from 'i18next';
import type { z } from 'zod';
import el from '@/i18n/el';

/** Client-side validation with the same zod schemas the server enforces. Returns localized field errors. */
export function validate<S extends z.ZodType>(
  t: TFunction,
  schema: S,
  value: unknown,
): { ok: true; data: z.output<S> } | { ok: false; errors: Record<string, string> } {
  const r = schema.safeParse(value);
  if (r.success) return { ok: true, data: r.data };
  const errors: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const path = issue.path.join('.');
    if (errors[path]) continue;
    const key = issue.message.startsWith('validation.') ? issue.message.slice('validation.'.length) : '';
    errors[path] = key in el.validation ? t(`validation.${key as keyof typeof el.validation}`) : t('validation.required');
  }
  return { ok: false, errors };
}
