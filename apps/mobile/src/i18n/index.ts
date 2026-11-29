import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { SupportedLocale } from '@freshhome/shared';
import el from './el';
import en from './en';

export const resources = { el: { translation: el }, en: { translation: en } } as const;

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof el };
  }
}

/**
 * Greek is the product's primary language: it is the default for everyone, and
 * English is used only when the person picks it (Profile → Language) or their
 * account locale is English. The device language is deliberately not used.
 */
export function deviceLocale(): SupportedLocale {
  return 'el';
}

/** Device region info is still useful for hints (not for choosing the UI language). */
export const deviceRegion = () => getLocales()[0]?.regionCode ?? null;

void i18n.use(initReactI18next).init({
  resources,
  lng: 'el',
  fallbackLng: 'el',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function setLanguage(locale: SupportedLocale): void {
  if (i18n.language !== locale) void i18n.changeLanguage(locale);
}

/** Locale tag for Intl formatting: el-GR / en-GB (European formats in both). */
export function intlLocale(): string {
  return i18n.language === 'en' ? 'en-GB' : 'el-GR';
}

export default i18n;
