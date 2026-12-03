export const SUPPORTED_VIDEO_EXTENSIONS = ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] as const;

export const supportedVideoPath = (path: string) =>
  /\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(path);

/**
 * macOS accepts UTIs in NSOpenPanel.allowedFileTypes. Using the aggregate
 * movie UTI avoids resolving each extension during the first cold panel
 * presentation. Selected paths are still checked against the app's
 * supported extension list after selection.
 */
export const getVideoDialogFilter = () => ({
  name: 'Video',
  extensions: typeof navigator !== 'undefined' && /Macintosh|Mac OS X/i.test(navigator.userAgent)
    ? ['public.movie']
    : [...SUPPORTED_VIDEO_EXTENSIONS],
});
