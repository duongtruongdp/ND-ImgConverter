import { useCallback } from 'react';
import { useSettingsStore } from '../stores/settingsStore';
import { en, type TranslationKey } from './en';
import { vi } from './vi';
import type { Locale } from './types';

const dictionaries = { en, vi } as const;

export const translate = (locale: Locale, key: TranslationKey, values?: Record<string, string | number>) => {
  const template = dictionaries[locale][key] ?? en[key] ?? key;
  return values ? Object.entries(values).reduce((text, [name, value]) => text.split(`{${name}}`).join(String(value)), template) : template;
};

export const useTranslation = () => {
  const locale = useSettingsStore((state) => state.language);
  const setLanguage = useSettingsStore((state) => state.setLanguage);
  const t = useCallback((key: TranslationKey, values?: Record<string, string | number>) => translate(locale, key, values), [locale]);
  return { locale, setLanguage, t };
};

export { en, vi };
export type { Locale } from './types';
export type { TranslationKey } from './en';
