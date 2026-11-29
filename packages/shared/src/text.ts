/** Uppercases and strips diacritics so «Ανάλωση» and «ΑΝΑΛΩΣΗ» compare equal. */
export function normalizeText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}
