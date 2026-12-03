import { open, type OpenDialogOptions } from '@tauri-apps/plugin-dialog';

let activeDialog = false;

/**
 * Serialize native dialogs across workspaces. macOS NSOpenPanel can become
 * unstable when two requests are presented during a workspace transition.
 * The guard is released for both cancellation and native errors.
 */
export const openNativeDialog = async (options: OpenDialogOptions) => {
  if (activeDialog) return null;
  activeDialog = true;
  try {
    return await open(options);
  } finally {
    activeDialog = false;
  }
};

export const isNativeDialogOpen = () => activeDialog;
