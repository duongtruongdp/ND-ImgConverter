export type ShortcutScope = 'app' | 'converter' | 'video' | 'video-converter' | 'grab-stills' | 'video-downloader';
export type ShortcutActionId =
  | 'general.openShortcutReference'
  | 'general.openFiles'
  | 'general.startBatch'
  | 'general.clearBatch'
  | 'video.playPause'
  | 'video.previousFrame'
  | 'video.nextFrame'
  | 'video.setIn'
  | 'video.setOut'
  | 'video.zoomIn'
  | 'video.zoomOut'
  | 'video.fitTimeline'
  | 'video.homeSelection'
  | 'video.endSelection'
  | 'video.addGifClip'
  | 'video.goToIn'
  | 'video.goToOut'
  | 'video.addVideos'
  | 'video.previousSource'
  | 'video.nextSource'
  | 'video.backTenFrames'
  | 'video.forwardTenFrames'
  | 'video.render'
  | 'video.grabStill'
  | 'queue.clearAll'
  | 'queue.clearCompleted'
  | 'queue.addToQueue'
  | 'queue.renderAll'
  | 'queue.retryFailed'
  | 'queue.cancel'
  | 'queue.removeItem'
  | 'downloader.analyze'
  | 'downloader.downloadSelected'
  | 'downloader.downloadAll'
  | 'downloader.retryFailed'
  | 'downloader.cancelDownload';

export type GlobalShortcutActionId =
  | 'global.showApplication'
  | 'global.openShortcuts'
  | 'global.openReference';

export type ShortcutAction = {
  id: ShortcutActionId;
  category: 'General' | 'Playback' | 'Timeline' | 'Render Queue' | 'Downloader';
  label: { en: string; vi: string };
  scopes: ShortcutScope[];
  defaultBinding: string | null;
  customizable: boolean;
  repeatable?: boolean;
  visible?: boolean;
};

export type GlobalShortcutAction = {
  id: GlobalShortcutActionId;
  label: { en: string; vi: string };
};

export const GLOBAL_SHORTCUT_ACTIONS: GlobalShortcutAction[] = [
  { id: 'global.showApplication', label: { en: 'Show / Focus ND Image Converter', vi: 'Hiện / đưa ND Image Converter lên trước' } },
  { id: 'global.openShortcuts', label: { en: 'Open Keyboard Shortcuts', vi: 'Mở phím tắt bàn phím' } },
  { id: 'global.openReference', label: { en: 'Open Quick Shortcut Reference', vi: 'Mở bảng phím tắt nhanh' } },
];

export const SHORTCUT_ACTIONS: ShortcutAction[] = [
  { id: 'general.openShortcutReference', category: 'General', label: { en: 'Open quick shortcut reference', vi: 'Mở bảng phím tắt nhanh' }, scopes: ['app'], defaultBinding: 'Mod+Shift+K', customizable: true },
  { id: 'general.openFiles', category: 'General', label: { en: 'Open files', vi: 'Mở tệp' }, scopes: ['converter'], defaultBinding: 'Mod+O', customizable: true },
  { id: 'general.startBatch', category: 'General', label: { en: 'Convert files', vi: 'Chuyển đổi tệp' }, scopes: ['converter'], defaultBinding: 'Mod+Enter', customizable: true },
  { id: 'general.clearBatch', category: 'General', label: { en: 'Clear image queue', vi: 'Xóa hàng đợi ảnh' }, scopes: ['converter'], defaultBinding: 'Mod+Backspace', customizable: true },
  { id: 'video.playPause', category: 'Playback', label: { en: 'Play / Pause', vi: 'Phát / Tạm dừng' }, scopes: ['video', 'grab-stills'], defaultBinding: 'Space', customizable: true },
  { id: 'video.previousFrame', category: 'Playback', label: { en: 'Previous frame', vi: 'Khung hình trước' }, scopes: ['video', 'grab-stills'], defaultBinding: 'ArrowLeft', customizable: true, repeatable: true },
  { id: 'video.nextFrame', category: 'Playback', label: { en: 'Next frame', vi: 'Khung hình tiếp theo' }, scopes: ['video', 'grab-stills'], defaultBinding: 'ArrowRight', customizable: true, repeatable: true },
  { id: 'video.setIn', category: 'Timeline', label: { en: 'Set In point', vi: 'Đặt điểm In' }, scopes: ['video'], defaultBinding: 'I', customizable: true },
  { id: 'video.setOut', category: 'Timeline', label: { en: 'Set Out point', vi: 'Đặt điểm Out' }, scopes: ['video'], defaultBinding: 'O', customizable: true },
  { id: 'video.zoomIn', category: 'Timeline', label: { en: 'Zoom timeline in', vi: 'Phóng to timeline' }, scopes: ['video'], defaultBinding: '1', customizable: true },
  { id: 'video.zoomOut', category: 'Timeline', label: { en: 'Zoom timeline out', vi: 'Thu nhỏ timeline' }, scopes: ['video'], defaultBinding: '2', customizable: true },
  { id: 'video.fitTimeline', category: 'Timeline', label: { en: 'Fit timeline', vi: 'Vừa timeline' }, scopes: ['video'], defaultBinding: 'Shift+1', customizable: true },
  { id: 'video.homeSelection', category: 'Timeline', label: { en: 'Seek to In point (legacy)', vi: 'Tới điểm In (cũ)' }, scopes: ['video'], defaultBinding: 'Home', customizable: true, visible: false },
  { id: 'video.endSelection', category: 'Timeline', label: { en: 'Seek to Out point (legacy)', vi: 'Tới điểm Out (cũ)' }, scopes: ['video'], defaultBinding: 'End', customizable: true, visible: false },
  { id: 'video.addGifClip', category: 'Render Queue', label: { en: 'Add GIF clip (legacy)', vi: 'Thêm clip GIF (cũ)' }, scopes: ['video'], defaultBinding: 'Enter', customizable: true, visible: false },
  { id: 'video.goToIn', category: 'Timeline', label: { en: 'Go to In point', vi: 'Tới điểm In' }, scopes: ['video'], defaultBinding: 'Shift+I', customizable: true },
  { id: 'video.goToOut', category: 'Timeline', label: { en: 'Go to Out point', vi: 'Tới điểm Out' }, scopes: ['video'], defaultBinding: 'Shift+O', customizable: true },
  { id: 'video.addVideos', category: 'General', label: { en: 'Add videos', vi: 'Thêm video' }, scopes: ['video'], defaultBinding: 'Mod+O', customizable: true },
  { id: 'video.previousSource', category: 'Playback', label: { en: 'Previous source', vi: 'Nguồn trước' }, scopes: ['video'], defaultBinding: 'Shift+PageUp', customizable: true },
  { id: 'video.nextSource', category: 'Playback', label: { en: 'Next source', vi: 'Nguồn tiếp theo' }, scopes: ['video'], defaultBinding: 'Shift+PageDown', customizable: true },
  { id: 'video.backTenFrames', category: 'Playback', label: { en: 'Backward 10 frames', vi: 'Lùi 10 khung hình' }, scopes: ['video', 'grab-stills'], defaultBinding: 'Shift+ArrowLeft', customizable: true, repeatable: true },
  { id: 'video.forwardTenFrames', category: 'Playback', label: { en: 'Forward 10 frames', vi: 'Tiến 10 khung hình' }, scopes: ['video', 'grab-stills'], defaultBinding: 'Shift+ArrowRight', customizable: true, repeatable: true },
  { id: 'video.render', category: 'Render Queue', label: { en: 'Render selected item', vi: 'Render mục đã chọn' }, scopes: ['video'], defaultBinding: 'Mod+R', customizable: true },
  { id: 'video.grabStill', category: 'Render Queue', label: { en: 'Grab still', vi: 'Chụp khung hình' }, scopes: ['grab-stills'], defaultBinding: 'G', customizable: true },
  { id: 'queue.clearAll', category: 'Render Queue', label: { en: 'Clear render queue', vi: 'Xóa hàng đợi render' }, scopes: ['video', 'video-converter'], defaultBinding: null, customizable: true },
  { id: 'queue.clearCompleted', category: 'Render Queue', label: { en: 'Clear completed', vi: 'Xóa mục đã hoàn tất' }, scopes: ['video', 'video-converter'], defaultBinding: null, customizable: true },
  { id: 'queue.addToQueue', category: 'Render Queue', label: { en: 'Add to queue', vi: 'Thêm vào hàng đợi' }, scopes: ['video'], defaultBinding: 'Mod+Enter', customizable: true },
  { id: 'queue.renderAll', category: 'Render Queue', label: { en: 'Render all', vi: 'Render tất cả' }, scopes: ['video', 'video-converter'], defaultBinding: 'Mod+Shift+R', customizable: true },
  { id: 'queue.retryFailed', category: 'Render Queue', label: { en: 'Retry failed renders', vi: 'Thử lại render lỗi' }, scopes: ['video'], defaultBinding: null, customizable: true },
  { id: 'queue.cancel', category: 'Render Queue', label: { en: 'Cancel render', vi: 'Hủy render' }, scopes: ['video'], defaultBinding: null, customizable: true },
  { id: 'queue.removeItem', category: 'Render Queue', label: { en: 'Remove selected item', vi: 'Xóa mục đã chọn' }, scopes: ['video'], defaultBinding: null, customizable: true },
  { id: 'downloader.analyze', category: 'Downloader', label: { en: 'Analyze URL', vi: 'Phân tích URL' }, scopes: ['video-downloader'], defaultBinding: null, customizable: true },
  { id: 'downloader.downloadSelected', category: 'Downloader', label: { en: 'Download selected', vi: 'Tải mục đã chọn' }, scopes: ['video-downloader'], defaultBinding: null, customizable: true },
  { id: 'downloader.downloadAll', category: 'Downloader', label: { en: 'Download all', vi: 'Tải tất cả' }, scopes: ['video-downloader'], defaultBinding: null, customizable: true },
  { id: 'downloader.retryFailed', category: 'Downloader', label: { en: 'Retry failed downloads', vi: 'Thử lại tải lỗi' }, scopes: ['video-downloader'], defaultBinding: null, customizable: true },
  { id: 'downloader.cancelDownload', category: 'Downloader', label: { en: 'Cancel download', vi: 'Hủy tải xuống' }, scopes: ['video-downloader'], defaultBinding: null, customizable: true },
];

export const getShortcutAction = (id: ShortcutActionId) => SHORTCUT_ACTIONS.find((action) => action.id === id);

export const getShortcutLocale = (): 'en' | 'vi' => {
  try {
    const raw = localStorage.getItem('nd-image-converter-settings');
    const language = raw ? (JSON.parse(raw) as { state?: { language?: string } }).state?.language : null;
    return language === 'vi' ? 'vi' : 'en';
  } catch {
    return 'en';
  }
};

export const getShortcutLabel = (id: ShortcutActionId, locale = getShortcutLocale()) => getShortcutAction(id)?.label[locale] ?? id;
