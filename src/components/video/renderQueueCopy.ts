import { useSettingsStore } from '../../stores/settingsStore';
import { translate } from '../../i18n';

export type RenderQueueLocale = 'en' | 'vi';

export const getRenderQueueLocale = (): RenderQueueLocale => {
  return useSettingsStore.getState().language;
};

export const getRenderQueueCopy = (locale: RenderQueueLocale = getRenderQueueLocale()) => locale === 'vi'
  ? {
      clearAll: translate(locale, 'common.clearAll'),
      confirmTitle: translate(locale, 'queue.confirmClearTitle'),
      confirmMessage: (count: number) => translate(locale, 'queue.confirmClearMessage', { count }),
      cancel: translate(locale, 'common.cancel'),
    }
  : {
      clearAll: translate(locale, 'common.clearAll'),
      confirmTitle: translate(locale, 'queue.confirmClearTitle'),
      confirmMessage: (count: number) => translate(locale, 'queue.confirmClearMessage', { count }),
      cancel: translate(locale, 'common.cancel'),
    };
