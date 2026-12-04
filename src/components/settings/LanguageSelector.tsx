import { Dropdown } from '../ui/Dropdown';
import { useTranslation } from '../../i18n';
import { LOCALE_OPTIONS, type Locale } from '../../i18n/types';
import { Globe2 } from 'lucide-react';

export const LanguageSelector = ({ compact = false }: { compact?: boolean }) => {
  const { locale, setLanguage, t } = useTranslation();
  return <div className={compact ? 'flex min-w-0 items-center gap-1.5' : 'flex flex-col gap-1.5'}>
    <label htmlFor="app-language" className={compact ? 'sr-only' : 'text-sm font-medium theme-text-primary'}>{t('settings.language')}</label>
    {!compact && <p className="text-xs theme-text-muted">{t('settings.languageDescription')}</p>}
    <Dropdown<Locale> id="app-language" label={t('settings.language')} value={locale} options={LOCALE_OPTIONS} onChange={setLanguage} selectedLabel={compact ? locale.toUpperCase() : undefined} selectedLabelClassName={compact ? 'flex-none' : undefined} leadingIcon={compact ? <Globe2 className="h-3.5 w-3.5 shrink-0 theme-text-muted" aria-hidden="true" /> : undefined} menuClassName={compact ? 'left-auto right-0 min-w-[160px]' : 'min-w-[160px]'} triggerClassName={compact ? 'h-8 w-fit min-w-0 flex-none gap-1 px-2 text-xs' : 'h-10 w-full px-3 text-sm'} />
  </div>;
};
