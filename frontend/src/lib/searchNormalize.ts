/**
 * Normalizes text for case- and diacritic-insensitive search so Turkish
 * characters match their ASCII equivalents (e.g. "banvit" matches "BANVİT",
 * "sisecam" matches "ŞİŞECAM"). Plain `toLowerCase()` turns "İ" into "i" + a
 * combining dot, which silently breaks `.includes()` matches.
 */
export function normalizeSearch(value: string | null | undefined): string {
  return (value ?? '')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i');
}
