export const SUPPORTED_VIDEO_EXTENSIONS = ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] as const;

export const supportedVideoPath = (path: string) =>
  /\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(path);

export const getVideoDialogFilter = () => ({
  name: 'Video',
  // Tauri's desktop dialog plugin passes these values to rfd as filename
  // extensions. `public.movie` is a UTI, not an extension, so it can make
  // the first NSOpenPanel presentation resolve an invalid filter. Keep the
  // platform-neutral extension filter and validate selected paths below.
  extensions: [...SUPPORTED_VIDEO_EXTENSIONS],
});
