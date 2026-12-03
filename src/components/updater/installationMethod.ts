import { invoke } from '@tauri-apps/api/core';

export type InstallationMethod = 'homebrew' | 'direct' | 'development' | 'unknown';

export const installationMethodLabel = (method: InstallationMethod) => ({
  homebrew: 'Homebrew',
  direct: 'Direct download',
  development: 'Development build',
  unknown: 'Unknown',
}[method]);

export const detectInstallationMethod = async (): Promise<InstallationMethod> => {
  try {
    const method = await invoke<string>('get_installation_method');
    return method === 'homebrew' || method === 'direct' || method === 'development' ? method : 'unknown';
  } catch {
    return 'unknown';
  }
};
