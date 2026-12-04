import { useCallback, useEffect, useRef, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Check, CheckCircle2, Copy, Download, ExternalLink, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  type AppUpdateChannel,
  type AppUpdateTarget,
  type ReleaseUpdate,
  isTrustedReleasePageUrl,
  targetFromNativeTriple,
} from './updateUtils';
import {
  checkAppUpdates,
  readAppUpdateChannel,
  writeAppUpdateChannel,
  type AppUpdateCheckState,
} from './appUpdateService';
import { Dropdown } from '../ui/Dropdown';
import { detectInstallationMethod, installationMethodLabel, type InstallationMethod } from './installationMethod';
import { checkHomebrewAvailability, HOMEBREW_UPGRADE_COMMAND, type HomebrewAvailability } from './homebrewService';
import { useTranslation } from '../../i18n';
import { buildDistributionProfile, type DistributionPolicy } from '../../distributionPolicy';

const RELEASES_PAGE = 'https://github.com/duongtruongdp/ND-ImgConverter/releases';
const nativeTarget = async (): Promise<AppUpdateTarget> => {
  try {
    return targetFromNativeTriple(await invoke<string>('get_app_update_target'));
  } catch {
    return 'unknown';
  }
};

const targetLabel = (target: AppUpdateTarget) => {
  if (target === 'macos-arm64') return 'macOS Apple Silicon';
  if (target === 'macos-x64') return 'macOS Intel';
  if (target === 'windows-x64') return 'Windows x64';
  return 'this device';
};

const releasePage = (update: ReleaseUpdate) => isTrustedReleasePageUrl(update.release.html_url) ? update.release.html_url : RELEASES_PAGE;

const updateDestination = (update: ReleaseUpdate) => update.installer?.browser_download_url || releasePage(update);

const statusMessage = (state: AppUpdateCheckState | 'idle' | 'checking', channel: AppUpdateChannel, locale: 'en' | 'vi') => {
  if (locale === 'vi') {
    if (state === 'checking') return 'Đang kiểm tra bản cập nhật…';
    if (state === 'up-to-date') return channel === 'beta' ? 'Không có bản Beta mới hơn.' : 'Ứng dụng đã được cập nhật.';
    if (state === 'update-available') return 'Có phiên bản mới.';
    if (state === 'no-installer') return 'Có phiên bản mới nhưng chưa có bộ cài cho thiết bị này.';
    return 'Chọn kênh rồi kiểm tra bản cập nhật.';
  }
  if (state === 'checking') return 'Checking for updates…';
  if (state === 'up-to-date') return channel === 'beta' ? 'No newer Beta available.' : "You're up to date.";
  if (state === 'update-available') return 'New version available.';
  if (state === 'no-installer') return 'New version available, but no installer for this device.';
  return 'Choose a channel and check for updates.';
};

type UpdatePanelProps = {
  installedVersion: string;
  distributionPolicy?: DistributionPolicy;
};

export const AppUpdatePanel = ({ installedVersion, distributionPolicy }: UpdatePanelProps) => {
  const { locale } = useTranslation();
  if (distributionPolicy?.profile === 'store') {
    return <section className="mt-4 border-t pt-4" style={{ borderColor: 'var(--theme-border)' }}>
      <h3 className="theme-text-primary text-sm font-semibold">{locale === 'vi' ? 'Cập nhật ứng dụng' : 'Application Updates'}</h3>
      <p className="mt-1 text-xs theme-text-muted">{locale === 'vi' ? 'Bản cập nhật ứng dụng được phân phối qua Microsoft Store.' : 'Application updates are delivered through Microsoft Store.'}</p>
    </section>;
  }
  const localized = locale === 'vi' ? {
    installed: 'Phiên bản đang dùng',
    installation: 'Cách cài đặt',
    stableRecommended: 'Stable được khuyến nghị.',
    betaGitHub: 'Bản Beta được phân phối qua GitHub, không qua Cask Stable của Homebrew.',
    brewPending: 'Phiên bản mới đã có trên GitHub. Bản cập nhật Homebrew chưa được công bố.',
    brewUnknown: 'Chưa thể xác minh bản cập nhật Homebrew.',
    copyUpgrade: 'Sao chép lệnh nâng cấp',
    copied: 'Đã sao chép',
    openRelease: 'Mở trang phát hành',
    download: 'Tải bản cập nhật',
    title: 'Cập nhật ứng dụng',
    description: 'Luôn cập nhật ứng dụng mà không thay đổi các bản cập nhật Media Engine.',
    channel: 'Kênh cập nhật',
    check: 'Kiểm tra bản cập nhật',
    checking: 'Đang kiểm tra…',
  } : {
    installed: 'Installed version',
    installation: 'Installation method',
    stableRecommended: 'Stable is recommended.',
    betaGitHub: 'Beta builds are distributed through GitHub, not the Stable Homebrew Cask.',
    brewPending: 'The new version is available on GitHub. The Homebrew update is not yet available.',
    brewUnknown: 'Homebrew update availability could not be verified.',
    copyUpgrade: 'Copy upgrade command',
    copied: 'Copied',
    openRelease: 'Open Release Page',
    download: 'Download Update',
    title: 'Application Updates',
    description: 'Keep the application current without changing Media Engine Updates.',
    channel: 'Update channel',
    check: 'Check for Updates',
    checking: 'Checking…',
  };
  const [channel, setChannel] = useState<AppUpdateChannel>(() => readAppUpdateChannel());
  const [target, setTarget] = useState<AppUpdateTarget>('unknown');
  const [state, setState] = useState<AppUpdateCheckState | 'idle' | 'checking'>('idle');
  const [update, setUpdate] = useState<ReleaseUpdate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [installationMethod, setInstallationMethod] = useState<InstallationMethod>('unknown');
  const [homebrewAvailability, setHomebrewAvailability] = useState<HomebrewAvailability | null>(null);
  const [copiedUpgrade, setCopiedUpgrade] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    let active = true;
    void detectInstallationMethod().then((method) => { if (active) setInstallationMethod(method); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (installationMethod !== 'homebrew' || channel !== 'stable' || !update || !target.startsWith('macos')) return;
    let active = true;
    void checkHomebrewAvailability({ update, target }).then((availability) => { if (active) setHomebrewAvailability(availability); });
    return () => { active = false; };
  }, [channel, installationMethod, target, update]);

  useEffect(() => {
    let active = true;
    void nativeTarget().then((nextTarget) => { if (active) setTarget(nextTarget); });
    return () => { active = false; };
  }, []);

  const changeChannel = (nextChannel: AppUpdateChannel) => {
    setChannel(nextChannel);
    writeAppUpdateChannel(nextChannel);
    setState('idle');
    setUpdate(null);
    setError(null);
    setOpenError(null);
    setHomebrewAvailability(null);
    setCopiedUpgrade(false);
  };

  const checkNow = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setState('checking');
    setError(null);
    setOpenError(null);
    try {
      const resolvedTarget = target === 'unknown' ? await nativeTarget() : target;
      const result = await checkAppUpdates({ currentVersion: installedVersion, target: resolvedTarget, channel });
      if (currentRequest !== requestId.current) return;
      setTarget(resolvedTarget);
      setUpdate(result.update);
      setState(result.state);
      setHomebrewAvailability(null);
    } catch (reason) {
      if (currentRequest !== requestId.current) return;
      setUpdate(null);
      setState('idle');
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [channel, installedVersion, target]);

  const openDownload = async () => {
    if (!update) return;
    try {
      await openUrl(updateDestination(update));
      setOpenError(null);
    } catch (reason) {
      setOpenError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const openReleasePage = async () => {
    if (!update) return;
    try {
      await openUrl(releasePage(update));
      setOpenError(null);
    } catch (reason) {
      setOpenError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const copyUpgradeCommand = async () => {
    try {
      await navigator.clipboard.writeText(HOMEBREW_UPGRADE_COMMAND);
      setCopiedUpgrade(true);
      window.setTimeout(() => setCopiedUpgrade(false), 1800);
    } catch (reason) {
      setOpenError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const homebrewManaged = installationMethod === 'homebrew';
  const homebrewUpdateAvailable = homebrewManaged && channel === 'stable' && homebrewAvailability === 'available';
  const CopyUpgradeIcon = copiedUpgrade ? Check : Copy;

  return <section className="about-section mt-6 border-t pt-5" style={{ borderColor: 'var(--theme-border)' }} aria-labelledby="app-updates-title">
    <div className="mb-3 flex items-center gap-2"><div className="rounded-lg bg-blue-500/10 p-2 text-blue-500"><Sparkles className="h-4 w-4" /></div><div><h3 id="app-updates-title" className="text-base font-semibold theme-text-primary">{localized.title}</h3><p className="mt-0.5 text-xs theme-text-muted">{localized.description}</p></div></div>
    <div className="about-update-panel rounded-xl border p-4">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(210px,0.8fr)] sm:items-center">
        <div><p className="text-sm theme-text-secondary">{localized.installation}</p><p className="mt-1 text-sm font-medium theme-text-primary">{target.startsWith('macos') ? (locale === 'vi' && installationMethod === 'development' ? 'Bản phát triển' : installationMethodLabel(installationMethod)) : installationMethodLabel(installationMethod)}</p></div>
        <div className="sm:text-right"><label className="mb-1.5 block text-sm theme-text-secondary" htmlFor="app-update-channel">{localized.channel}</label><Dropdown id="app-update-channel" label={localized.channel} value={channel} onChange={changeChannel} triggerClassName="h-10 w-full px-3 text-sm" options={[{ value: 'stable', label: 'Stable' }, { value: 'beta', label: 'Beta' }]} /><p className="mt-1.5 text-xs theme-text-muted">{localized.stableRecommended}</p></div>
      </div>
      <button type="button" onClick={() => void checkNow()} disabled={state === 'checking'} className="app-primary-action mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium disabled:opacity-60">
        {state === 'checking' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        {state === 'checking' ? localized.checking : localized.check}
      </button>
    </div>
    {(error || state === 'checking' || state === 'up-to-date') && <p role="status" className={`mt-3 flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm ${error ? 'theme-error bg-red-500/5' : state === 'up-to-date' ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/5' : 'theme-text-muted bg-blue-500/5'}`}>
      {state === 'checking' && !error && <Loader2 className="h-4 w-4 animate-spin" />}{state === 'up-to-date' && !error && <CheckCircle2 className="h-4 w-4" />}{error ? `${locale === 'vi' ? 'Không thể kiểm tra cập nhật' : "Couldn't check for updates"}: ${error}` : statusMessage(state, channel, locale)}
    </p>}
    {update && <div className="mt-2 rounded-lg border border-blue-500/20 bg-blue-500/5 px-2.5 py-2 text-[11px]">
      <div className="flex items-center gap-1.5 theme-text-primary"><CheckCircle2 className="h-3.5 w-3.5 text-blue-400" /> v{update.version}</div>
      {update.releaseNotes && <p className="mt-1 leading-relaxed theme-text-secondary">{update.releaseNotes}</p>}
      {update.checksumAsset && <p className="mt-1 theme-text-muted">SHA-256 manifest available.</p>}
      {state === 'no-installer' && <p className="mt-1 theme-text-muted">{locale === 'vi' ? 'Không có bộ cài cho thiết bị này. Mở trang phát hành để xem các bản tải xuống.' : 'No installer for this device. Open the release page to review available downloads.'}</p>}
      {homebrewManaged && channel === 'beta' && <p className="mt-1 theme-text-muted">{localized.betaGitHub}</p>}
      {homebrewManaged && channel === 'stable' && homebrewAvailability === 'pending' && <p className="mt-1 theme-text-muted">{localized.brewPending}</p>}
      {homebrewManaged && channel === 'stable' && homebrewAvailability === 'unknown' && <p className="mt-1 theme-text-muted">{localized.brewUnknown}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {homebrewUpdateAvailable ? <button type="button" onClick={() => void copyUpgradeCommand()} className="app-primary-action flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium"><CopyUpgradeIcon className="h-3 w-3" />{copiedUpgrade ? localized.copied : localized.copyUpgrade}</button> : <button type="button" onClick={() => void (homebrewManaged ? openReleasePage() : openDownload())} className="app-primary-action flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium">{state === 'no-installer' || homebrewManaged ? <ExternalLink className="h-3 w-3" /> : <Download className="h-3 w-3" />}{state === 'no-installer' || homebrewManaged ? localized.openRelease : localized.download}</button>}
        {homebrewUpdateAvailable && <button type="button" onClick={() => void openReleasePage()} className="theme-surface-control flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium"><ExternalLink className="h-3 w-3" /> {localized.openRelease}</button>}
      </div>
      {openError && <p className="mt-2 break-words theme-error">Couldn’t open the download: {openError}</p>}
    </div>}
  </section>;
};

let automaticCheckStarted = false;

export const UpdateChecker = () => {
  const { locale } = useTranslation();
  const [storeProfile, setStoreProfile] = useState(false);
  const [update, setUpdate] = useState<ReleaseUpdate | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    void invoke<DistributionPolicy>('get_distribution_policy').then((policy) => setStoreProfile(policy.profile === 'store')).catch(() => undefined);
  }, []);

  useEffect(() => {
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (buildDistributionProfile === 'store') return;
    if (automaticCheckStarted) return;
    automaticCheckStarted = true;
    const controller = new AbortController();
    const checkOnce = async () => {
      try {
        const [currentVersion, target] = await Promise.all([getVersion(), nativeTarget()]);
        if (controller.signal.aborted) return;
        const result = await checkAppUpdates({ currentVersion, target, channel: readAppUpdateChannel() });
        if (mounted.current && result.update) {
          setUpdate(result.update);
          setIsOpen(true);
        }
      } catch (reason) {
        if (!controller.signal.aborted) console.debug('Application update check failed:', reason);
      }
    };
    const timer = setTimeout(() => { void checkOnce(); }, 800);
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);

  if (storeProfile || !isOpen || !update) return null;
  const hasInstaller = Boolean(update.installer);
  return <div className="theme-surface-elevated fixed right-6 top-14 z-50 max-w-sm select-none rounded-2xl border border-blue-500/40 p-4 shadow-2xl backdrop-blur-xl">
      <div className="flex items-start justify-between gap-3">
      <div className="flex items-center gap-2"><div className="rounded-lg bg-blue-500/20 p-1.5 text-blue-400"><Sparkles className="h-4 w-4" /></div><div><h4 className="theme-text-primary text-xs font-semibold">{locale === 'vi' ? 'Có bản cập nhật' : 'Update Available'}</h4><p className="mt-0.5 text-[11px] theme-text-secondary">v<span className="font-mono font-medium text-blue-400">{update.version}</span> · {targetLabel(update.target)}.</p></div></div>
      <button type="button" aria-label={locale === 'vi' ? 'Đóng thông báo cập nhật' : 'Close update notice'} onClick={() => setIsOpen(false)} className="p-1 theme-text-muted hover:theme-text-primary"><X className="h-3.5 w-3.5" /></button>
    </div>
    {update.releaseNotes && <p className="mt-3 text-[11px] leading-relaxed theme-text-secondary">{update.releaseNotes}</p>}
    {!hasInstaller && <p className="mt-2 text-[10px] leading-relaxed theme-text-muted">{locale === 'vi' ? 'Không có bộ cài cho thiết bị này. Mở trang phát hành để chọn bản tải xuống khác.' : 'No installer for this device. Open the release page to choose another download.'}</p>}
    <button type="button" onClick={() => void openUrl(updateDestination(update)).catch((reason) => console.debug('Failed to open update:', reason))} className="app-primary-action mt-3 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-medium">
      {hasInstaller ? <Download className="h-3 w-3" /> : <ExternalLink className="h-3 w-3" />}
      {hasInstaller ? (locale === 'vi' ? 'Tải bản cập nhật' : 'Download Update') : (locale === 'vi' ? 'Mở trang phát hành' : 'Open Release Page')}
    </button>
  </div>;
};
