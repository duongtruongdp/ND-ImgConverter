import React, { useEffect, useState, useCallback, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import { 
  Upload, 
  Trash2, 
  Play, 
  Square, 
  Loader2, 
  CheckCircle2, 
  AlertCircle, 
  Image as ImageIcon, 
  Plus, 
  FolderOpen, 
  ExternalLink, 
  ArrowRight, 
  Eye, 
  ChevronDown,
  ArrowLeft,
  Boxes,
  GitBranch,
  MessageCircle,
  Scale,
  Sun, Moon, Keyboard, CircleHelp, Power, Cpu, RefreshCw, Info, Sparkles
} from 'lucide-react';
import { useFileStore } from './stores/fileStore';
import { useSettingsStore, DEFAULT_PRESETS } from './stores/settingsStore';
import { ComparisonModal } from './components/comparison/ComparisonModal';
import { AutomationTab } from './components/automation/AutomationTab';
import { QualityAnalyzerPill } from './components/analyzer/QualityAnalyzerPill';
import { WatermarkAndMetaPanel } from './components/WatermarkAndMetaPanel/WatermarkAndMetaPanel';
import { AppUpdatePanel, UpdateChecker } from './components/updater/UpdateChecker';
import { VideoToGifTab } from './components/video/VideoToGifTab';
import { gifPaletteColorsForQuality } from './components/video/gifQuality';
import { VideoConverterTab } from './components/video/VideoConverterTab';
import { GrabStillsTab } from './components/video/GrabStillsTab';
import { VideoDownloaderTab } from './components/video/VideoDownloaderTab';
import { RuntimeDiagnostics } from './components/settings/RuntimeDiagnostics';
import { MediaEngines } from './components/settings/MediaEngines';
import { EngineUpdateNotice } from './components/settings/EngineUpdateNotice';
import { DeveloperSupportSection } from '@nd-developer-support';
import { LanguageSelector } from './components/settings/LanguageSelector';
import { useTranslation } from './i18n';
import { useDistributionPolicy } from './distributionPolicy';
import { KeyboardShortcutsManager } from './components/settings/KeyboardShortcutsManager';
import { openNativeDialog } from './components/ui/nativeDialog';
import { getShortcutLabel, getShortcutLocale } from './shortcuts/shortcutRegistry';
import { targetFromNativeTriple, type AppUpdateTarget } from './components/updater/updateUtils';
import { useShortcutHandlers } from './shortcuts/useShortcutHandlers';
import { useGlobalShortcuts } from './shortcuts/useGlobalShortcuts';
import { ImageItem, ResizeMode, SUPPORTED_INPUT_EXTENSIONS, ALL_OUTPUT_FORMATS } from './types/conversion';
import gplEnglish from '../LICENSE?raw';
import gplVietnamese from '../LICENSE-VI.txt?raw';
import thirdPartyNotices from '../THIRD-PARTY-NOTICES.txt?raw';
import appIcon from '../src-tauri/icons/icon.png';

const REPOSITORY_URL = 'https://github.com/duongtruongdp/ND-ImgConverter';
const SUPPORT_URL = 'https://www.facebook.com/nhatduong.truongnguyen';
type AboutSubview = 'license' | 'credits' | null;

const VIDEO_QUICK_PRESETS = [
  { id: 'web-opt', label: 'Web', format: 'mp4' as const, codec: 'h264' as const, crf: 23, audioCodec: 'aac' as const, audioBitrate: 128, maxHeight: 1080, fastStart: true },
  { id: 'hd-share', label: 'High', format: 'mp4' as const, codec: 'h264' as const, crf: 18, audioCodec: 'aac' as const, audioBitrate: 192, maxHeight: 1080, fastStart: true },
  { id: 'prores', label: 'ProRes', format: 'mov' as const, codec: 'prores-422-hq' as const, crf: 0, audioCodec: 'pcm_s24le' as const, audioBitrate: 0, maxHeight: null, fastStart: false },
];
const GIF_QUICK_PRESETS = [
  { id: 'compact', label: 'Compact', width: 480, fps: 10, quality: 75 },
  { id: 'balanced', label: 'Balanced', width: 720, fps: 15, quality: 100 },
  { id: 'high-quality', label: 'High', width: 1080, fps: 24, quality: 100 },
];

const imagePresetDisplayName = (preset: (typeof DEFAULT_PRESETS)[number]) => ({
  'web-optimized': 'Web',
  'hd-share': 'High',
  'lossless-png': 'PNG',
}[preset.id] ?? preset.name);

const aboutPlatformLabel = (target: AppUpdateTarget) => {
  if (target === 'macos-arm64') return 'macOS Apple Silicon';
  if (target === 'macos-x64') return 'macOS Intel';
  if (target === 'windows-x64') return 'Windows x64';
  return 'Current device';
};

const aboutCopy = (locale: 'en' | 'vi') => locale === 'vi' ? {
  availableOffline: 'Có thể sử dụng ngoại tuyến',
  sourceCode: 'Mã nguồn',
  license: 'Giấy phép',
  credits: 'Mã nguồn mở & Ghi công',
  support: 'Hỗ trợ & Phản hồi',
  back: 'Quay lại Giới thiệu',
  close: 'Đóng',
  description: 'Bộ công cụ media miễn phí và mã nguồn mở cho nhà sáng tạo.',
  developed: 'Phát triển bởi Trương Nguyễn Nhật Dương',
  licensed: 'Phát hành theo GNU GPL v3.0',
  resources: 'Tài nguyên',
} : {
  availableOffline: 'Available offline',
  sourceCode: 'Source Code',
  license: 'License',
  credits: 'Open Source & Credits',
  support: 'Support & Feedback',
  back: 'Back to About',
  close: 'Close',
  description: 'Free and open-source media toolkit for creators.',
  developed: 'Developed by Trương Nguyễn Nhật Dương',
  licensed: 'Licensed under GNU GPL v3.0',
  resources: 'Resources',
};

interface ProgressPayload {
  filePath: string;
  outputPath?: string;
  outputSize?: number;
  success: boolean;
  error?: string;
  completed: number;
  total: number;
}

const formatBytes = (bytes: number) => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

export default function App() {
  const { files, removeFile, clearFiles, addFiles, updateFileStatus, updateBatchFileInfo } = useFileStore();
  const settings = useSettingsStore();
  const { t } = useTranslation();
  const distributionPolicy = useDistributionPolicy();
  const storeProfile = distributionPolicy.profile === 'store';
  
  const [currentTab, setCurrentTab] = useState<'converter' | 'automation' | 'video' | 'video-converter' | 'grab-stills' | 'video-downloader'>('converter');
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [aboutSubview, setAboutSubview] = useState<AboutSubview>(null);
  const [licenseLanguage, setLicenseLanguage] = useState<'en' | 'vi'>('en');
  const [appVersion, setAppVersion] = useState('0.9.2');
  const [appTarget, setAppTarget] = useState<AppUpdateTarget>('unknown');
  const [aboutError, setAboutError] = useState<string | null>(null);
  const [isConverting, setIsConverting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [selectedComparisonItem, setSelectedComparisonItem] = useState<ImageItem | null>(null);
  const [isFormatMenuOpen, setIsFormatMenuOpen] = useState(false);
  const [isColorSpaceMenuOpen, setIsColorSpaceMenuOpen] = useState(false);
  const [isWatermarkMenuOpen, setIsWatermarkMenuOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isShortcutReferenceOpen, setIsShortcutReferenceOpen] = useState(false);
  const [isAppMenuOpen, setIsAppMenuOpen] = useState(false);
  const [gifPresetState, setGifPresetState] = useState<{ width: number; fps: number; quality: number; sourceWidth?: number } | null>(null);
  const localizedAbout = aboutCopy(settings.language);
  
  const formatMenuRef = useRef<HTMLDivElement>(null);
  const colorSpaceMenuRef = useRef<HTMLDivElement>(null);
  const watermarkMenuRef = useRef<HTMLDivElement>(null);
  const watermarkButtonRef = useRef<HTMLButtonElement>(null);
  const appMenuRef = useRef<HTMLDivElement>(null);
  const appMenuButtonRef = useRef<HTMLButtonElement>(null);
  const aboutCloseButtonRef = useRef<HTMLButtonElement>(null);
  const aboutSubviewCloseButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.lang = settings.language;
  }, [settings.theme, settings.language]);

  useEffect(() => {
    setIsFormatMenuOpen(false);
    setIsColorSpaceMenuOpen(false);
  }, [currentTab]);

  useEffect(() => {
    const handleGifSettingsState = (event: Event) => {
      setGifPresetState((event as CustomEvent<{ width: number; fps: number; quality: number; sourceWidth?: number }>).detail);
    };
    window.addEventListener('nd-gif-settings-state', handleGifSettingsState);
    return () => window.removeEventListener('nd-gif-settings-state', handleGifSettingsState);
  }, []);

  useEffect(() => {
    void Promise.all([
      getVersion().then(setAppVersion),
      invoke<string>('get_app_update_target').then((triple) => setAppTarget(targetFromNativeTriple(triple))).catch(() => setAppTarget('unknown')),
    ]);
  }, []);

  const openAbout = useCallback(() => {
    performance.mark('nd-about-click');
    setIsAboutOpen(true);
    setAboutSubview(null);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      performance.mark('nd-about-first-frame');
      performance.measure('nd-about-click-to-first-frame', 'nd-about-click', 'nd-about-first-frame');
      const [measure] = performance.getEntriesByName('nd-about-click-to-first-frame').slice(-1);
      if (measure) console.debug(`[about] click-to-first-frame: ${measure.duration.toFixed(1)}ms`);
    }));
  }, []);

  useEffect(() => {
    if (!isAboutOpen) return;
    performance.mark('nd-about-state');
    performance.measure('nd-about-click-to-state', 'nd-about-click', 'nd-about-state');
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (aboutSubview) setAboutSubview(null);
        else setIsAboutOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    requestAnimationFrame(() => (aboutSubview ? aboutSubviewCloseButtonRef.current : aboutCloseButtonRef.current)?.focus());
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [aboutSubview, isAboutOpen]);

  useEffect(() => {
    if (!isAppMenuOpen) return;
    const menu = appMenuRef.current;
    const focusableItems = () => Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    requestAnimationFrame(() => focusableItems()[0]?.focus());

    const handleOutsidePointer = (event: PointerEvent) => {
      if (!menu?.contains(event.target as Node) && event.target !== appMenuButtonRef.current) {
        setIsAppMenuOpen(false);
        appMenuButtonRef.current?.focus();
      }
    };
    const handleMenuKeyDown = (event: KeyboardEvent) => {
      const items = focusableItems();
      const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsAppMenuOpen(false);
        appMenuButtonRef.current?.focus();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!items.length) return;
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        items[(currentIndex + direction + items.length) % items.length]?.focus();
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        (event.key === 'Home' ? items[0] : items[items.length - 1])?.focus();
      }
    };

    document.addEventListener('pointerdown', handleOutsidePointer);
    document.addEventListener('keydown', handleMenuKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer);
      document.removeEventListener('keydown', handleMenuKeyDown);
    };
  }, [isAppMenuOpen]);

  const openRepository = async () => {
    try {
      await openUrl(REPOSITORY_URL);
      setAboutError(null);
    } catch (error) {
      console.error('Failed to open repository:', error);
      setAboutError(`Unable to open the repository: ${String(error)}`);
    }
  };

  const openExternal = async (url: string) => {
    try {
      await openUrl(url);
      setAboutError(null);
    } catch (error) {
      console.error('Failed to open external resource:', error);
      setAboutError(`Unable to open this resource: ${String(error)}`);
    }
  };

  const closeAbout = () => {
    setAboutSubview(null);
    setIsAboutOpen(false);
  };

  const openAboutSection = useCallback((sectionId: string) => {
    setIsAppMenuOpen(false);
    openAbout();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
  }, [openAbout]);

  const closeAppMenu = () => setIsAppMenuOpen(false);

  const applyContextPreset = (preset: typeof VIDEO_QUICK_PRESETS[number] | typeof GIF_QUICK_PRESETS[number]) => {
    if (currentTab === 'video-converter' && 'format' in preset) {
      settings.setVideoProfile({ videoOutputFormat: preset.format, videoCodec: preset.codec, videoCrf: preset.crf, videoRateControl: 'crf', videoAudio: true, videoAudioCodec: preset.audioCodec, videoAudioBitrateKbps: preset.audioBitrate, videoFastStart: preset.fastStart, videoMaxHeight: preset.maxHeight });
      return;
    }
    if (currentTab === 'video' && 'width' in preset) {
      window.dispatchEvent(new CustomEvent('nd-apply-gif-preset', { detail: preset }));
    }
  };

  const activeVideoPresetId = currentTab === 'video-converter'
    ? VIDEO_QUICK_PRESETS.find((preset) => settings.videoOutputFormat === preset.format
      && settings.videoCodec === preset.codec
      && settings.videoRateControl === 'crf'
      && settings.videoCrf === preset.crf
      && settings.videoAudio
      && settings.videoAudioCodec === preset.audioCodec
      && settings.videoAudioBitrateKbps === preset.audioBitrate
      && settings.videoFastStart === preset.fastStart
      && settings.videoMaxHeight === preset.maxHeight
      && !settings.videoForceCfr)?.id ?? null
    : null;
  const activeGifPresetId = currentTab === 'video' && gifPresetState
    ? GIF_QUICK_PRESETS.find((preset) => Math.min(preset.width, gifPresetState.sourceWidth ?? preset.width) === gifPresetState.width && preset.fps === gifPresetState.fps && preset.quality === gifPresetState.quality)?.id ?? null
    : null;

  // 1. Scan the path and ingest files
  const processIncomingFiles = useCallback(async (rawPaths: string[]) => {
    try {
      const scannedPaths: string[] = await invoke('scan_dropped_paths', { paths: rawPaths });

      if (!scannedPaths || scannedPaths.length === 0) return;

      const newFiles: ImageItem[] = scannedPaths.map((p) => ({
        id: crypto.randomUUID(),
        path: p,
        name: p.split('/').pop() || p,
        size: 0,
        status: 'queued',
      }));

      addFiles(newFiles);

      const results: Array<any> = await invoke('fetch_batch_metadata', {
        paths: newFiles.map((f) => f.path),
      });

      const validResults = results
        .filter(Boolean)
        .map((res) => ({
          path: res.path,
          width: res.width,
          height: res.height,
          size: res.size,
          thumbnail: res.thumbnailBase64,
        }));

      updateBatchFileInfo(validResults);
    } catch (err) {
      console.error('Error processing incoming paths:', err);
    }
  }, [addFiles, updateBatchFileInfo]);

  // 2. Open the file selection dialog
  const handleSelectFiles = useCallback(async () => {
    try {
      const selected = await openNativeDialog({
        multiple: true,
        filters: [
          { name: 'All Supported Formats', extensions: SUPPORTED_INPUT_EXTENSIONS },
          { name: 'Standard Formats', extensions: ['jpg', 'jpeg', 'png', 'webp', 'svg', 'gif', 'bmp', 'ico', 'tiff'] },
          { name: 'Camera RAW', extensions: ['arw', 'cr2', 'crw', 'dng', 'nef', 'orf', 'pef', 'raf', 'rw2'] }
        ],
      });
      if (selected) {
        const paths = Array.isArray(selected) ? selected : [selected];
        processIncomingFiles(paths);
      }
    } catch (err) {
      console.error('Error opening dialog:', err);
    }
  }, [processIncomingFiles]);

  // 3. Drag and drop macOS / Windows windows
  const handleStartDragging = async (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (
      e.button === 0 &&
      target &&
      !target.closest('button') &&
      !target.closest('input') &&
      !target.closest('.no-drag')
    ) {
      try {
        await getCurrentWindow().startDragging();
      } catch (err) {
        console.error('Failed to start window drag:', err);
      }
    }
  };

  // 4. Batch Convert
  const handleStartBatch = useCallback(async () => {
    if (files.length === 0 || isConverting) return;

    files.forEach((f) => {
      if (f.status !== 'completed') updateFileStatus(f.id, 'processing');
    });

    setIsConverting(true);
    setProgress({ completed: 0, total: files.length });

    try {
      await invoke('start_batch_conversion', {
        files: files.map((f) => f.path),
        options: {
          format: settings.format,
          quality: settings.quality,
          resizeMode: settings.resizeMode,
          targetWidth: Number(settings.targetWidth) || undefined,
          scalePercentage: Number(settings.scalePercentage) || undefined,
          maintainAspectRatio: settings.maintainAspectRatio,
          outputDirectory: settings.outputDirectory || null,
          colorSpace: settings.colorSpace,
          stripMetadata: settings.stripMetadata,
          watermark: settings.watermark,
        },
      });
    } catch (err) {
      console.error('Batch convert failed:', err);
      setIsConverting(false);
    }
  }, [files, isConverting, settings, updateFileStatus]);

  const handleSelectOutputFolder = async () => {
    try {
      const selected = await openNativeDialog({ directory: true, multiple: false });
      if (selected && typeof selected === 'string') {
        settings.setOutputDirectory(selected);
      }
    } catch (err) {
      console.error('Error selecting directory:', err);
    }
  };

  const handleCancel = async () => {
    try {
      await invoke('cancel_conversion');
      setIsConverting(false);
    } catch (err) {
      console.error('Cancel failed:', err);
    }
  };

  const handleReveal = async (path: string) => {
    try {
      await invoke('reveal_in_finder', { path });
    } catch (e) {
      console.error('Failed to reveal file:', e);
    }
  };

  // Close Image workspace popovers on outside click or Escape.
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (formatMenuRef.current && !formatMenuRef.current.contains(e.target as Node)) {
        setIsFormatMenuOpen(false);
      }
      if (colorSpaceMenuRef.current && !colorSpaceMenuRef.current.contains(e.target as Node)) {
        setIsColorSpaceMenuOpen(false);
      }
      if (watermarkMenuRef.current && !watermarkMenuRef.current.contains(e.target as Node)) {
        setIsWatermarkMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isFormatMenuOpen) setIsFormatMenuOpen(false);
      if (isColorSpaceMenuOpen) setIsColorSpaceMenuOpen(false);
      if (isWatermarkMenuOpen) {
        setIsWatermarkMenuOpen(false);
        watermarkButtonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isFormatMenuOpen, isColorSpaceMenuOpen, isWatermarkMenuOpen]);

  useShortcutHandlers('converter', {
    'general.openFiles': () => void handleSelectFiles(),
    'general.startBatch': () => { if (!isConverting && files.length > 0) void handleStartBatch(); },
    'general.clearBatch': () => { if (!isConverting && files.length > 0) clearFiles(); },
  }, currentTab === 'converter' && !isAboutOpen && !isShortcutsOpen);

  useShortcutHandlers('app', {
    'general.openShortcutReference': () => { setIsShortcutsOpen(true); setIsShortcutReferenceOpen(true); },
  }, !isAboutOpen);

  useGlobalShortcuts((action) => {
    if (action === 'global.openShortcuts') {
      setIsShortcutsOpen(true);
      setIsShortcutReferenceOpen(false);
    } else if (action === 'global.openReference') {
      setIsShortcutsOpen(true);
      setIsShortcutReferenceOpen(true);
    }
  });

  // Drag & Drop
  useEffect(() => {
    const unlistenPromise = getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === 'over' || event.payload.type === 'enter') {
        setIsDragging(true);
      } else if (event.payload.type === 'drop') {
        setIsDragging(false);
        if (currentTab === 'converter') {
          processIncomingFiles(event.payload.paths);
        }
      } else if (event.payload.type === 'leave') {
        setIsDragging(false);
      }
    });

    return () => {
      unlistenPromise.then((unlisten) => unlisten());
    };
  }, [processIncomingFiles, currentTab]);

  // Conversion Progress
  useEffect(() => {
    const unlistenPromise = listen<ProgressPayload>('conversion-progress', (event) => {
      const { filePath, outputPath, outputSize, success, error, completed, total } = event.payload;
      setProgress({ completed, total });

      const targetFile = files.find((f) => f.path === filePath);
      if (targetFile) {
        updateFileStatus(
          targetFile.id,
          success ? 'completed' : 'failed',
          error,
          outputPath && outputSize ? { path: outputPath, size: outputSize } : undefined
        );
      }

      if (completed >= total) {
        setIsConverting(false);
      }
    });

    return () => {
      unlistenPromise.then((unlisten) => unlisten());
    };
  }, [files, updateFileStatus]);

  return (
    <div className="app-shell flex flex-col h-screen w-screen bg-[#0b0d10] text-zinc-200 select-none font-sans antialiased overflow-hidden">
      {/* Header with Native Window Dragging */}
      <header
        data-tauri-drag-region
        onMouseDown={handleStartDragging}
        className="relative z-30 flex h-12 shrink-0 items-center justify-between border-b border-zinc-800/60 bg-[#101216]/80 pl-20 pr-5 backdrop-blur-xl select-none cursor-default"
      >
        {/* Left: native traffic-light reservation and draggable space */}
        <div data-tauri-drag-region className="h-full w-16 shrink-0" />

        {/* Center: compact workspace navigation, centered while the window has room */}
        <div className="no-drag absolute left-1/2 z-20 flex min-w-0 max-w-[calc(100vw-24rem)] -translate-x-1/2 items-center overflow-x-auto">
          <div className="theme-surface-muted flex shrink-0 items-center gap-0.5 overflow-x-auto whitespace-nowrap rounded-xl border p-1 shadow-inner">
            <button
              aria-label={t('nav.imageConverter')}
              title={t('nav.imageConverter')}
              onClick={() => setCurrentTab('converter')}
              className={`text-[11px] font-medium px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                currentTab === 'converter'
                  ? 'bg-blue-600 text-white shadow-sm'
                    : 'app-nav-item text-zinc-400'
              }`}
            >
              {t('nav.imageConverterCompact')}
            </button>
            <button aria-label={t('nav.videoConverter')} title={t('nav.videoConverter')} onClick={() => setCurrentTab('video-converter')} className={`text-[11px] font-medium px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${currentTab === 'video-converter' ? 'bg-blue-600 text-white shadow-sm' : 'app-nav-item text-zinc-400'}`}>{t('nav.videoConverterCompact')}</button>
            <button
              aria-label={t('nav.videoToGif')}
              title={t('nav.videoToGif')}
              onClick={() => setCurrentTab('video')}
              className={`text-[11px] font-medium px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${currentTab === 'video' ? 'bg-blue-600 text-white shadow-sm' : 'app-nav-item text-zinc-400'}`}
            >
              {t('nav.videoToGifCompact')}
            </button>
            <button aria-label={t('nav.watchFolder')} title={t('nav.watchFolder')} onClick={() => setCurrentTab('automation')} className={`text-[11px] font-medium px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${currentTab === 'automation' ? 'bg-blue-600 text-white shadow-sm' : 'app-nav-item text-zinc-400'}`}>{t('nav.watchFolderCompact')}</button>
            <button aria-label={t('nav.grabStills')} title={t('nav.grabStills')} onClick={() => setCurrentTab('grab-stills')} className={`text-[11px] font-medium px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${currentTab === 'grab-stills' ? 'bg-blue-600 text-white shadow-sm' : 'app-nav-item text-zinc-400'}`}>{t('nav.grabStillsCompact')}</button>
            <button aria-label={t('nav.download')} title={t('nav.download')} onClick={() => setCurrentTab('video-downloader')} className={`text-[11px] font-medium px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap ${currentTab === 'video-downloader' ? 'bg-blue-600 text-white shadow-sm' : 'app-nav-item text-zinc-400'}`}>{t('nav.downloadCompact')}</button>
          </div>
        </div>

        {/* Right: language, theme, contextual presets, and Application Menu */}
        <div className="no-drag relative z-40 ml-auto flex shrink-0 items-center justify-end gap-2 pl-2">
          <LanguageSelector compact />
          <button
            onClick={() => settings.setTheme(settings.theme === 'dark' ? 'light' : 'dark')}
            className="theme-surface-control flex h-8 w-8 items-center justify-center rounded-lg border text-zinc-400 transition hover:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500/80"
            title={settings.theme === 'dark' ? t('nav.switchToLight') : t('nav.switchToDark')}
          >
            {settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          {currentTab === 'converter' && (
            <>
              <div className="theme-surface-muted hidden items-center gap-1 rounded-xl border p-1 xl:flex">
                {DEFAULT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => settings.applyPreset(p)}
                    className={`text-[11px] font-medium px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                      settings.activePresetId === p.id
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'app-nav-item text-zinc-400'
                    }`}
                  >
                    {imagePresetDisplayName(p)}
                  </button>
                ))}
              </div>

              {files.length > 0 && !isConverting && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleSelectFiles}
                    className="app-primary-action text-[11px] font-medium px-3 py-1.5 rounded-lg border border-blue-500/60 flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> {t('converter.add')}
                  </button>
                  <button
                    onClick={clearFiles}
                    className="text-[11px] font-medium px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-500/10 flex items-center gap-1 transition cursor-pointer"
                    title={t('common.clearAll')}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </>
          )}
          {currentTab === 'video-converter' && (
              <div className="theme-surface-muted hidden items-center gap-1 rounded-xl border p-1 xl:flex">
              {VIDEO_QUICK_PRESETS.map((preset) => (
                <button key={preset.id} type="button" onClick={() => applyContextPreset(preset)} className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${activeVideoPresetId === preset.id ? 'bg-blue-600 text-white shadow-sm' : 'app-nav-item text-zinc-400'}`}>{preset.label}</button>
              ))}
            </div>
          )}
          {currentTab === 'video' && (
              <div className="theme-surface-muted hidden items-center gap-1 rounded-xl border p-1 xl:flex">
              {GIF_QUICK_PRESETS.map((preset) => (
                <button key={preset.id} type="button" onClick={() => applyContextPreset(preset)} title={`Quality ${preset.quality} · ${gifPaletteColorsForQuality(preset.quality)} colors · Infinite loop`} className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${activeGifPresetId === preset.id ? 'bg-blue-600 text-white shadow-sm' : 'app-nav-item text-zinc-400'}`}>{preset.label}</button>
              ))}
            </div>
          )}
          <div ref={appMenuRef} className="relative ml-1 border-l border-zinc-700/70 pl-2">
            <button
              ref={appMenuButtonRef}
              type="button"
              onClick={() => setIsAppMenuOpen((open) => !open)}
              onMouseDown={(event) => event.stopPropagation()}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-left transition hover:bg-zinc-800/80 focus:outline-none focus:ring-2 focus:ring-blue-500/80 active:bg-zinc-700/80"
              aria-label={t('appMenu.label')}
              aria-haspopup="menu"
              aria-expanded={isAppMenuOpen}
              title={t('appMenu.label')}
            >
              <img src={appIcon} alt="" className="h-6 w-6 rounded-md" />
            </button>
            {isAppMenuOpen && (
              <div role="menu" aria-label={t('appMenu.label')} onMouseDown={(event) => event.stopPropagation()} className="theme-surface-elevated absolute right-0 top-10 w-[250px] overflow-hidden rounded-xl border p-3 shadow-2xl">
                <div className="flex items-center gap-3 border-b px-3 py-2.5" style={{ borderColor: 'var(--theme-border)' }}>
                  <img src={appIcon} alt="" className="h-9 w-9 rounded-lg" />
                  <div className="min-w-0"><p className="theme-text-primary truncate text-sm font-semibold">ND MediaFlow</p><p className="theme-text-muted text-[11px] font-mono">v{appVersion}</p></div>
                </div>
                <div className="py-1">
                  <p className="px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider theme-text-muted">{t('appMenu.application')}</p>
                  <button type="button" role="menuitem" onClick={() => { closeAppMenu(); setIsShortcutsOpen(true); }} className="theme-text-secondary flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:theme-surface-control focus:outline-none focus:ring-2 focus:ring-blue-500"><Keyboard className="h-3.5 w-3.5" /> {t('appMenu.shortcuts')}</button>
                  <button type="button" role="menuitem" onClick={() => openAboutSection('about-media-engines')} className="theme-text-secondary flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:theme-surface-control focus:outline-none focus:ring-2 focus:ring-blue-500"><Cpu className="h-3.5 w-3.5" /> {t('appMenu.engines')}</button>
                  <button type="button" role="menuitem" onClick={() => openAboutSection('about-application-updates')} className="theme-text-secondary flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:theme-surface-control focus:outline-none focus:ring-2 focus:ring-blue-500"><RefreshCw className="h-3.5 w-3.5" /> {t('appMenu.updates')}</button>
                  <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider theme-text-muted">{t('appMenu.information')}</p>
                  <button type="button" role="menuitem" onClick={() => { closeAppMenu(); openAbout(); }} className="theme-text-secondary flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:theme-surface-control focus:outline-none focus:ring-2 focus:ring-blue-500"><Info className="h-3.5 w-3.5" /> {t('appMenu.about')}</button>
                  <button type="button" role="menuitem" onClick={() => { closeAppMenu(); void openExternal(SUPPORT_URL); }} className="theme-text-secondary flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:theme-surface-control focus:outline-none focus:ring-2 focus:ring-blue-500"><CircleHelp className="h-3.5 w-3.5" /> {t('appMenu.support')}</button>
                </div>
                <div className="border-t pt-1" style={{ borderColor: 'var(--theme-border)' }}><button type="button" role="menuitem" onClick={() => { closeAppMenu(); void getCurrentWindow().close(); }} className="theme-text-secondary flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-red-500/10 hover:text-red-400 focus:outline-none focus:ring-2 focus:ring-blue-500"><Power className="h-3.5 w-3.5" /> {t('appMenu.quit')}</button></div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Body */}
      {currentTab === 'converter' ? (
        <>
          <main className="flex-1 relative overflow-hidden flex flex-col p-4">
            {files.length === 0 ? (
              <div
                onClick={handleSelectFiles}
                className={`flex-1 rounded-3xl border border-dashed transition-all duration-300 flex flex-col items-center justify-center cursor-pointer ${
                  isDragging
                    ? 'border-blue-500 bg-blue-500/10 scale-[0.99]'
                    : 'border-zinc-800/80 hover:border-zinc-700 bg-[#111317]/50 hover:bg-[#111317]/80'
                }`}
              >
                <div className="p-4 rounded-2xl bg-[#181b22] border border-zinc-700/40 mb-4 shadow-2xl text-blue-400">
                  <Upload className="w-8 h-8 stroke-[1.75]" />
                </div>
                <h2 className="text-sm font-medium text-zinc-200 mb-1">{t('converter.dropzone')}</h2>
                <p className="text-xs text-zinc-500 mb-4">{t('converter.orBrowse')} ({getShortcutLabel('general.openFiles')})</p>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] tracking-wider uppercase font-semibold text-zinc-400 bg-[#161920] px-3 py-1.5 rounded-full border border-zinc-800">
                    {t('converter.formatSummary')}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto pr-1 space-y-2">
                {files.map((file) => {
                  const savingsPercent =
                    file.outputSize && file.size
                      ? Math.round(((file.size - file.outputSize) / file.size) * 100)
                      : null;

                  return (
                    <div
                      key={file.id}
                      className="group flex items-center justify-between rounded-2xl border p-2.5 transition-all theme-surface-elevated hover:border-blue-500/40"
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border theme-surface-control">
                          {file.thumbnail ? (
                            <img src={file.thumbnail} alt={file.name} className="w-full h-full object-cover" />
                          ) : (
                            <ImageIcon className="h-4 w-4 theme-text-muted" />
                          )}
                        </div>

                        <div className="flex flex-col truncate">
                          <span className="truncate text-sm font-medium theme-text-primary">{file.name}</span>
                          <div className="flex items-center gap-2 text-[11px] theme-text-muted">
                            {file.width && file.height && <span>{file.width}×{file.height}</span>}
                            {file.size > 0 && <span>• {formatBytes(file.size)}</span>}
                            {file.outputSize && (
                              <div className="flex items-center gap-1 text-emerald-400">
                                <ArrowRight className="w-2.5 h-2.5" />
                                <span>{formatBytes(file.outputSize)}</span>
                                {savingsPercent !== null && savingsPercent > 0 && (
                                  <span className="bg-emerald-500/10 px-1 py-0.2 rounded font-mono">
                                    -{savingsPercent}%
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        {file.status === 'queued' && (
                          <span className="app-status-ready text-[10px] px-2 py-0.5 rounded-md border">{t('common.ready')}</span>
                        )}
                        {file.status === 'processing' && (
                          <span className="text-[10px] text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-md border border-blue-500/20 flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" /> {t('common.processing')}
                          </span>
                        )}
                        {file.status === 'completed' && (
                          <div className="flex items-center gap-1.5">
                            <span className="app-status-done text-[10px] px-2 py-0.5 rounded-md border flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> {t('common.done')}
                            </span>
                            <button
                              onClick={() => setSelectedComparisonItem(file)}
                              title={t('converter.compare')}
                              className="text-zinc-400 hover:text-blue-400 p-1.5 hover:bg-zinc-800 rounded-lg transition cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {file.outputPath && (
                              <button
                                onClick={() => handleReveal(file.outputPath!)}
                                title={t('converter.showInFinder')}
                                className="text-zinc-400 hover:text-zinc-200 p-1.5 hover:bg-zinc-800 rounded-lg transition cursor-pointer"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                        {file.status === 'failed' && (
                          <span className="text-[10px] text-red-400 bg-red-500/10 px-2 py-0.5 rounded-md border border-red-500/20 flex items-center gap-1" title={file.errorMessage}>
                            <AlertCircle className="w-3 h-3" /> {t('common.error')}
                          </span>
                        )}

                        {!isConverting && (
                          <button
                            onClick={() => removeFile(file.id)}
                            className="text-zinc-500 hover:text-red-400 p-1.5 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </main>

          {/* Progress Bar */}
          {isConverting && (
            <div className="w-full bg-zinc-900 h-1 relative overflow-hidden">
              <div
                className="bg-blue-500 h-full transition-all duration-200 shadow-[0_0_8px_rgba(59,130,246,0.8)]"
                style={{ width: `${(progress.completed / (progress.total || 1)) * 100}%` }}
              />
            </div>
          )}

          {/* Bottom Footer Controls */}
          <footer className="p-3.5 bg-[#101216]/95 border-t border-zinc-800/80 flex items-center justify-between gap-4 z-20 shrink-0">
            <div className="flex items-center gap-3 flex-wrap">
              {/* Format Popover */}
              <div className="relative" ref={formatMenuRef}>
                <button
                  onClick={() => setIsFormatMenuOpen(!isFormatMenuOpen)}
                  className="h-8 px-3 rounded-xl bg-[#171a21] hover:bg-[#1e222b] border border-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-2 transition cursor-pointer shadow-sm"
                >
                  <span className="text-zinc-400 font-normal">{t('converter.format')}</span>
                  <span className="font-semibold text-blue-400 uppercase tracking-wider">{settings.format}</span>
                  <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 transition-transform duration-200 ${isFormatMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {isFormatMenuOpen && (
                  <div className="theme-surface-elevated absolute bottom-11 left-0 w-[420px] border rounded-2xl p-3.5 shadow-2xl backdrop-blur-2xl z-50 animate-in fade-in zoom-in-95 duration-150">
                    <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-zinc-800/80 px-1">
                      <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">{t('converter.selectOutputFormat')}</span>
                      <span className="text-[10px] text-zinc-400 font-mono">{t('converter.formatsCount', { count: ALL_OUTPUT_FORMATS.length })}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 max-h-60 overflow-y-auto pr-1">
                      {ALL_OUTPUT_FORMATS.map((item) => (
                        <button
                          key={item.value}
                          onClick={() => {
                            settings.setFormat(item.value);
                            setIsFormatMenuOpen(false);
                          }}
                          className={`h-8 rounded-xl text-[11px] font-medium transition-all flex items-center justify-center cursor-pointer border ${
                            settings.format === item.value
                              ? 'bg-blue-600 border-blue-500 text-white shadow-md shadow-blue-600/30'
                              : 'theme-option theme-surface-control border'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Color Space Popover */}
              <div className="relative" ref={colorSpaceMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsColorSpaceMenuOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={isColorSpaceMenuOpen}
                  title={t('settings.colorSpace')}
                  className="h-8 px-3 rounded-xl theme-surface-control hover:theme-surface-elevated border text-xs font-medium flex items-center gap-2 transition cursor-pointer shadow-sm"
                >
                  <span className="theme-text-muted font-normal">{t('settings.colorSpace')}</span>
                  <span className="font-semibold text-blue-400">{settings.colorSpace === 'original' ? t('settings.preserveSource') : t('settings.srgb')}</span>
                  <ChevronDown className={`w-3.5 h-3.5 theme-text-muted transition-transform duration-200 ${isColorSpaceMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {isColorSpaceMenuOpen && (
                  <div className="theme-surface-elevated absolute bottom-11 left-0 z-50 w-52 rounded-2xl border p-2 shadow-2xl">
                    {(['original', 'srgb'] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={settings.colorSpace === value}
                        onClick={() => { settings.setColorSpace(value); setIsColorSpaceMenuOpen(false); }}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition ${settings.colorSpace === value ? 'bg-blue-600 text-white' : 'theme-text-secondary hover:bg-blue-500/10'}`}
                      >
                        <span>{value === 'original' ? t('settings.preserveSource') : t('settings.srgb')}</span>
                        {settings.colorSpace === value && <CheckCircle2 className="h-3.5 w-3.5" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Quality Analyzer */}
              <QualityAnalyzerPill />

              {/* Watermark & Metadata Popover */}
              <div className="relative" ref={watermarkMenuRef}>
                <button
                  ref={watermarkButtonRef}
                  type="button"
                  onClick={() => setIsWatermarkMenuOpen((open) => !open)}
                  aria-haspopup="dialog"
                  aria-expanded={isWatermarkMenuOpen}
                  aria-label={t('watermark.menuLabel')}
                  title={t('watermark.menuLabel')}
                  className={`h-8 px-3 rounded-xl border text-xs font-medium flex items-center gap-2 transition cursor-pointer shadow-sm ${
                    settings.watermark.enabled
                      ? 'bg-blue-600/15 border-blue-500/50 text-blue-400'
                      : 'theme-surface-control hover:theme-surface-elevated theme-text-secondary'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('watermark.menuLabel')}</span>
                  {settings.watermark.enabled && <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />}
                </button>

                {isWatermarkMenuOpen && (
                  <div className="absolute bottom-11 left-0 z-50">
                    <WatermarkAndMetaPanel />
                  </div>
                )}
              </div>

              {/* Resize Pill */}
              <div className="h-8 p-0.5 rounded-xl bg-[#171a21] border border-zinc-800 flex items-center gap-0.5 shadow-sm">
                {(['original', 'width', 'percentage'] as ResizeMode[]).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => settings.setResizeMode(mode)}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-medium capitalize transition cursor-pointer ${
                      settings.resizeMode === mode
                        ? 'bg-[#252a36] text-white border border-zinc-700/60 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {mode === 'original' ? t('converter.originalShort') : mode === 'width' ? t('converter.widthShort') : t('converter.scaleShort')}
                  </button>
                ))}

                {settings.resizeMode === 'width' && (
                  <input
                    type="number"
                    value={settings.targetWidth || ''}
                    onChange={(e) => settings.setTargetWidth(Number(e.target.value))}
                    placeholder="px"
                    className="w-16 h-7 ml-1 bg-[#101216] border border-zinc-700/80 text-zinc-200 text-xs rounded-lg px-2 outline-none focus:border-blue-500 font-mono"
                  />
                )}

                {settings.resizeMode === 'percentage' && (
                  <input
                    type="number"
                    value={settings.scalePercentage || ''}
                    onChange={(e) => settings.setScalePercentage(Number(e.target.value))}
                    placeholder="%"
                    className="w-14 h-7 ml-1 bg-[#101216] border border-zinc-700/80 text-zinc-200 text-xs rounded-lg px-2 outline-none focus:border-blue-500 font-mono"
                  />
                )}
              </div>

              {/* Output Directory */}
              <button
                onClick={handleSelectOutputFolder}
                className="h-8 px-3 rounded-xl bg-[#171a21] hover:bg-[#1e222b] border border-zinc-800 hover:border-zinc-700 text-zinc-300 text-xs font-medium flex items-center gap-2 transition cursor-pointer shadow-sm"
                title={settings.outputDirectory ? `${t('workspace.outputFolder')}: ${settings.outputDirectory}` : t('converter.sameFolderAsSource')}
              >
                <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
                <span className="max-w-[110px] truncate">
                  {settings.outputDirectory ? settings.outputDirectory.split('/').pop() : t('converter.sourceDir')}
                </span>
              </button>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-3">
              <span className="text-[11px] text-zinc-400 font-mono">
                {isConverting ? `${progress.completed}/${progress.total}` : t('converter.itemsCount', { count: files.length })}
              </span>

              {isConverting ? (
                <button
                  onClick={handleCancel}
                  className="h-8 px-4 bg-red-600/80 hover:bg-red-600 text-white font-medium text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>{t('converter.cancel')}</span>
                </button>
              ) : (
                <button
                  disabled={files.length === 0}
                  onClick={handleStartBatch}
                  title={getShortcutLabel('general.startBatch') ? `${t('converter.convert')} · ${getShortcutLabel('general.startBatch')}` : t('converter.convert')}
                  aria-label={t('converter.convert')}
                  className="h-8 px-4.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-30 disabled:hover:bg-blue-600 text-white font-medium text-xs rounded-xl flex items-center gap-2 shadow-lg shadow-blue-600/25 transition cursor-pointer active:scale-95"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>{t('converter.convert')}</span>
                </button>
              )}
            </div>
          </footer>
        </>
      ) : null}
      <div className={`workspace-mount ${currentTab === 'video-converter' ? 'workspace-active' : 'workspace-inactive'}`} aria-hidden={currentTab !== 'video-converter'}><VideoConverterTab active={currentTab === 'video-converter'} /></div>
      <div className={`workspace-mount ${currentTab === 'video' ? 'workspace-active' : 'workspace-inactive'}`} aria-hidden={currentTab !== 'video'}><VideoToGifTab active={currentTab === 'video'} /></div>
      <div className={`workspace-mount ${currentTab === 'automation' ? 'workspace-active' : 'workspace-inactive'}`} aria-hidden={currentTab !== 'automation'}><AutomationTab /></div>
      <div className={`workspace-mount ${currentTab === 'grab-stills' ? 'workspace-active' : 'workspace-inactive'}`} aria-hidden={currentTab !== 'grab-stills'}><GrabStillsTab active={currentTab === 'grab-stills'} /></div>
      <div className={`workspace-mount ${currentTab === 'video-downloader' ? 'workspace-active' : 'workspace-inactive'}`} aria-hidden={currentTab !== 'video-downloader'}><VideoDownloaderTab active={currentTab === 'video-downloader'} /></div>

      {/* Auto-Update Notification Banner */}
      <UpdateChecker />
      <EngineUpdateNotice />

      <KeyboardShortcutsManager open={isShortcutsOpen} referenceOpen={isShortcutReferenceOpen} onReferenceClose={() => setIsShortcutReferenceOpen(false)} onClose={() => { setIsShortcutsOpen(false); setIsShortcutReferenceOpen(false); }} />

      {isAboutOpen && (
        <div className="about-modal-backdrop fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 sm:items-center sm:p-5" onMouseDown={closeAbout}>
          <section className="about-modal theme-surface-elevated my-auto flex max-h-[calc(100vh-1.5rem)] max-h-[90vh] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl border p-5 shadow-2xl sm:p-6" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby={aboutSubview ? 'about-subview-title' : 'about-title'} aria-describedby={aboutSubview ? undefined : 'about-description'}>
            {aboutSubview ? (
              <>
                <div className="flex shrink-0 items-center justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--theme-border)' }}>
                  <div className="flex items-center gap-2"><button ref={aboutSubviewCloseButtonRef} type="button" onClick={() => setAboutSubview(null)} className="theme-surface-control rounded-lg border p-2" aria-label={localizedAbout.back}><ArrowLeft className="h-4 w-4" /></button><div><h2 id="about-subview-title" className="theme-text-primary text-base font-semibold">{aboutSubview === 'license' ? localizedAbout.license : localizedAbout.credits}</h2><p className="theme-text-muted mt-0.5 text-xs">{localizedAbout.availableOffline}</p></div></div>
                  <button type="button" onClick={closeAbout} className="theme-text-muted rounded-lg p-1 hover:theme-text-primary" aria-label={localizedAbout.close}>×</button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto py-4 pr-1">
                  {aboutSubview === 'license' ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2"><p className="theme-text-secondary text-xs">{getShortcutLocale() === 'vi' ? 'Bản tiếng Anh là văn bản giấy phép có thẩm quyền. Tiếng Việt là bản tham khảo.' : 'English is the authoritative license text. Vietnamese is a reference translation.'}</p><div className="flex gap-1" role="tablist" aria-label="License language"><button type="button" role="tab" aria-selected={licenseLanguage === 'en'} onClick={() => setLicenseLanguage('en')} className={`rounded-lg border px-2.5 py-1.5 text-xs ${licenseLanguage === 'en' ? 'bg-blue-600 text-white' : 'theme-surface-control'}`}>EN</button><button type="button" role="tab" aria-selected={licenseLanguage === 'vi'} onClick={() => setLicenseLanguage('vi')} className={`rounded-lg border px-2.5 py-1.5 text-xs ${licenseLanguage === 'vi' ? 'bg-blue-600 text-white' : 'theme-surface-control'}`}>VI</button></div></div>
                      <pre className="theme-surface-control whitespace-pre-wrap rounded-xl border p-4 font-mono text-[11px] leading-relaxed">{licenseLanguage === 'en' ? gplEnglish : gplVietnamese}</pre>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid gap-2 sm:grid-cols-2">
                        {[['FFmpeg / FFprobe', 'GPL-enabled FFmpeg build · 9.0.2', 'https://ffmpeg.org/download.html'], ['yt-dlp', 'Unlicense · 2026.08.27.231323', 'https://github.com/yt-dlp/yt-dlp'], ['gallery-dl', 'GPL-2.0-only · 1.32.19', 'https://github.com/mikf/gallery-dl'], ['bgutil-pot', 'GPL-3.0-or-later · 0.8.1', 'https://github.com/jim60105/bgutil-ytdlp-pot-provider-rs']].map(([name, detail, url]) => <div key={name} className="theme-surface-control rounded-xl border p-3"><div className="flex items-start justify-between gap-2"><div><p className="theme-text-primary text-xs font-semibold">{name}</p><p className="theme-text-muted mt-1 text-[11px]">{detail}</p></div><button type="button" onClick={() => void openExternal(url)} className="theme-link rounded-md p-1" aria-label={`Open ${name} source`}><ExternalLink className="h-3.5 w-3.5" /></button></div></div>)}
                      </div>
                      <div><p className="theme-text-secondary mb-2 text-xs">Shipped notices and provenance</p><pre className="theme-surface-control whitespace-pre-wrap rounded-xl border p-4 font-mono text-[11px] leading-relaxed">{thirdPartyNotices}</pre></div>
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 justify-end border-t pt-3" style={{ borderColor: 'var(--theme-border)' }}><button type="button" onClick={() => setAboutSubview(null)} className="app-primary-action rounded-lg px-4 py-2 text-xs">{localizedAbout.back}</button></div>
              </>
            ) : (
              <>
                <div className="flex shrink-0 items-start justify-between gap-4">
                  <div className="flex min-w-0 items-center gap-4"><img src={appIcon} alt="ND MediaFlow" className="h-14 w-14 shrink-0 rounded-2xl" /><div className="min-w-0"><h2 id="about-title" className="theme-text-primary text-[22px] font-semibold leading-tight">ND MediaFlow</h2><p className="theme-text-secondary mt-1 text-xs">{t('about.version')} v{appVersion} · {aboutPlatformLabel(appTarget)}</p></div></div>
                  <button ref={aboutCloseButtonRef} type="button" onClick={closeAbout} className="theme-text-muted rounded-lg p-1 hover:theme-text-primary" aria-label={localizedAbout.close}>×</button>
                </div>
                <div className="about-modal-content min-h-0 flex-1 overflow-y-auto pr-1">
                  <div id="about-description" className="theme-text-secondary mt-5 space-y-2 text-sm leading-relaxed"><p>{localizedAbout.description}</p><p>{localizedAbout.developed}</p><p>{localizedAbout.licensed}</p></div>
                  <div id="about-application-updates"><AppUpdatePanel installedVersion={appVersion} distributionPolicy={distributionPolicy} /></div>
                  <div id="about-media-engines"><MediaEngines distributionPolicy={distributionPolicy} /></div>
                  <RuntimeDiagnostics />
                  {/* Resource labels preserve the approved Source Code and Open Source &amp; Credits destinations. */}
                  <section className="mt-6 border-t pt-5" style={{ borderColor: 'var(--theme-border)' }} aria-labelledby="about-resources-title"><h3 id="about-resources-title" className="theme-text-primary mb-3 text-base font-semibold">{localizedAbout.resources}</h3><div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button type="button" onClick={() => void openRepository()} className="theme-surface-control flex h-14 items-center justify-between rounded-xl border px-4 text-sm transition focus:outline-none focus:ring-2 focus:ring-blue-500"><span className="flex items-center gap-3"><GitBranch className="h-[18px] w-[18px] theme-text-muted" /><span>{localizedAbout.sourceCode}</span></span><ExternalLink className="h-4 w-4 theme-text-muted" /></button>
                    <button type="button" onClick={() => { setLicenseLanguage('en'); setAboutSubview('license'); }} className="theme-surface-control flex h-14 items-center justify-between rounded-xl border px-4 text-sm transition focus:outline-none focus:ring-2 focus:ring-blue-500"><span className="flex items-center gap-3"><Scale className="h-[18px] w-[18px] theme-text-muted" /><span>{localizedAbout.license}</span></span><ArrowRight className="h-4 w-4 theme-text-muted" /></button>
                    <button type="button" onClick={() => setAboutSubview('credits')} className="theme-surface-control flex h-14 items-center justify-between rounded-xl border px-4 text-sm transition focus:outline-none focus:ring-2 focus:ring-blue-500"><span className="flex items-center gap-3"><Boxes className="h-[18px] w-[18px] theme-text-muted" /><span>{localizedAbout.credits}</span></span><ArrowRight className="h-4 w-4 theme-text-muted" /></button>
                    <button type="button" onClick={() => void openExternal(SUPPORT_URL)} className="theme-surface-control flex h-14 items-center justify-between rounded-xl border px-4 text-sm transition focus:outline-none focus:ring-2 focus:ring-blue-500"><span className="flex items-center gap-3"><MessageCircle className="h-[18px] w-[18px] theme-text-muted" /><span>{localizedAbout.support}</span></span><ExternalLink className="h-4 w-4 theme-text-muted" /></button>
                  </div></section>
                  {!storeProfile && <DeveloperSupportSection />}
                  {aboutError && <p className="theme-error mt-3 break-words text-xs">{aboutError}</p>}
                </div>
                <div className="flex shrink-0 justify-end border-t pt-3" style={{ borderColor: 'var(--theme-border)' }}><button type="button" onClick={closeAbout} className="app-primary-action rounded-lg px-4 py-2 text-sm">{localizedAbout.close}</button></div>
              </>
            )}
          </section>
        </div>
      )}

      {/* Comparison Modal */}
      {selectedComparisonItem && (
        <ComparisonModal
          item={selectedComparisonItem}
          onClose={() => setSelectedComparisonItem(null)}
        />
      )}
    </div>
  );
}
