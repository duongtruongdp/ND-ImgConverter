import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { openNativeDialog } from '../ui/nativeDialog';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  Film,
  FolderOpen,
  Loader2,
  Maximize2,
  Minus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useVideoGifStore, type GifQueueItem, type GifQueueStatus } from '../../stores/videoGifStore';
import { buildSourceSegments, canvasDimensions, globalToLocalTime, localToGlobalTime, nextSourceId, resolveCrossSourceSelection, totalSourceDuration, type VideoSource } from './multiSource';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Dropdown } from '../ui/Dropdown';
import { getRenderQueueCopy } from './renderQueueCopy';
import { activeShortcutPreset, useShortcutStore } from '../../stores/shortcutStore';
import { formatBinding } from '../../shortcuts/shortcutUtils';
import { getShortcutAction, type ShortcutActionId } from '../../shortcuts/shortcutRegistry';
import { useShortcutHandlers } from '../../shortcuts/useShortcutHandlers';
import { getVideoDialogFilter, supportedVideoPath } from './videoPicker';
import { hasDeterminateProgress, summarizeQueue } from './renderQueueState';
import { useTranslation } from '../../i18n';
import type { GifCanvasScaling, GifCanvasSnapshot, GifQueueSegment } from '../../types/videoGif';
import { clampGifQuality, gifPaletteColorsForQuality, gifQualityForPaletteColors } from './gifQuality';
import { hasValidGifSelection, markIn, markOut } from './gifSelection';
import {
  clampTime,
  clampVisibleRange,
  fitTimeline,
  frameStep,
  panTimeline as panTimelineForRange,
  percentForTime,
  snapToFrame,
  timeFromPointer,
  zoomTimeline,
  buildTimelineTicks,
  type TimelineTick,
  type TimelineRange,
} from './timeline';

type VideoInfo = {
  path: string;
  duration: number;
  width: number;
  height: number;
  codec: string;
  fps?: number;
  frameRateMode?: 'cfr' | 'vfr' | 'unknown' | string;
};

type Handle = 'in' | 'out' | 'playhead';
type RenderSummary = { successful: number; failed: number; cancelled: number; folders: string[] };

const formatTime = (value: number, withMilliseconds = false) => {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = Math.floor(safe % 60);
  const fraction = withMilliseconds ? `.${String(Math.floor((safe % 1) * 1000)).padStart(3, '0')}` : '';
  return `${hours > 0 ? `${String(hours).padStart(2, '0')}:` : ''}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}${fraction}`;
};
const fileName = (path: string) => path.split(/[\\/]/).pop() || path;
const sourceStem = (path: string) => fileName(path).replace(/\.[^.]+$/, '') || 'video';
const statusClass: Record<GifQueueStatus, string> = { queued: 'text-zinc-400', rendering: 'text-blue-300', completed: 'text-emerald-400', failed: 'text-red-400', cancelled: 'text-amber-400' };
const selectionViewport = (item: Pick<GifQueueItem, 'inPoint' | 'outPoint'>, duration: number): TimelineRange => {
  const selectionDuration = Math.max(item.outPoint - item.inPoint, 0.001);
  const padding = Math.max(selectionDuration * 0.75, duration / 40);
  const span = Math.min(duration, Math.max(selectionDuration + padding * 2, duration / 20));
  const center = (item.inPoint + item.outPoint) / 2;
  const start = Math.max(0, Math.min(duration - span, center - span / 2));
  return { start, end: start + span };
};
const parseTimecode = (value: string) => {
  const text = value.trim();
  if (!text) return Number.NaN;
  if (!text.includes(':')) return Number(text);
  const parts = text.split(':').map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return Number.NaN;
  return parts.reduce((total, part) => total * 60 + part, 0);
};
const parentDirectory = (path: string) => path.replace(/[\\/][^\\/]*$/, '') || path;
const formatAspectLabel = (ratio: number) => {
  const known: [number, string][] = [[16 / 9, '16:9'], [9 / 16, '9:16'], [1, '1:1'], [4 / 3, '4:3']];
  return known.find(([value]) => Math.abs(ratio - value) < 0.01)?.[1] ?? `${ratio.toFixed(2)}:1`;
};
const queueItemSourceCount = (item: GifQueueItem) => new Set(item.sourceSegments?.map((segment) => segment.sourceId) ?? [item.sourceId ?? item.sourcePath]).size;
const queueItemDuration = (item: GifQueueItem) => item.sourceSegments?.reduce((total, segment) => total + Math.max(0, segment.outPoint - segment.inPoint), 0) ?? Math.max(0, item.outPoint - item.inPoint);

type TimelineTrackProps = {
  timelineDuration: number;
  visibleRange: TimelineRange;
  currentGlobalTime: number;
  selectionStartGlobal: number;
  selectionEndGlobal: number;
  hasSelectionStart: boolean;
  hasSelectionEnd: boolean;
  segments: { source: VideoSource; start: number; end: number }[];
  activeSourceId: string;
  ticks: TimelineTick[];
  timelineRef: React.RefObject<HTMLDivElement | null>;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerStop: () => void;
  onWheel: (event: ReactWheelEvent<HTMLDivElement>) => void;
  onMarkerPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, handle: 'in' | 'out') => void;
  onOverviewClick: (clientX: number, element: HTMLDivElement) => void;
};

const TimelineTrack = memo(({ timelineDuration, visibleRange, currentGlobalTime, selectionStartGlobal, selectionEndGlobal, hasSelectionStart, hasSelectionEnd, segments, activeSourceId, ticks, timelineRef, onPointerDown, onPointerMove, onPointerStop, onWheel, onMarkerPointerDown, onOverviewClick }: TimelineTrackProps) => (
  <>
    <div onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerStop} onPointerCancel={onPointerStop} onWheel={onWheel} className="relative h-[4.5rem] cursor-crosshair select-none touch-none overflow-visible rounded-lg" aria-label="Video timeline editor">
      <div className="absolute inset-x-0 top-0 h-5 overflow-hidden border-b border-slate-500/20 text-[11px] font-mono font-medium theme-text-muted" aria-label="Timeline ruler">{ticks.map((tick) => {
        const alignment = tick.edge === 'start' ? '' : tick.edge === 'end' ? '-translate-x-full' : '-translate-x-1/2';
        return <span key={`${tick.value}-${tick.major ? 'major' : 'minor'}`} className={`absolute top-0 flex h-5 flex-col gap-0.5 whitespace-nowrap ${alignment}`} style={{ left: `${percentForTime(tick.value, visibleRange)}%` }}><span className={`${tick.major ? 'h-1.5' : 'h-1'} w-px bg-slate-400/60`} />{tick.major && formatTime(tick.value, tick.withMilliseconds)}</span>;
      })}</div>
      <div ref={timelineRef} data-timeline-surface className="video-gif-track absolute inset-x-0 top-5 h-10 rounded-md">{segments.map((segment) => <div key={segment.source.id} className={`absolute inset-y-0 overflow-hidden border-r border-slate-400/20 ${segment.source.id === activeSourceId ? 'bg-slate-400/10' : 'bg-slate-500/5'}`} style={{ left: `${percentForTime(segment.start, visibleRange)}%`, width: `${Math.max(0, percentForTime(segment.end, visibleRange) - percentForTime(segment.start, visibleRange))}%` }} title={segment.source.name}><span className="absolute left-1 top-1 max-w-[calc(100%-0.5rem)] truncate text-xs font-medium theme-text-primary opacity-80">{segment.source.name}</span></div>)}{hasSelectionStart && hasSelectionEnd && selectionEndGlobal > selectionStartGlobal && <div className="absolute inset-y-0 rounded-none bg-blue-500/20" style={{ left: `${percentForTime(selectionStartGlobal, visibleRange)}%`, right: `${100 - percentForTime(selectionEndGlobal, visibleRange)}%` }} />}<div className="video-gif-playhead absolute -top-2 bottom-0 z-10 w-px" style={{ left: `${percentForTime(currentGlobalTime, visibleRange)}%` }}><span className="absolute -top-1 left-1/2 h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[7px] border-x-transparent border-t-current" /></div>{hasSelectionStart && <button type="button" data-timeline-handle aria-label="Set Mark In" title={`Mark In ${formatTime(selectionStartGlobal, true)}`} onPointerDown={(event) => onMarkerPointerDown(event, 'in')} className="absolute inset-y-0 z-20 w-4 -translate-x-1/2 cursor-ew-resize" style={{ left: `${percentForTime(selectionStartGlobal, visibleRange)}%` }}><span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-1.5 border-l-2 border-t-2 border-b-2 border-blue-400" /></button>}{hasSelectionEnd && <button type="button" data-timeline-handle aria-label="Set Mark Out" title={`Mark Out ${formatTime(selectionEndGlobal, true)}`} onPointerDown={(event) => onMarkerPointerDown(event, 'out')} className="absolute inset-y-0 z-20 w-4 -translate-x-1/2 cursor-ew-resize" style={{ left: `${percentForTime(selectionEndGlobal, visibleRange)}%` }}><span aria-hidden="true" className="absolute inset-y-0 right-1/2 w-1.5 border-r-2 border-t-2 border-b-2 border-emerald-400" /></button>}</div>
    </div>
    <div className="relative mt-0.5 h-3 cursor-pointer" role="slider" aria-label="Timeline overview" aria-valuemin={0} aria-valuemax={timelineDuration} aria-valuenow={currentGlobalTime} onClick={(event) => onOverviewClick(event.clientX, event.currentTarget)}><div className="video-gif-overview-rail absolute inset-x-0 top-1 h-1 rounded-full"><div className="video-gif-overview-viewport h-full rounded-full" style={{ marginLeft: `${(visibleRange.start / timelineDuration) * 100}%`, width: `${((visibleRange.end - visibleRange.start) / timelineDuration) * 100}%` }} /></div></div>
  </>
));

const TimeField = ({ label, value, accent, onChange, onCommit }: { label: string; value: number | null; accent: string; onChange: (value: number | null) => void; onCommit: () => void }) => {
  const [draft, setDraft] = useState(value === null ? '' : formatTime(value, true));
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setDraft(value === null ? '' : formatTime(value, true)); }, [editing, value]);
  return <label className="min-w-0 flex-1">
    <span className={`block text-[9px] font-semibold uppercase tracking-[0.12em] ${accent}`}>{label}</span>
    <input
      aria-label={label}
      type="text"
      inputMode="decimal"
      value={editing ? draft : value === null ? '—' : formatTime(value, true)}
      placeholder="—"
      onFocus={() => { setEditing(true); setDraft(value === null ? '' : formatTime(value, true)); }}
      onChange={(event) => { const next = event.target.value; setDraft(next); const parsed = parseTimecode(next); if (Number.isFinite(parsed)) onChange(parsed); else if (!next.trim()) onChange(null); }}
      onBlur={() => { const parsed = parseTimecode(draft); if (Number.isFinite(parsed)) onChange(parsed); else if (!draft.trim()) onChange(null); setEditing(false); onCommit(); }}
      className="theme-surface-control mt-1 h-8 w-full rounded-lg border px-2 font-mono text-xs outline-none focus:border-blue-500"
    />
  </label>;
};

type GifSettingsPanelProps = {
  canvasAspect: string;
  customAspect: string;
  canvasScaling: GifCanvasScaling;
  width: number;
  fps: number;
  quality: number;
  effectivePaletteColors: number;
  paddingColor: string;
  selectionCanvas: { width: number; height: number; ratio: number } | null;
  outputDirectory: string;
  selectedQueueId: string | null;
  busy: boolean;
  validSelection: boolean;
  onAspectChange: (value: string) => void;
  onCustomAspectChange: (value: string) => void;
  onScalingChange: (value: GifCanvasScaling) => void;
  onWidthChange: (value: number) => void;
  onFpsChange: (value: number) => void;
  onQualityChange: (value: number) => void;
  onPaddingChange: (value: string) => void;
  onChooseDirectory: () => void;
  addClipShortcut: string;
  onAddClip: () => void;
  onUpdateClip: () => void;
};

const GifSettingsPanel = ({ canvasAspect, customAspect, canvasScaling, width, fps, quality, effectivePaletteColors, paddingColor, selectionCanvas, outputDirectory, selectedQueueId, busy, validSelection, onAspectChange, onCustomAspectChange, onScalingChange, onWidthChange, onFpsChange, onQualityChange, onPaddingChange, onChooseDirectory, addClipShortcut, onAddClip, onUpdateClip }: GifSettingsPanelProps) => {
  const { t } = useTranslation();
  return (
  <section className="video-gif-panel video-gif-settings rounded-2xl border p-4 md:p-5">
    <div className="flex items-center gap-2 text-base font-semibold text-zinc-100"><SlidersHorizontal className="h-4 w-4 text-blue-400" /> {t('video.settingsHeading')}</div>
    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
      <div className="min-w-0 text-sm theme-text-muted"><span>{t('video.aspectRatio')}</span><Dropdown className="mt-1 w-full" triggerClassName="h-10 w-full text-sm" label={t('video.aspectRatio')} value={canvasAspect} options={[{ value: 'first-source', label: t('video.firstSource') }, { value: '16:9', label: '16:9' }, { value: '9:16', label: '9:16' }, { value: '1:1', label: '1:1' }, { value: '4:3', label: '4:3' }, { value: 'custom', label: t('video.custom') }]} onChange={onAspectChange} /></div>
      {canvasAspect === 'custom' && <label className="text-sm theme-text-muted">{t('video.customRatio')}<input aria-label={t('video.customRatio')} value={customAspect} onChange={(event) => onCustomAspectChange(event.target.value)} className="theme-surface-control mt-1 h-10 w-full rounded-lg border px-3 text-sm" placeholder="16:9" /></label>}
      <label className="min-w-0 text-sm theme-text-muted">{t('video.width')}<div className="relative mt-1"><input aria-label={`${t('video.width')} GIF`} type="number" min="16" max="4096" value={width} onChange={(event) => onWidthChange(Number(event.target.value))} className="theme-surface-control h-10 w-full rounded-lg border px-3 pr-12 text-sm" /><span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs theme-text-muted">px</span></div></label>
      <div className="min-w-0 text-sm theme-text-muted"><span>{t('video.scaling')}</span><Dropdown className="mt-1 w-full" triggerClassName="h-10 w-full text-sm" label={t('video.scaling')} value={canvasScaling} options={[{ value: 'fit', label: t('video.fit') }, { value: 'fill', label: t('video.fill') }, { value: 'stretch', label: t('video.stretch') }]} onChange={(value) => onScalingChange(value as GifCanvasScaling)} /></div>
      <label className="min-w-0 text-sm theme-text-muted">{t('video.frameRate')}<div className="relative mt-1"><input aria-label="GIF FPS" type="number" min="1" max="60" value={fps} onChange={(event) => onFpsChange(Number(event.target.value))} className="theme-surface-control h-10 w-full rounded-lg border px-3 pr-14 text-sm" /><span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs theme-text-muted">FPS</span></div></label>
      <label title={`${t('video.qualityHelp')} (${effectivePaletteColors} colors)`} className="min-w-0 text-sm theme-text-muted">{t('video.quality')} <span className="theme-text-primary">{quality}</span><input aria-label={`${t('video.quality')} GIF. ${t('video.qualityHelp')}`} type="range" min="0" max="100" value={quality} onChange={(event) => onQualityChange(clampGifQuality(Number(event.target.value)))} style={{ '--quality-progress': `${quality}%` } as CSSProperties} className="video-gif-quality-slider mt-3 w-full" /></label>
      <div className="min-w-0 text-sm theme-text-muted"><span>{t('video.paddingColor')}</span>{canvasScaling === 'fit' ? <div className="video-gif-padding-control theme-surface-control relative mt-1 flex h-10 w-full items-center gap-2 rounded-lg border px-3"><span className="h-5 w-5 shrink-0 rounded border" style={{ backgroundColor: paddingColor }} /><span className="min-w-0 flex-1 truncate font-mono text-sm theme-text-primary">{paddingColor.toUpperCase()}</span><ChevronDown className="h-4 w-4 shrink-0 theme-text-muted" /><input aria-label={t('video.paddingColor')} type="color" value={paddingColor} onChange={(event) => onPaddingChange(event.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" /></div> : <div className="theme-disabled-control mt-1 flex h-10 items-center rounded-lg border px-3 text-sm">—</div>}</div>
    </div>
    <div className="mt-3 grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
      <div className="video-gif-output-summary min-w-0"><div className="flex min-h-10 items-center justify-between gap-3 px-1"><span className="text-sm theme-text-muted">{t('video.outputResolution')}</span><span className="font-mono text-sm theme-text-primary">{selectionCanvas ? `${selectionCanvas.width} × ${selectionCanvas.height} · ${formatAspectLabel(selectionCanvas.ratio)}` : '—'}</span></div></div>
      <div className="min-w-0"><span className="text-sm theme-text-muted">{t('video.outputFolder')}</span><button type="button" onClick={onChooseDirectory} title={t('video.chooseOutputFolder')} className="theme-surface-control mt-1 flex h-11 w-full items-center gap-2 rounded-lg border px-3 text-left text-sm"><FolderOpen className="h-4 w-4 shrink-0" /><span className="truncate" title={outputDirectory || t('video.sameAsInput')}>{outputDirectory || t('video.sameAsInput')}</span></button></div>
      {selectedQueueId ? <button type="button" onClick={onUpdateClip} disabled={!validSelection || busy} className="h-11 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-40"><Save className="mr-1 inline h-4 w-4" /> {t('video.updateClip')}</button> : <button type="button" onClick={onAddClip} disabled={!validSelection || busy} className="h-11 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-40"><Plus className="mr-1 inline h-4 w-4" /> {t('video.addClip')} {addClipShortcut && <kbd className="shortcut-keycap ml-1 border-white/30 bg-white/10 text-white">{addClipShortcut}</kbd>}</button>}
    </div>
    {selectedQueueId && <p className="mt-2 text-xs text-amber-300">{t('video.editingSavedClip')}</p>}
  </section>
  );
};

export const VideoToGifTab = ({ active = true }: { active?: boolean }) => {
  const { t } = useTranslation();
  const queue = useVideoGifStore((state) => state.queue);
  const addQueueItem = useVideoGifStore((state) => state.add);
  const updateQueueItem = useVideoGifStore((state) => state.update);
  const removeQueueItem = useVideoGifStore((state) => state.remove);
  const duplicateQueueItem = useVideoGifStore((state) => state.duplicate);
  const clearQueue = useVideoGifStore((state) => state.clear);
  const clearCompleted = useVideoGifStore((state) => state.clearCompleted);
  const [video, setVideo] = useState<VideoInfo | null>(null);
  const [sources, setSources] = useState<VideoSource[]>([]);
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [sourceListOpen, setSourceListOpen] = useState(true);
  const [width, setWidth] = useState(640);
  const [fps, setFps] = useState(12);
  const [quality, setQuality] = useState(80);
  const [outputDirectory, setOutputDirectory] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [visibleRange, setVisibleRange] = useState<TimelineRange>({ start: 0, end: 0 });
  const [draggingHandle, setDraggingHandle] = useState<Handle | null>(null);
  const [selectedQueueId, setSelectedQueueId] = useState<string | null>(null);
  const [selectionRange, setSelectionRange] = useState({ start: 0, end: 0 });
  const [hasInMarker, setHasInMarker] = useState(false);
  const [hasOutMarker, setHasOutMarker] = useState(false);
  const [canvasAspect, setCanvasAspect] = useState('first-source');
  const [customAspect, setCustomAspect] = useState('16:9');
  const [canvasScaling, setCanvasScaling] = useState<GifCanvasScaling>('fit');
  const [paddingColor, setPaddingColor] = useState('#000000');
  const [busy, setBusy] = useState(false);
  const [renderingAll, setRenderingAll] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderTick, setRenderTick] = useState(Date.now());
  const [renderSession, setRenderSession] = useState<{ currentId: string | null; startedAt: number; completed: number; total: number }>({ currentId: null, startedAt: 0, completed: 0, total: 0 });
  const [renderSummary, setRenderSummary] = useState<RenderSummary | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [clearQueueOpen, setClearQueueOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const cancelRequested = useRef(false);
  const videoPickerOpen = useRef(false);
  const directoryPickerOpen = useRef(false);
  const activeSourceIdRef = useRef<string | null>(null);
  const selectionUserEdited = useRef(false);
  const [timelineViewportWidth, setTimelineViewportWidth] = useState(0);
  const shortcutPresets = useShortcutStore((state) => state.presets);
  const activePresetId = useShortcutStore((state) => state.activePresetId);

  useEffect(() => { activeSourceIdRef.current = activeSourceId; }, [activeSourceId]);

  useEffect(() => {
    const element = timelineRef.current;
    if (!element) return;
    const update = () => setTimelineViewportWidth(element.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [video]);

  const sourceSegments = useMemo(() => buildSourceSegments(sources.filter((source) => source.status === 'ready')), [sources]);
  const timelineDuration = totalSourceDuration(sources.filter((source) => source.status === 'ready'));
  const activeSegment = sourceSegments.find((segment) => segment.source.id === activeSourceId) ?? null;
  const currentGlobalTime = activeSegment ? (localToGlobalTime(sourceSegments, activeSourceId ?? '', currentTime) ?? currentTime) : currentTime;
  const selectionStartGlobal = selectionRange.start;
  const selectionEndGlobal = selectionRange.end;
  const effectivePaletteColors = gifPaletteColorsForQuality(quality);
  const selectionSlices = useMemo(() => hasValidGifSelection({ inPoint: hasInMarker ? selectionRange.start : null, outPoint: hasOutMarker ? selectionRange.end : null })
    ? resolveCrossSourceSelection(sourceSegments, selectionRange.start, selectionRange.end)
    : [], [hasInMarker, hasOutMarker, selectionRange.end, selectionRange.start, sourceSegments]);
  const firstSelectedSource = selectionSlices[0] ? sources.find((source) => source.id === selectionSlices[0].sourceId) : undefined;
  const selectionCanvas = firstSelectedSource ? canvasDimensions(width, canvasAspect, firstSelectedSource.width, firstSelectedSource.height, customAspect) : null;

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('nd-gif-settings-state', { detail: { width, fps, quality, sourceWidth: video?.width } }));
  }, [fps, quality, video?.width, width]);

  useEffect(() => {
    const applyPreset = (event: Event) => {
      const preset = (event as CustomEvent<{ width: number; fps: number; quality: number }>).detail;
      setWidth(Math.min(preset.width, video?.width ?? preset.width));
      setFps(preset.fps);
      setQuality(clampGifQuality(preset.quality));
    };
    window.addEventListener('nd-apply-gif-preset', applyPreset);
    return () => window.removeEventListener('nd-apply-gif-preset', applyPreset);
  }, [video]);

  const updateSource = useCallback((id: string, patch: Partial<VideoSource>) => {
    setSources((current) => current.map((source) => source.id === id ? { ...source, ...patch } : source));
  }, []);

  const setSelectionMarkers = useCallback((start: number | null, end: number | null) => {
    selectionUserEdited.current = true;
    const duration = timelineDuration || video?.duration || 0;
    const nextStart = start === null ? 0 : clampTime(start, duration);
    const nextEnd = end === null ? 0 : clampTime(end, duration);
    setHasInMarker(start !== null);
    setHasOutMarker(end !== null);
    setSelectionRange({ start: nextStart, end: nextEnd });
    if (start !== null && end !== null && nextEnd > nextStart) {
      const mappedStart = globalToLocalTime(sourceSegments, nextStart);
      const mappedEnd = globalToLocalTime(sourceSegments, nextEnd);
      if (mappedStart && mappedEnd && mappedStart.sourceId === mappedEnd.sourceId) {
        updateSource(mappedStart.sourceId, { inPoint: mappedStart.localTime, outPoint: mappedEnd.localTime });
      }
    } else {
      const marker = start ?? end;
      const mappedMarker = marker === null ? null : globalToLocalTime(sourceSegments, clampTime(marker, duration));
      if (mappedMarker) updateSource(mappedMarker.sourceId, { inPoint: mappedMarker.localTime, outPoint: mappedMarker.localTime });
    }
  }, [sourceSegments, timelineDuration, updateSource, video?.duration]);

  const setInMarker = useCallback((value: number | null) => {
    const duration = timelineDuration || video?.duration || 0;
    if (value === null) {
      setSelectionMarkers(null, hasOutMarker ? selectionEndGlobal : null);
      return;
    }
    const next = clampTime(value, duration);
    const markers = markIn({ inPoint: hasInMarker ? selectionStartGlobal : null, outPoint: hasOutMarker ? selectionEndGlobal : null }, next);
    setSelectionMarkers(markers.inPoint, markers.outPoint);
  }, [hasInMarker, hasOutMarker, selectionEndGlobal, selectionStartGlobal, setSelectionMarkers, timelineDuration, video?.duration]);

  const setOutMarker = useCallback((value: number | null) => {
    const duration = timelineDuration || video?.duration || 0;
    if (value === null) {
      setSelectionMarkers(hasInMarker ? selectionStartGlobal : null, null);
      return;
    }
    const next = clampTime(value, duration);
    const markers = markOut({ inPoint: hasInMarker ? selectionStartGlobal : null, outPoint: hasOutMarker ? selectionEndGlobal : null }, next);
    setSelectionMarkers(markers.inPoint, markers.outPoint);
  }, [hasInMarker, hasOutMarker, selectionEndGlobal, selectionStartGlobal, setSelectionMarkers, timelineDuration, video?.duration]);

  const seek = useCallback((value: number) => {
    if (!video) return;
    const next = clampTime(value, video.duration);
    setCurrentTime(next);
    if (videoRef.current) videoRef.current.currentTime = next;
  }, [video]);

  const loadVideo = useCallback(async (path: string, selection?: Pick<GifQueueItem, 'inPoint' | 'outPoint' | 'width' | 'fps' | 'quality' | 'paletteColors' | 'outputDirectory'>, infoOverride?: VideoInfo, sourceId?: string, preserveGlobalSelection = false) => {
    setError(null); setMessage(''); setRenderSummary(null);
    try {
      const info = infoOverride ?? await invoke<VideoInfo>('probe_video', { path });
      const resolvedSourceId = sourceId ?? sources.find((source) => source.path === path)?.id ?? `source-${crypto.randomUUID()}`;
      const nextIn = selection ? clampTime(selection.inPoint, info.duration) : 0;
      const nextOut = selection ? clampTime(selection.outPoint, info.duration) : info.duration;
      const source = sources.find((candidate) => candidate.id === resolvedSourceId);
      const restoredIn = selection ? nextIn : clampTime(source?.inPoint ?? 0, info.duration);
      const restoredOut = selection ? Math.max(nextIn, nextOut) : Math.max(restoredIn, clampTime(source?.outPoint ?? info.duration, info.duration));
      const restoredQuality = selection ? (selection.paletteColors == null ? clampGifQuality(selection.quality) : gifQualityForPaletteColors(selection.paletteColors, selection.quality)) : 80;
      setVideo(info); setActiveSourceId(resolvedSourceId); activeSourceIdRef.current = resolvedSourceId;
      setCurrentTime(restoredIn);
      if (selection && !preserveGlobalSelection) {
        selectionUserEdited.current = false;
        setSelectionRange({ start: restoredIn, end: restoredOut });
        setHasInMarker(true);
        setHasOutMarker(restoredOut > restoredIn);
      }
      setWidth(selection?.width ?? Math.min(1280, info.width)); setFps(selection?.fps ?? 12); setQuality(restoredQuality); setOutputDirectory(selection?.outputDirectory ?? '');
      setSources((current) => current.some((candidate) => candidate.id === resolvedSourceId)
        ? current.map((candidate) => candidate.id === resolvedSourceId ? { ...candidate, ...info, id: resolvedSourceId, name: fileName(path), status: 'ready', error: undefined, inPoint: restoredIn, outPoint: restoredOut } : candidate)
        : [...current, { ...info, id: resolvedSourceId, name: fileName(path), status: 'ready', inPoint: restoredIn, outPoint: restoredOut }]);
      window.setTimeout(() => { if (videoRef.current) videoRef.current.currentTime = nextIn; }, 0);
    } catch (loadError) { setVideo(null); setError(String(loadError)); }
  }, [sources]);

  useEffect(() => {
    const activeSource = sources.find((source) => source.id === activeSourceId && source.status === 'ready');
    if (!activeSource || selectionUserEdited.current || selectionRange.end > selectionRange.start || activeSource.duration <= 0) return;
    setHasInMarker(true);
    setHasOutMarker(true);
    setSelectionRange({ start: 0, end: activeSource.duration });
    updateSource(activeSource.id, { inPoint: 0, outPoint: activeSource.duration });
  }, [activeSourceId, selectionRange.end, selectionRange.start, sources, updateSource]);

  const importVideoPaths = useCallback(async (paths: string[]) => {
    const uniquePaths = [...new Set(paths.filter(supportedVideoPath))].filter((path) => !sources.some((source) => source.path === path));
    if (!uniquePaths.length) { if (paths.length) setError('Those videos are already in the source list.'); return; }
    const placeholders = uniquePaths.map((path) => ({ id: `source-${crypto.randomUUID()}`, path, name: fileName(path), status: 'loading' as const, duration: 0, width: 0, height: 0, codec: '', inPoint: 0, outPoint: 0 }));
    setSources((current) => [...current, ...placeholders]);
    let firstReady = Boolean(activeSourceIdRef.current);
    let failures = 0;
    let cursor = 0;
    const probeWorker = async () => {
      while (cursor < placeholders.length) {
        const placeholder = placeholders[cursor++];
        try {
          const info = await invoke<VideoInfo>('probe_video', { path: placeholder.path });
          const source = { ...placeholder, ...info, status: 'ready' as const, name: fileName(placeholder.path), inPoint: 0, outPoint: info.duration };
          updateSource(placeholder.id, source);
          if (!firstReady) { firstReady = true; await loadVideo(placeholder.path, undefined, info, placeholder.id); }
        } catch (importError) {
          failures += 1;
          updateSource(placeholder.id, { status: 'error', error: String(importError) });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(2, placeholders.length) }, () => probeWorker()));
    if (failures) setError(`${failures} video${failures === 1 ? '' : 's'} could not be imported.`);
  }, [loadVideo, sources, updateSource]);

  useEffect(() => {
    if (!active) return;
    const listener = getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === 'drop') {
        const candidates = event.payload.paths.filter(supportedVideoPath);
        if (candidates.length) void importVideoPaths(candidates); else setError('Please drop a supported video file.');
      }
    });
    return () => { listener.then((unlisten) => unlisten()); };
  }, [active, importVideoPaths]);

  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setRenderTick(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    if (!active) return;
    let unlisten: (() => void) | undefined;
    void listen<number>('video-gif-progress', (event) => {
      const progress = Math.max(0, Math.min(1, Number(event.payload) || 0));
      setRenderProgress(progress);
      if (renderSession.currentId) updateQueueItem(renderSession.currentId, { progress, elapsedMs: renderSession.startedAt ? Date.now() - renderSession.startedAt : undefined });
    }).then((stop) => { unlisten = stop; });
    return () => { unlisten?.(); };
  }, [active, renderSession.currentId, renderSession.startedAt, updateQueueItem]);

  const chooseVideo = async () => {
    if (videoPickerOpen.current) return;
    videoPickerOpen.current = true;
    try {
      const selected = await openNativeDialog({ multiple: true, filters: [getVideoDialogFilter()] });
      const paths = Array.isArray(selected) ? selected : typeof selected === 'string' ? [selected] : [];
      if (paths.length) { setSelectedQueueId(null); await importVideoPaths(paths); }
    } finally {
      videoPickerOpen.current = false;
    }
  };
  const chooseOutputDirectory = async () => {
    if (directoryPickerOpen.current) return;
    directoryPickerOpen.current = true;
    try {
      const selected = await openNativeDialog({ directory: true, multiple: false });
      if (typeof selected === 'string') setOutputDirectory(selected);
    } catch (pickerError) {
      setError(`Could not choose output folder: ${String(pickerError)}`);
    } finally {
      directoryPickerOpen.current = false;
    }
  };

  const selectSource = useCallback(async (sourceId: string, localTime?: number) => {
    const source = sources.find((candidate) => candidate.id === sourceId);
    if (!source || source.status !== 'ready') return;
    await loadVideo(source.path, { inPoint: source.inPoint, outPoint: source.outPoint, width, fps, quality, outputDirectory }, { ...source }, source.id, true);
    if (localTime !== undefined) window.setTimeout(() => seek(localTime), 0);
  }, [fps, loadVideo, outputDirectory, quality, seek, sources, width]);

  const moveSource = (sourceId: string, direction: -1 | 1) => {
    const current = sources;
    const index = current.findIndex((source) => source.id === sourceId);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= current.length) return;
    const currentReady = current.filter((source) => source.status === 'ready');
    const selectedSlices = resolveCrossSourceSelection(buildSourceSegments(currentReady), selectionRange.start, selectionRange.end);
    const reordered = [...current];
    [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
    if (selectedSlices.length) {
      const nextSegments = buildSourceSegments(reordered.filter((source) => source.status === 'ready'));
      const nextIndexes = selectedSlices.map((slice) => nextSegments.findIndex((segment) => segment.source.id === slice.sourceId));
      const contiguous = nextIndexes.every((segmentIndex, position) => segmentIndex >= 0 && (position === 0 || segmentIndex === nextIndexes[position - 1] + 1));
      const firstSegment = nextSegments[nextIndexes[0]];
      const lastSegment = nextSegments[nextIndexes[nextIndexes.length - 1]];
      if (contiguous && firstSegment && lastSegment) {
        setSelectionRange({ start: firstSegment.start + selectedSlices[0].inPoint, end: lastSegment.start + selectedSlices[selectedSlices.length - 1].outPoint });
        setHasInMarker(true); setHasOutMarker(true);
      } else if (firstSegment) {
        setSelectionRange({ start: firstSegment.start + selectedSlices[0].inPoint, end: firstSegment.start + selectedSlices[0].outPoint });
        setHasInMarker(true); setHasOutMarker(true);
        setError('Source order changed; the selected range was narrowed to its first source.');
      }
    }
    setSources(reordered);
  };

  const removeSource = (sourceId: string) => {
    if (queue.some((item) => item.status !== 'completed' && (item.sourceId === sourceId || item.sourceSegments?.some((segment) => segment.sourceId === sourceId)))) {
      setError('This source has queued work. Finish or remove those jobs before removing it.');
      return;
    }
    const remaining = sources.filter((source) => source.id !== sourceId);
    const selectedSlices = resolveCrossSourceSelection(sourceSegments, selectionRange.start, selectionRange.end).filter((slice) => slice.sourceId !== sourceId);
    if (selectedSlices.length) {
      const nextSegments = buildSourceSegments(remaining.filter((source) => source.status === 'ready'));
      const firstSegment = nextSegments.find((segment) => segment.source.id === selectedSlices[0].sourceId);
      const lastSegment = nextSegments.find((segment) => segment.source.id === selectedSlices[selectedSlices.length - 1].sourceId);
      if (firstSegment && lastSegment) {
        setSelectionRange({ start: firstSegment.start + selectedSlices[0].inPoint, end: lastSegment.start + selectedSlices[selectedSlices.length - 1].outPoint });
        setHasInMarker(true); setHasOutMarker(true);
      }
    } else if (sources.some((source) => source.id === sourceId && source.status === 'ready')) {
      setSelectionRange({ start: 0, end: 0 });
      setHasInMarker(false);
      setHasOutMarker(false);
    }
    setSources(remaining);
    if (activeSourceId !== sourceId) return;
    const next = remaining.find((source) => source.status === 'ready');
    if (next) void selectSource(next.id); else { setActiveSourceId(null); activeSourceIdRef.current = null; setVideo(null); }
  };

  const seekGlobal = useCallback((value: number) => {
    const mapped = globalToLocalTime(sourceSegments, value);
    if (!mapped) return;
    if (mapped.sourceId !== activeSourceIdRef.current) void selectSource(mapped.sourceId, mapped.localTime);
    else seek(mapped.localTime);
  }, [seek, selectSource, sourceSegments]);

  const applyQueueItem = async (item: GifQueueItem) => {
    setSelectedQueueId(item.id);
    if (item.sourceSegments?.length) {
      const currentIndexes = item.sourceSegments.map((segment) => sourceSegments.findIndex((candidate) => candidate.source.id === segment.sourceId));
      const contiguous = currentIndexes.every((index, position) => index >= 0 && (position === 0 || index === currentIndexes[position - 1] + 1));
      const first = item.sourceSegments[0];
      const source = sources.find((candidate) => candidate.id === first.sourceId);
      if (!source) { setError('A source used by this combined GIF is no longer available.'); return; }
      if (contiguous) {
        const firstSegment = sourceSegments[currentIndexes[0]];
        const lastSegment = sourceSegments[currentIndexes[currentIndexes.length - 1]];
        const lastQueued = item.sourceSegments[item.sourceSegments.length - 1];
        setSelectionRange({ start: firstSegment.start + first.inPoint, end: lastSegment.start + lastQueued.outPoint });
        setHasInMarker(true);
        setHasOutMarker(true);
        setVisibleRange(selectionViewport({ inPoint: firstSegment.start + first.inPoint, outPoint: lastSegment.start + lastQueued.outPoint }, timelineDuration));
      } else {
        setError('Source order changed; the queued combined range remains preserved but is not shown as one continuous range.');
      }
      await loadVideo(source.path, { width: item.width, fps: item.fps, quality: item.quality, paletteColors: item.paletteColors, outputDirectory: item.outputDirectory, inPoint: first.inPoint, outPoint: first.outPoint }, { ...source }, source.id, true);
      return;
    }
    if (item.sourceId) {
      const source = sources.find((candidate) => candidate.id === item.sourceId);
      const segment = sourceSegments.find((candidate) => candidate.source.id === item.sourceId);
      if (source) {
        if (segment) {
          setSelectionRange({ start: segment.start + item.inPoint, end: segment.start + item.outPoint });
          setHasInMarker(true);
          setHasOutMarker(item.outPoint > item.inPoint);
          setVisibleRange(selectionViewport({ inPoint: segment.start + item.inPoint, outPoint: segment.start + item.outPoint }, timelineDuration));
        }
        await loadVideo(source.path, item, { ...source }, source.id, true); return;
      }
    }
    else if (!video || video.path !== item.sourcePath) { await loadVideo(item.sourcePath, item); return; }
    else {
      setSelectionRange({ start: clampTime(item.inPoint, timelineDuration), end: clampTime(item.outPoint, timelineDuration) });
      setHasInMarker(true); setHasOutMarker(item.outPoint > item.inPoint);
      setWidth(item.width); setFps(item.fps); setQuality(item.paletteColors == null ? clampGifQuality(item.quality) : gifQualityForPaletteColors(item.paletteColors, item.quality)); setOutputDirectory(item.outputDirectory);
      setVisibleRange(selectionViewport(item, timelineDuration || video.duration)); seek(item.inPoint);
    }
  };

  const updateFromPointer = useCallback((clientX: number, handle: Handle) => {
    if (!video || !timelineRef.current || !activeSegment) return;
    const globalValue = timeFromPointer(clientX, timelineRef.current.getBoundingClientRect(), visibleRange, timelineDuration);
    if (handle === 'playhead') { seekGlobal(globalValue); return; }
    if (handle === 'in') setInMarker(globalValue);
    else if (handle === 'out') setOutMarker(globalValue);
  }, [activeSegment, seekGlobal, setInMarker, setOutMarker, timelineDuration, video, visibleRange]);
  const handleTimelinePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => { if (event.button !== 0 || (event.target as HTMLElement).closest('[data-timeline-handle]')) return; event.currentTarget.setPointerCapture?.(event.pointerId); setDraggingHandle('playhead'); updateFromPointer(event.clientX, 'playhead'); }, [updateFromPointer]);
  const handleTimelinePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => { if (draggingHandle) updateFromPointer(event.clientX, draggingHandle); }, [draggingHandle, updateFromPointer]);
  const handleTimelinePointerStop = useCallback(() => setDraggingHandle(null), []);
  const handleMarkerPointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>, handle: 'in' | 'out') => { event.stopPropagation(); setDraggingHandle(handle); }, []);
  const handleZoom = useCallback((factor: number, anchor = currentGlobalTime) => { if (video && timelineDuration > 0) setVisibleRange((range) => zoomTimeline(range, timelineDuration, factor, anchor)); }, [currentGlobalTime, timelineDuration, video]);
  const panTimeline = useCallback((deltaPixels: number) => {
    if (!video || !timelineRef.current || visibleRange.end <= visibleRange.start || timelineDuration <= 0) return;
    setVisibleRange(panTimelineForRange(visibleRange, timelineDuration, deltaPixels, timelineRef.current.clientWidth));
  }, [timelineDuration, video, visibleRange]);
  const handleTimelineWheel = useCallback((event: ReactWheelEvent<HTMLDivElement>) => { if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey) { event.preventDefault(); panTimeline(event.deltaX || event.deltaY); } }, [panTimeline]);
  const handleOverviewClick = useCallback((clientX: number, element: HTMLDivElement) => {
    if (!video || timelineDuration <= 0) return;
    const rect = element.getBoundingClientRect();
    const next = ((clientX - rect.left) / rect.width) * timelineDuration;
    const span = visibleRange.end - visibleRange.start;
    const start = Math.max(0, Math.min(timelineDuration - span, next - span / 2));
    setVisibleRange({ start, end: start + span });
  }, [timelineDuration, video, visibleRange]);
  const togglePlayback = useCallback(() => { if (!videoRef.current) return; if (videoRef.current.paused) void videoRef.current.play(); else videoRef.current.pause(); }, []);
  const setInAtPlayhead = useCallback(() => {
    if (!video) return;
    const next = activeSegment && video.frameRateMode !== 'vfr'
      ? activeSegment.start + snapToFrame(currentTime, video.fps, video.duration)
      : currentGlobalTime;
    setInMarker(next);
    if (videoRef.current?.paused && next !== currentGlobalTime) seek(next - (activeSegment?.start ?? 0));
  }, [activeSegment, currentGlobalTime, currentTime, seek, setInMarker, video]);
  const setOutAtPlayhead = useCallback(() => {
    if (!video) return;
    const next = activeSegment && video.frameRateMode !== 'vfr'
      ? activeSegment.start + snapToFrame(currentTime, video.fps, video.duration)
      : currentGlobalTime;
    setOutMarker(next);
    if (videoRef.current?.paused && next !== currentGlobalTime) seek(next - (activeSegment?.start ?? 0));
  }, [activeSegment, currentGlobalTime, currentTime, seek, setOutMarker, video]);
  const commitTimeFields = useCallback(() => {
    selectionUserEdited.current = true;
  }, []);

  useEffect(() => {
    if (!draggingHandle) return;
    const move = (event: PointerEvent) => updateFromPointer(event.clientX, draggingHandle); const stop = () => setDraggingHandle(null);
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); };
  }, [draggingHandle, visibleRange, video, currentTime, seek]);

  const validSelection = Boolean(video && selectionCanvas && selectionEndGlobal > selectionStartGlobal && selectionSlices.length > 0);
  const nextName = () => {
    const stem = selectionSlices.length > 1
      ? `${sourceStem(selectionSlices[0]?.sourcePath ?? 'video')}_to_${sourceStem(selectionSlices[selectionSlices.length - 1]?.sourcePath ?? 'video')}`
      : sourceStem(selectionSlices[0]?.sourcePath ?? video?.path ?? 'video');
    let index = 1; while (queue.some((item) => item.name === `${stem}_${String(index).padStart(3, '0')}.gif`)) index += 1; return `${stem}_${String(index).padStart(3, '0')}.gif`;
  };
  const snapshot = (name: string): GifQueueItem | null => {
    if (!video || !validSelection) return null;
    const segments: GifQueueSegment[] = selectionSlices.map((segment) => ({ ...segment }));
    const canvas: GifCanvasSnapshot = { aspectRatio: canvasAspect, customAspectRatio: canvasAspect === 'custom' ? customAspect : undefined, width: selectionCanvas!.width, height: selectionCanvas!.height, scalingMode: canvasScaling, paddingColor };
    const optimizedSingleSource = segments.length === 1 && canvasAspect === 'first-source' && canvasScaling === 'fit';
    return { id: crypto.randomUUID(), sourceId: segments[0]?.sourceId, sourcePath: segments[0]?.sourcePath ?? video.path, sourceName: segments[0]?.sourceName ?? fileName(video.path), name, inPoint: segments.length === 1 ? segments[0].inPoint : selectionStartGlobal, outPoint: segments.length === 1 ? segments[0].outPoint : selectionEndGlobal, width: canvas.width, height: canvas.height, fps, quality, paletteColors: effectivePaletteColors, outputDirectory, status: 'queued', renderMode: optimizedSingleSource ? 'single' : 'cross-source', sourceSegments: optimizedSingleSource ? undefined : segments, canvas: optimizedSingleSource ? undefined : canvas };
  };
  const addToQueue = () => {
    if (!video) return;
    if (!validSelection) { setError('Choose an In/Out range with a duration greater than zero.'); return; }
    const item = snapshot(nextName()); if (!item) return; addQueueItem(item); setSelectedQueueId(null); setError(null); setMessage(`Added ${item.name} to the render queue.`);
  };
  const updateClip = () => {
    if (!selectedQueueId || !video) return;
    if (!validSelection) { setError('Choose an In/Out range with a duration greater than zero.'); return; }
    const existing = queue.find((item) => item.id === selectedQueueId);
    const next = existing ? snapshot(existing.name) : null;
    if (!next) return;
    const { id: _id, ...patch } = next;
    updateQueueItem(selectedQueueId, { ...patch, status: 'queued', error: undefined, outputPath: undefined });
    setMessage('Clip updated. Its saved settings are now refreshed.'); setError(null);
  };
  const renderOne = async (item: GifQueueItem) => {
    updateQueueItem(item.id, { status: 'rendering', progress: 0, error: undefined });
    setRenderProgress(0);
    setRenderSession((session) => ({ ...session, currentId: item.id, startedAt: Date.now() }));
    try {
      const output = await invoke<string>('export_video_to_gif', { options: { inputPath: item.sourcePath, inPoint: item.inPoint, outPoint: item.outPoint, width: item.width, fps: item.fps, quality: item.quality, paletteColors: item.paletteColors ?? null, outputDirectory: item.outputDirectory || null, outputFilename: item.name, renderMode: item.renderMode, sourceSegments: item.sourceSegments, canvas: item.canvas } });
      updateQueueItem(item.id, { status: 'completed', progress: 1, elapsedMs: renderSession.startedAt ? Date.now() - renderSession.startedAt : undefined, outputPath: output, error: undefined }); return true;
    } catch (renderError) { const detail = String(renderError); updateQueueItem(item.id, { status: /cancel/i.test(detail) ? 'cancelled' : 'failed', error: detail }); return false; }
  };
  const renderItems = async (items: GifQueueItem[]) => {
    if (!items.length || busy) return;
    setBusy(true); setRenderingAll(true); setError(null); setMessage(''); setRenderSummary(null); setRenderProgress(0); cancelRequested.current = false; setRenderSession({ currentId: null, startedAt: Date.now(), completed: 0, total: items.length });
    let successful = 0; let failed = 0; let cancelled = 0; const folders = new Set<string>();
    try {
      for (const item of items) {
        if (cancelRequested.current) { updateQueueItem(item.id, { status: 'cancelled', progress: 0, error: 'Rendering cancelled by user.' }); cancelled += 1; continue; }
        const ok = await renderOne(item); if (ok) successful += 1; else if (cancelRequested.current) cancelled += 1; else failed += 1;
        setRenderSession((session) => ({ ...session, completed: session.completed + 1 })); setRenderProgress(0);
        setMessage(`Rendered ${successful} of ${items.length} clip${items.length === 1 ? '' : 's'}…`);
        if (ok) { const latest = useVideoGifStore.getState().queue.find((candidate) => candidate.id === item.id); if (latest?.outputPath) folders.add(parentDirectory(latest.outputPath)); }
      }
    } finally {
      setBusy(false); setRenderingAll(false); setRenderProgress(0); setRenderSession({ currentId: null, startedAt: 0, completed: items.length, total: items.length }); setRenderSummary({ successful, failed, cancelled, folders: [...folders] });
      setMessage(`Render complete: ${successful} successful${failed ? ` · ${failed} failed` : ''}${cancelled ? ` · ${cancelled} cancelled` : ''}.`);
    }
  };
  const renderAll = () => void renderItems(queue.filter((item) => item.status !== 'completed'));
  const retryFailed = () => void renderItems(queue.filter((item) => item.status === 'failed'));
  const cancelRendering = async () => { cancelRequested.current = true; try { await invoke('cancel_video_gif_render'); } catch { /* The loop still stops between items. */ } };
  const requestClearQueue = () => { if (busy || renderingAll || statusCounts.rendering > 0 || queue.length === 0) return; setClearQueueOpen(true); };
  const confirmClearQueue = () => {
    setClearQueueOpen(false);
    if (busy || renderingAll || statusCounts.rendering > 0 || queue.length === 0) return;
    clearQueue();
    setSelectedQueueId(null);
    setRenameId(null);
    setRenderSummary(null);
    setMessage('');
    setError(null);
  };
  const switchSource = (direction: -1 | 1) => {
    if (!activeSourceId) return;
    const next = nextSourceId(sourceSegments, activeSourceId, direction);
    if (next) void selectSource(next);
  };
  useShortcutHandlers('video', {
    'video.playPause': togglePlayback,
    'video.previousFrame': () => { if (video) seek(currentTime - frameStep(video.frameRateMode === 'vfr' ? undefined : video.fps)); },
    'video.nextFrame': () => { if (video) seek(currentTime + frameStep(video.frameRateMode === 'vfr' ? undefined : video.fps)); },
    'video.backTenFrames': () => { if (video) seek(currentTime - frameStep(video.frameRateMode === 'vfr' ? undefined : video.fps) * 10); },
    'video.forwardTenFrames': () => { if (video) seek(currentTime + frameStep(video.frameRateMode === 'vfr' ? undefined : video.fps) * 10); },
    'video.setIn': setInAtPlayhead,
    'video.setOut': setOutAtPlayhead,
    'video.zoomIn': () => handleZoom(2),
    'video.zoomOut': () => handleZoom(0.5),
    'video.fitTimeline': () => { if (video) setVisibleRange(fitTimeline(timelineDuration || video.duration)); },
    'video.homeSelection': () => seekGlobal(selectionStartGlobal),
    'video.endSelection': () => seekGlobal(selectionEndGlobal),
    'video.goToIn': () => seekGlobal(selectionStartGlobal),
    'video.goToOut': () => seekGlobal(selectionEndGlobal),
    'video.addVideos': chooseVideo,
    'video.previousSource': () => switchSource(-1),
    'video.nextSource': () => switchSource(1),
    'video.addGifClip': () => { if (!selectedQueueId) addToQueue(); },
    'queue.addToQueue': addToQueue,
    'queue.renderAll': renderAll,
    'queue.retryFailed': retryFailed,
    'queue.clearAll': requestClearQueue,
    'queue.clearCompleted': clearCompleted,
    'queue.cancel': cancelRendering,
    'queue.removeItem': () => { if (selectedQueueId) { removeQueueItem(selectedQueueId); setSelectedQueueId(null); } },
    'video.render': () => { const item = selectedQueueId ? queue.find((candidate) => candidate.id === selectedQueueId) : null; if (item) void renderItems([item]); },
  }, active && !clearQueueOpen);
  const startRename = (item: GifQueueItem) => { setRenameId(item.id); setRenameValue(item.name); };
  const commitRename = () => { if (!renameId) return; const next = renameValue.trim(); if (next) updateQueueItem(renameId, { name: next.endsWith('.gif') ? next : `${next}.gif`, status: 'queued', outputPath: undefined, error: undefined }); setRenameId(null); };
  const outputAccessRequest = (item: GifQueueItem) => ({ path: item.outputPath ?? '', allowedDirectory: item.outputDirectory || parentDirectory(item.sourceSegments?.[0]?.sourcePath ?? item.sourcePath) });
  const openOutput = async (item: GifQueueItem) => {
    if (!item.outputPath) { setError('This GIF has no completed output yet.'); return; }
    try { await invoke('open_gif_output', { request: outputAccessRequest(item) }); setError(null); }
    catch (openError) { setError(`Could not open ${item.name}: ${String(openError)}`); }
  };
  const revealOutput = async (item: GifQueueItem) => {
    if (!item.outputPath) { setError('This GIF has no completed output yet.'); return; }
    try { await invoke('reveal_gif_output', { request: outputAccessRequest(item) }); setError(null); }
    catch (revealError) { setError(`Could not reveal ${item.name}: ${String(revealError)}`); }
  };
  const openSummaryFolder = async () => {
    if (!renderSummary?.folders.length) return;
    if (renderSummary.folders.length > 1) { setMessage('Outputs span multiple folders; use Show in Finder/Explorer on each completed row.'); return; }
    try { await invoke('open_gif_output_folder', { directory: renderSummary.folders[0] }); } catch (openError) { setError(`Could not open output folder: ${String(openError)}`); }
  };

  const statusCounts = useMemo(() => summarizeQueue(queue.map((item) => item.status)), [queue]);
  const pendingItems = statusCounts.queued;
  const renderableItems = statusCounts.renderable;
  const shortcutPreset = useMemo(() => activeShortcutPreset({ presets: shortcutPresets, activePresetId }), [activePresetId, shortcutPresets]);
  const shortcutBinding = (id: ShortcutActionId) => {
    const action = getShortcutAction(id);
    const binding = Object.prototype.hasOwnProperty.call(shortcutPreset.bindings, id) ? shortcutPreset.bindings[id] : action?.defaultBinding ?? null;
    return formatBinding(binding ?? null);
  };
  const ticks = useMemo(() => video ? buildTimelineTicks(visibleRange, timelineViewportWidth, video.fps) : [], [timelineViewportWidth, video, visibleRange]);
  const zoomLevel = timelineDuration > 0 && visibleRange.end > visibleRange.start ? Math.max(1, timelineDuration / (visibleRange.end - visibleRange.start)) : 1;
  const renderElapsed = renderSession.startedAt ? Math.max(0, renderTick - renderSession.startedAt) : 0;
  const currentRender = renderSession.currentId ? queue.find((item) => item.id === renderSession.currentId) : null;
  const visibleMessage = error || (message && !/^Render complete:/i.test(message) ? message : null);
  const PlaybackIcon = playing ? Pause : Play;
  const queueCopy = getRenderQueueCopy();
  const localizedStatusLabel: Record<GifQueueStatus, string> = { queued: t('common.ready'), rendering: t('common.processing'), completed: t('common.completed'), failed: t('common.failed'), cancelled: t('common.cancelled') };
  const renderQueueItem = (item: GifQueueItem) => {
    const sourceCount = queueItemSourceCount(item);
    const duration = queueItemDuration(item);
    const progressValue = item.progress ?? renderProgress;
    const determinate = hasDeterminateProgress(progressValue);
    return <div key={item.id} className={`video-gif-queue-row rounded-xl border p-4 transition ${selectedQueueId === item.id ? 'border-blue-500/50 bg-blue-500/5' : ''}`}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="video-gif-queue-thumb flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg"><Film className="h-5 w-5" /></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="truncate text-base font-medium text-zinc-100">{renameId === item.id ? <input autoFocus value={renameValue} onChange={(event) => setRenameValue(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') commitRename(); if (event.key === 'Escape') setRenameId(null); }} onBlur={commitRename} className="theme-surface-control rounded-lg border px-2 py-1 text-sm" /> : item.name}</span>
            <span className={`flex items-center gap-1 text-sm ${statusClass[item.status]}`}>{item.status === 'rendering' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{item.status === 'completed' && <CheckCircle2 className="h-3.5 w-3.5" />}{localizedStatusLabel[item.status]}</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs theme-text-muted"><span>{sourceCount} source{sourceCount === 1 ? '' : 's'}</span><span>{formatTime(duration, true)}</span><span>{item.width} × {item.height ?? '—'}</span><span>{item.fps} FPS</span><span>Q{item.quality}</span></div>
          {item.status === 'rendering' && <div className="mt-2 flex items-center gap-2"><div className="video-gif-progress-track h-2 flex-1 overflow-hidden rounded-full">{determinate ? <div className="h-full rounded-full bg-blue-400 transition-all" style={{ width: `${Math.round(progressValue * 100)}%` }} /> : <div className="video-gif-progress-indeterminate h-full rounded-full bg-blue-400" />}</div><span className="text-xs text-blue-300">{determinate ? `${Math.round(progressValue * 100)}%` : 'Preparing…'} · {formatTime(renderElapsed / 1000, true)}</span></div>}
          {item.error && <div className="mt-1 break-words text-sm text-red-400">{item.error}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" aria-label={t('video.selectEditClip')} title={t('video.editClip')} onClick={() => void applyQueueItem(item)} className="theme-surface-control rounded-lg border p-2"><Eye className="h-4 w-4" /></button>
          {item.status === 'completed' && <>
            <button type="button" aria-label={t('common.open')} title={t('common.open')} onClick={() => void openOutput(item)} className="theme-surface-control flex items-center gap-1 rounded-lg border px-2 py-2 text-sm"><Play className="h-3.5 w-3.5" /> {t('common.open')}</button>
            <button type="button" aria-label={t('common.reveal')} title={t('common.reveal')} onClick={() => void revealOutput(item)} className="theme-surface-control rounded-lg border p-2"><FolderOpen className="h-4 w-4" /></button>
          </>}
          <details className="relative">
            <summary aria-label="More actions" title="More actions" className="theme-surface-control flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-lg border"><MoreHorizontal className="h-4 w-4" /></summary>
            <div className="theme-surface-elevated absolute right-0 top-10 z-30 min-w-36 rounded-xl border p-1 shadow-xl">
              <button type="button" onClick={() => startRename(item)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm video-gif-menu-item"><Save className="h-3.5 w-3.5" /> {t('video.rename')}</button>
              <button type="button" onClick={() => duplicateQueueItem(item.id, `${item.name.replace(/\.gif$/i, '')}-copy.gif`)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm video-gif-menu-item"><Copy className="h-3.5 w-3.5" /> {t('video.duplicate')}</button>
              <button type="button" disabled={busy} onClick={() => void renderItems([item])} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm video-gif-menu-item disabled:opacity-40"><Download className="h-3.5 w-3.5" /> {t('video.renderThisClip')}</button>
              <button type="button" disabled={busy} onClick={() => { removeQueueItem(item.id); if (selectedQueueId === item.id) setSelectedQueueId(null); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm video-gif-menu-item video-gif-menu-danger disabled:opacity-40"><X className="h-3.5 w-3.5" /> {t('common.remove')}</button>
            </div>
          </details>
        </div>
      </div>
    </div>;
  };
  useEffect(() => {
    if (timelineDuration <= 0) return;
    setVisibleRange((range) => clampVisibleRange(range, timelineDuration));
  }, [timelineDuration]);

  return <main className="video-gif-workspace flex-1 overflow-y-auto p-4 md:p-6">
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <section className="video-gif-panel rounded-3xl border p-4 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0"><div className="flex items-center gap-2"><Film className="h-4 w-4 text-blue-400" /><h2 className="text-base font-semibold text-zinc-100">{t('video.pageTitle')}</h2></div><p className="mt-1 truncate text-xs text-zinc-400">{video ? fileName(video.path) : t('video.description')}</p>{video && <p className="mt-1 text-xs text-slate-400">{video.width} × {video.height} · {video.fps ? `${video.fps.toFixed(2)} FPS` : t('video.fpsUnavailable')} · {formatTime(video.duration)}</p>}</div>
          <button type="button" onClick={chooseVideo} className="theme-surface-control flex h-10 items-center gap-2 rounded-xl border px-3 text-sm font-medium"><FolderOpen className="h-4 w-4" /> {t('video.addVideos')} {shortcutBinding('video.addVideos') && <kbd className="rounded border px-1.5 py-0.5 text-xs text-zinc-400">{shortcutBinding('video.addVideos')}</kbd>}</button>
        </div>
        {sources.length > 0 && <div className="mt-4 rounded-xl border p-2 theme-surface-elevated"><button type="button" onClick={() => setSourceListOpen((openState) => !openState)} className="flex w-full items-center justify-between px-2 py-1 text-left text-xs font-semibold theme-text-primary"><span>{t('video.sourcesStatus')} <span className="theme-text-muted">{t('video.readyStatus', { ready: sources.filter((source) => source.status === 'ready').length, total: sources.length })}</span></span>{sourceListOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}</button>{sourceListOpen && <div className="mt-1 space-y-1">{sources.map((source, index) => <div key={source.id} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${source.id === activeSourceId ? 'border-blue-500/50 bg-blue-500/5' : ''}`}><button type="button" disabled={source.status !== 'ready'} onClick={() => void selectSource(source.id)} className="min-w-0 flex-1 truncate text-left theme-text-primary disabled:opacity-50"><span>{source.name}</span><span className="ml-2 theme-text-muted">{source.status === 'loading' ? t('video.loading') : source.status === 'error' ? t('video.unavailable') : formatTime(source.duration)}</span></button><button type="button" aria-label={t('video.moveSourceUp')} title={t('video.moveSourceUp')} disabled={index === 0} onClick={() => moveSource(source.id, -1)} className="theme-text-muted disabled:opacity-30"><ChevronUp className="h-3.5 w-3.5" /></button><button type="button" aria-label={t('video.moveSourceDown')} title={t('video.moveSourceDown')} disabled={index === sources.length - 1} onClick={() => moveSource(source.id, 1)} className="theme-text-muted disabled:opacity-30"><ChevronDown className="h-3.5 w-3.5" /></button><button type="button" aria-label={`${t('video.removeSource')}: ${source.name}`} title={t('video.removeSource')} onClick={() => removeSource(source.id)} className="theme-text-muted hover:text-red-300"><X className="h-3.5 w-3.5" /></button></div>)}</div>}</div>}
        {!video ? <div onClick={chooseVideo} className="video-gif-empty mt-4 flex min-h-48 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed"><Play className="mb-2 h-8 w-8" /><span className="text-sm">{t('video.addVideosToStart')}</span><span className="mt-1 text-xs">{t('video.selectMultipleSources')}</span></div> : <>
          <div className="app-media-preview mt-5 rounded-2xl"><video ref={videoRef} src={convertFileSrc(video.path)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { const next = activeSourceId ? nextSourceId(sourceSegments, activeSourceId, 1) : null; if (next) { void selectSource(next).then(() => window.setTimeout(() => { void videoRef.current?.play(); }, 0)); } else setPlaying(false); }} onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)} className="block h-full w-full object-contain" /></div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-zinc-200"><button type="button" aria-label="Step one frame backward" title="Step one frame backward" onClick={() => seek(currentTime - frameStep(video.fps))} className="theme-surface-control rounded-lg border p-2"><SkipBack className="h-4 w-4" /></button><button type="button" aria-label={playing ? 'Pause video' : 'Play video'} title={playing ? 'Pause video' : 'Play video'} onClick={togglePlayback} className="rounded-full bg-blue-600 p-2.5"><PlaybackIcon className="h-4 w-4 fill-current" /></button><button type="button" aria-label="Step one frame forward" title="Step one frame forward" onClick={() => seek(currentTime + frameStep(video.fps))} className="theme-surface-control rounded-lg border p-2"><SkipForward className="h-4 w-4" /></button><span className="font-mono text-sm">{formatTime(currentTime, true)}</span><span className="text-zinc-500">/ {formatTime(video.duration, true)}</span><span className="ml-auto text-xs text-zinc-500">{video.frameRateMode === 'vfr' ? 'VFR timestamp mode' : 'Frame-aware seeking'}</span></div>
        </>}
      </section>

      {video && <>
        <section className="video-gif-panel rounded-2xl border p-3 md:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold text-zinc-100">{t('video.timelineHeading')}</h3><div className="flex items-center gap-1"><button type="button" aria-label={t('video.zoomOutTimeline')} title={t('video.zoomOutTimeline')} onClick={() => handleZoom(0.5)} className="theme-surface-control h-8 rounded-lg border px-2"><Minus className="h-3.5 w-3.5" /></button><span className="video-gif-info-card min-w-12 rounded-lg px-2 py-1.5 text-center text-sm font-semibold">{zoomLevel.toFixed(1)}×</span><button type="button" aria-label={t('video.zoomInTimeline')} title={t('video.zoomInTimeline')} onClick={() => handleZoom(2)} className="theme-surface-control h-8 rounded-lg border px-2"><Plus className="h-3.5 w-3.5" /></button><button type="button" aria-label={t('video.fitTimelineAction')} title={t('video.fitTimelineAction')} onClick={() => setVisibleRange(fitTimeline(timelineDuration || video.duration))} className="theme-surface-control flex h-8 items-center gap-1 rounded-lg border px-2 text-xs"><Maximize2 className="h-3.5 w-3.5" /> {t('video.fitTimelineAction')}</button></div></div>
          <div className="video-gif-timeline-shell mt-2 rounded-xl p-1"><TimelineTrack timelineDuration={timelineDuration || video.duration} visibleRange={visibleRange} currentGlobalTime={currentGlobalTime} selectionStartGlobal={selectionStartGlobal} selectionEndGlobal={selectionEndGlobal} hasSelectionStart={hasInMarker} hasSelectionEnd={hasOutMarker} segments={sourceSegments} activeSourceId={activeSourceId ?? ''} ticks={ticks} timelineRef={timelineRef} onPointerDown={handleTimelinePointerDown} onPointerMove={handleTimelinePointerMove} onPointerStop={handleTimelinePointerStop} onWheel={handleTimelineWheel} onMarkerPointerDown={handleMarkerPointerDown} onOverviewClick={handleOverviewClick} /></div>
          <div className="video-gif-summary-row mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg px-2 py-1.5 text-sm"><span><span className="text-blue-300">In</span> <span className="font-mono text-zinc-100">{hasInMarker ? formatTime(selectionStartGlobal, true) : '—'}</span></span><span><span className="text-emerald-300">Out</span> <span className="font-mono text-zinc-100">{hasOutMarker ? formatTime(selectionEndGlobal, true) : '—'}</span></span><span><span className="text-slate-400">Length</span> <span className="font-mono text-zinc-100">{hasInMarker && hasOutMarker && selectionEndGlobal > selectionStartGlobal ? formatTime(selectionEndGlobal - selectionStartGlobal, true) : '—'}</span></span><span className="theme-text-muted">{selectionSlices.length} source{selectionSlices.length === 1 ? '' : 's'} included</span></div>
          <div className="mt-2 flex flex-wrap items-end gap-2"><TimeField label="In" value={hasInMarker ? selectionStartGlobal : null} accent="text-blue-300" onChange={setInMarker} onCommit={commitTimeFields} /><TimeField label="Out" value={hasOutMarker ? selectionEndGlobal : null} accent="text-emerald-300" onChange={setOutMarker} onCommit={commitTimeFields} /><button type="button" onClick={setInAtPlayhead} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs">Set In</button><button type="button" onClick={setOutAtPlayhead} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs">Set Out</button></div>
          {video.frameRateMode === 'vfr' && <div className="mt-2 flex gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-1.5 text-[11px] text-amber-300"><AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {t('video.vfrWarning')}</div>}
        </section>

        <GifSettingsPanel canvasAspect={canvasAspect} customAspect={customAspect} canvasScaling={canvasScaling} width={width} fps={fps} quality={quality} effectivePaletteColors={effectivePaletteColors} paddingColor={paddingColor} selectionCanvas={selectionCanvas} outputDirectory={outputDirectory} selectedQueueId={selectedQueueId} busy={busy} validSelection={validSelection} onAspectChange={setCanvasAspect} onCustomAspectChange={setCustomAspect} onScalingChange={setCanvasScaling} onWidthChange={setWidth} onFpsChange={setFps} onQualityChange={setQuality} onPaddingChange={setPaddingColor} onChooseDirectory={() => void chooseOutputDirectory()} addClipShortcut={shortcutBinding('queue.addToQueue')} onAddClip={addToQueue} onUpdateClip={updateClip} />
      </>}

      <section className="video-gif-panel rounded-2xl border p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-lg font-semibold text-zinc-100">{t('video.renderQueue')}</h3><p className="mt-1 text-sm theme-text-muted">{statusCounts.completed} {t('common.completed').toLowerCase()} · {pendingItems} {t('video.pending')}{statusCounts.rendering ? ` · ${statusCounts.rendering} ${t('video.rendering')}` : ''}{statusCounts.failed ? ` · ${statusCounts.failed} ${t('video.failed')}` : ''}{statusCounts.cancelled ? ` · ${statusCounts.cancelled} ${t('video.cancelled')}` : ''}</p></div><div className="flex flex-wrap items-center gap-2">{statusCounts.failed > 0 && <button type="button" onClick={retryFailed} disabled={busy} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs disabled:opacity-40"><RefreshCw className="mr-1 inline h-3.5 w-3.5" /> {t('video.retryFailed')}</button>}<button type="button" onClick={clearCompleted} disabled={busy || renderingAll || statusCounts.rendering > 0 || statusCounts.completed === 0} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40">{t('video.clearCompleted')}</button><button type="button" onClick={requestClearQueue} disabled={busy || renderingAll || statusCounts.rendering > 0 || queue.length === 0} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"><Trash2 className="mr-1 inline h-3.5 w-3.5" /> {queueCopy.clearAll}</button>{queue.length === 0 ? <span className="text-sm theme-text-muted">{t('video.noClips')}</span> : renderableItems > 0 ? <button type="button" onClick={renderAll} disabled={busy} className="h-8 rounded-lg bg-blue-600 px-2.5 text-xs font-semibold disabled:opacity-40">{t('video.renderAll', { count: renderableItems })}</button> : <span className="text-sm theme-text-muted">{t('video.noRunnable')}</span>}{renderingAll && <button type="button" onClick={cancelRendering} className="h-8 rounded-lg border border-red-500/30 px-2.5 text-xs text-red-300"><Square className="mr-1 inline h-3.5 w-3.5 fill-current" /> {t('video.cancelRendering')}</button>}</div></div>
        {queue.length === 0 ? <div className="video-gif-empty mt-3 rounded-lg border border-dashed px-3 py-3 text-sm theme-text-muted"><span className="font-medium theme-text-primary">{t('video.emptyQueue')}</span> {t('video.emptyQueueHint')}</div> : <div className="mt-3 space-y-2">{queue.map(renderQueueItem)}</div>}
        {renderSession.currentId && currentRender && <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-xs"><Loader2 className="h-4 w-4 animate-spin text-blue-300" /><span className="text-blue-200">{t('video.renderingItem', { name: currentRender.name })}</span><span className="text-zinc-400">{t('video.processedElapsed', { completed: renderSession.completed, total: renderSession.total, elapsed: formatTime(renderElapsed / 1000, true) })}</span></div>}
        {renderSummary && <div className="mt-4 flex flex-wrap items-center gap-3 video-gif-queue-row rounded-xl border p-3 text-xs"><Check className="h-4 w-4 text-emerald-400" /><span>{[renderSummary.successful ? `${renderSummary.successful} ${t('common.completed').toLowerCase()}` : '', renderSummary.failed ? `${renderSummary.failed} ${t('common.failed').toLowerCase()}` : '', renderSummary.cancelled ? `${renderSummary.cancelled} ${t('common.cancelled').toLowerCase()}` : ''].filter(Boolean).join(' · ')}</span>{renderSummary.folders.length === 1 && <button type="button" onClick={() => void openSummaryFolder()} className="theme-surface-control rounded-lg border px-2 py-1.5 text-xs"><FolderOpen className="mr-1 inline h-3.5 w-3.5" /> {t('video.openOutputFolder')}</button>}{renderSummary.folders.length > 1 && <span className="text-zinc-500">{t('video.outputsMultiple')}</span>}</div>}
      </section>

      {visibleMessage && <div className={`flex items-start gap-2 px-1 text-xs ${error ? 'text-red-400' : 'text-emerald-400'}`}>{error ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5" /> : <Check className="mt-0.5 h-3.5 w-3.5" />}<span>{visibleMessage}</span></div>}
      <div className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs theme-text-muted"><span><kbd className="shortcut-keycap">{shortcutBinding('video.playPause')}</kbd> {t('video.shortcutPlayPause')}</span><span><kbd className="shortcut-keycap">{shortcutBinding('video.setIn')}</kbd> In</span><span><kbd className="shortcut-keycap">{shortcutBinding('video.setOut')}</kbd> Out</span><span><kbd className="shortcut-keycap">{shortcutBinding('video.zoomIn')}</kbd>/<kbd className="shortcut-keycap">{shortcutBinding('video.zoomOut')}</kbd> Zoom</span><span><kbd className="shortcut-keycap">{shortcutBinding('queue.addToQueue')}</kbd> {t('video.shortcutAddClip')}</span></div>
    </div>
    <ConfirmDialog open={clearQueueOpen} title={queueCopy.confirmTitle} message={queueCopy.confirmMessage(queue.length)} cancelLabel={queueCopy.cancel} confirmLabel={queueCopy.clearAll} onCancel={() => setClearQueueOpen(false)} onConfirm={confirmClearQueue} />
  </main>;
};
