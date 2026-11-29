/**
 * Uppercase for overlines/section labels. Greek typography drops the tonos in
 * all-caps (ΚΥΡΙΑΚΗ, not ΚΥΡΙΑΚΉ), which CSS/RN textTransform does not do reliably.
 */
export function overlineCase(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[́͂̈́]/g, '') // tonos/perispomeni, keep dialytika (Ϊ, Ϋ)
    .normalize('NFC')
    .toLocaleUpperCase('el-GR');
}
