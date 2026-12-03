export type RenderQueueLocale = 'en' | 'vi';

export const getRenderQueueLocale = (): RenderQueueLocale => {
  if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('vi')) return 'vi';
  return 'en';
};

export const getRenderQueueCopy = (locale: RenderQueueLocale = getRenderQueueLocale()) => locale === 'vi'
  ? {
      clearAll: 'Xóa tất cả',
      confirmTitle: 'Xóa hàng đợi render?',
      confirmMessage: (count: number) => `Xóa tất cả ${count} mục khỏi hàng đợi? Các tệp đã render sẽ không bị xóa.`,
      cancel: 'Hủy',
    }
  : {
      clearAll: 'Clear All',
      confirmTitle: 'Clear render queue?',
      confirmMessage: (count: number) => `Remove all ${count} items from the queue? Rendered files will not be deleted.`,
      cancel: 'Cancel',
    };
