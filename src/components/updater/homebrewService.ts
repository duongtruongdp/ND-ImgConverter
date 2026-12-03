import type { AppUpdateTarget, ReleaseUpdate } from './updateUtils.ts';

export const HOMEBREW_CASK_URL = 'https://raw.githubusercontent.com/duongtruongdp/homebrew-tap/main/Casks/nd-image-converter.rb';
export const HOMEBREW_UPGRADE_COMMAND = 'brew upgrade --cask nd-image-converter';

export type HomebrewAvailability = 'available' | 'pending' | 'unknown' | 'up-to-date';

type CaskMetadata = {
  version: string;
  armUrl: string;
  intelUrl: string;
  armSha256: string;
  intelSha256: string;
};

const stableReleaseAssetUrl = (value: string, version: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && url.hostname === 'github.com'
      && url.pathname.startsWith(`/duongtruongdp/ND-ImgConverter/releases/download/v${version}/`)
      && !url.username
      && !url.password;
  } catch {
    return false;
  }
};

export const parsePublishedCask = (source: string): CaskMetadata | null => {
  const version = source.match(/\bversion\s+"([0-9]+\.[0-9]+\.[0-9]+)"/)?.[1];
  const urls = source.match(/\burl\s+arm:\s+"([^"]+)"\s*,\s*intel:\s+"([^"]+)"/);
  const hashes = source.match(/\bsha256\s+arm:\s+"([0-9a-f]{64})"\s*,\s*intel:\s+"([0-9a-f]{64})"/i);
  if (!version || !urls || !hashes) return null;
  return { version, armUrl: urls[1], intelUrl: urls[2], armSha256: hashes[1].toLowerCase(), intelSha256: hashes[2].toLowerCase() };
};

const fetchWithTimeout = async (fetchImpl: typeof fetch, signal?: AbortSignal) => {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 2500);
  const relay = () => controller.abort();
  signal?.addEventListener('abort', relay, { once: true });
  try {
    const response = await fetchImpl(HOMEBREW_CASK_URL, { signal: controller.signal, headers: { Accept: 'text/plain' } });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Homebrew Tap returned HTTP ${response.status}.`);
    return parsePublishedCask(await response.text());
  } finally {
    globalThis.clearTimeout(timeout);
    signal?.removeEventListener('abort', relay);
  }
};

export const checkHomebrewAvailability = async ({ update, target, fetchImpl = fetch, signal }: { update: ReleaseUpdate | null; target: AppUpdateTarget; fetchImpl?: typeof fetch; signal?: AbortSignal }): Promise<HomebrewAvailability> => {
  if (!update) return 'up-to-date';
  if (target !== 'macos-arm64' && target !== 'macos-x64') return 'unknown';
  try {
    const cask = await fetchWithTimeout(fetchImpl, signal);
    if (!cask) return 'pending';
    const url = target === 'macos-arm64' ? cask.armUrl : cask.intelUrl;
    const sha = target === 'macos-arm64' ? cask.armSha256 : cask.intelSha256;
    return cask.version === update.version && Boolean(sha) && stableReleaseAssetUrl(url, update.version) ? 'available' : 'unknown';
  } catch {
    return 'unknown';
  }
};
