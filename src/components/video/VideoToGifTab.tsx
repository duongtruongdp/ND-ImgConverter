import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import { openPath, revealItemInDir } from '@tauri-apps/plugin-opener';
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
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useVideoGifStore, type GifQueueItem, type GifQueueStatus } from '../../stores/videoGifStore';
import { buildSourceSegments, globalToLocalTime, localToGlobalTime, nextSourceId, totalSourceDuration, type VideoSource } from './multiSource';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { getRenderQueueCopy } from './renderQueueCopy';
import { getShortcutLabel } from '../../shortcuts/shortcutRegistry';
import { useShortcutHandlers } from '../../shortcuts/useShortcutHandlers';
import { getVideoDialogFilter, supportedVideoPath } from './videoPicker';
import {
  clampTime,
  fitTimeline,
  frameStep,
  isValidSelection,
  moveInMarker,
  moveOutMarker,
  panTimeline as panTimelineForRange,
  percentForTime,
  snapToFrame,
  timeFromPointer,
  zoomTimeline,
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
const statusLabel: Record<GifQueueStatus, string> = { queued: 'Ready', rendering: 'Rendering', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled' };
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

const tickStepFor = (range: TimelineRange, fps?: number) => {
  const span = Math.max(0.001, range.end - range.start);
  const frame = frameStep(fps);
  if (span <= 1.2 && frame > 0) return Math.max(frame, Math.ceil((span / frame) / 10) * frame);
  return [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((step) => span / step <= 10) || 900;
};
const buildTicks = (range: TimelineRange, fps?: number) => {
  const step = tickStepFor(range, fps);
  const first = Math.ceil(range.start / step) * step;
  const ticks: number[] = [];
  for (let value = first; value <= range.end + step / 2 && ticks.length < 32; value += step) ticks.push(Number(value.toFixed(6)));
  return ticks;
};

type TimelineTrackProps = {
  video: VideoInfo;
  timelineDuration: number;
  visibleRange: TimelineRange;
  currentGlobalTime: number;
  selectionStartGlobal: number;
  selectionEndGlobal: number;
  segments: { source: VideoSource; start: number; end: number }[];
  activeSourceId: string;
  ticks: number[];
  timelineRef: React.RefObject<HTMLDivElement | null>;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerStop: () => void;
  onWheel: (event: ReactWheelEvent<HTMLDivElement>) => void;
  onMarkerPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, handle: 'in' | 'out') => void;
  onOverviewClick: (clientX: number, element: HTMLDivElement) => void;
};

const TimelineTrack = memo(({ video, timelineDuration, visibleRange, currentGlobalTime, selectionStartGlobal, selectionEndGlobal, segments, activeSourceId, ticks, timelineRef, onPointerDown, onPointerMove, onPointerStop, onWheel, onMarkerPointerDown, onOverviewClick }: TimelineTrackProps) => (
  <>
    <div onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerStop} onPointerCancel={onPointerStop} onWheel={onWheel} className="relative h-[4.5rem] cursor-crosshair select-none touch-none overflow-visible rounded-lg" aria-label="Video timeline editor">
      <div className="absolute inset-x-0 top-0 h-5 border-b border-slate-500/20 text-[9px] font-mono text-slate-400" aria-label="Timeline ruler">{ticks.map((tick, index) => {
        const alignment = index === 0 ? '' : index === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2';
        return <span key={tick} className={`absolute top-0 flex h-5 flex-col gap-0.5 whitespace-nowrap ${alignment}`} style={{ left: `${percentForTime(tick, visibleRange)}%` }}><span className="h-1.5 w-px bg-slate-400/60" />{formatTime(tick, tickStepFor(visibleRange, video.fps) < 1)}</span>;
      })}</div>
      <div ref={timelineRef} data-timeline-surface className="video-gif-track absolute inset-x-0 top-5 h-10 rounded-md">{segments.map((segment) => <div key={segment.source.id} className={`absolute inset-y-0 border-r border-slate-400/20 ${segment.source.id === activeSourceId ? 'bg-slate-400/10' : 'bg-slate-500/5'}`} style={{ left: `${percentForTime(segment.start, visibleRange)}%`, width: `${Math.max(0, percentForTime(segment.end, visibleRange) - percentForTime(segment.start, visibleRange))}%` }} title={segment.source.name}><span className="absolute left-1 top-1 truncate text-[8px] text-slate-400/70">{segment.source.name}</span></div>)}<div className="absolute inset-y-0 rounded-none bg-blue-500/20" style={{ left: `${percentForTime(selectionStartGlobal, visibleRange)}%`, right: `${100 - percentForTime(selectionEndGlobal, visibleRange)}%` }} /><div className="video-gif-playhead absolute -top-2 bottom-0 z-10 w-px" style={{ left: `${percentForTime(currentGlobalTime, visibleRange)}%` }}><span className="absolute -top-1 left-1/2 h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[7px] border-x-transparent border-t-current" /></div><button type="button" data-timeline-handle aria-label="Set Mark In" title={`Mark In ${formatTime(selectionStartGlobal, true)}`} onPointerDown={(event) => onMarkerPointerDown(event, 'in')} className="absolute inset-y-0 z-20 w-4 -translate-x-1/2 cursor-ew-resize" style={{ left: `${percentForTime(selectionStartGlobal, visibleRange)}%` }}><span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-1.5 border-l-2 border-t-2 border-b-2 border-blue-400" /></button><button type="button" data-timeline-handle aria-label="Set Mark Out" title={`Mark Out ${formatTime(selectionEndGlobal, true)}`} onPointerDown={(event) => onMarkerPointerDown(event, 'out')} className="absolute inset-y-0 z-20 w-4 -translate-x-1/2 cursor-ew-resize" style={{ left: `${percentForTime(selectionEndGlobal, visibleRange)}%` }}><span aria-hidden="true" className="absolute inset-y-0 right-1/2 w-1.5 border-r-2 border-t-2 border-b-2 border-emerald-400" /></button></div>
    </div>
    <div className="relative mt-0.5 h-3 cursor-pointer" role="slider" aria-label="Timeline overview" aria-valuemin={0} aria-valuemax={timelineDuration} aria-valuenow={currentGlobalTime} onClick={(event) => onOverviewClick(event.clientX, event.currentTarget)}><div className="video-gif-overview-rail absolute inset-x-0 top-1 h-1 rounded-full"><div className="video-gif-overview-viewport h-full rounded-full" style={{ marginLeft: `${(visibleRange.start / timelineDuration) * 100}%`, width: `${((visibleRange.end - visibleRange.start) / timelineDuration) * 100}%` }} /></div></div>
  </>
));

const TimeField = ({ label, value, accent, onChange, onCommit }: { label: string; value: number; accent: string; onChange: (value: number) => void; onCommit: () => void }) => {
  const [draft, setDraft] = useState(formatTime(value, true));
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setDraft(formatTime(value, true)); }, [editing, value]);
  return <label className="min-w-0 flex-1">
    <span className={`block text-[9px] font-semibold uppercase tracking-[0.12em] ${accent}`}>{label}</span>
    <input
      aria-label={label}
      type="text"
      inputMode="decimal"
      value={editing ? draft : formatTime(value, true)}
      onFocus={() => { setEditing(true); setDraft(formatTime(value, true)); }}
      onChange={(event) => { const next = event.target.value; setDraft(next); const parsed = parseTimecode(next); if (Number.isFinite(parsed)) onChange(parsed); }}
      onBlur={() => { const parsed = parseTimecode(draft); if (Number.isFinite(parsed)) onChange(parsed); setEditing(false); onCommit(); }}
      className="theme-surface-control mt-1 h-8 w-full rounded-lg border px-2 font-mono text-xs outline-none focus:border-blue-500"
    />
  </label>;
};

export const VideoToGifTab = ({ active = true }: { active?: boolean }) => {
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
  const [inPoint, setInPoint] = useState(0);
  const [outPoint, setOutPoint] = useState(0);
  const [width, setWidth] = useState(640);
  const [fps, setFps] = useState(12);
  const [quality, setQuality] = useState(80);
  const [outputDirectory, setOutputDirectory] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [visibleRange, setVisibleRange] = useState<TimelineRange>({ start: 0, end: 0 });
  const [draggingHandle, setDraggingHandle] = useState<Handle | null>(null);
  const [selectedQueueId, setSelectedQueueId] = useState<string | null>(null);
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
  const pickerOpen = useRef(false);
  const activeSourceIdRef = useRef<string | null>(null);

  useEffect(() => { activeSourceIdRef.current = activeSourceId; }, [activeSourceId]);

  const sourceSegments = useMemo(() => buildSourceSegments(sources.filter((source) => source.status === 'ready')), [sources]);
  const timelineDuration = totalSourceDuration(sources.filter((source) => source.status === 'ready'));
  const activeSegment = sourceSegments.find((segment) => segment.source.id === activeSourceId) ?? null;
  const currentGlobalTime = activeSegment ? (localToGlobalTime(sourceSegments, activeSourceId ?? '', currentTime) ?? currentTime) : currentTime;
  const selectionStartGlobal = activeSegment ? (localToGlobalTime(sourceSegments, activeSourceId ?? '', inPoint) ?? inPoint) : inPoint;
  const selectionEndGlobal = activeSegment ? (localToGlobalTime(sourceSegments, activeSourceId ?? '', outPoint) ?? outPoint) : outPoint;

  const updateSource = useCallback((id: string, patch: Partial<VideoSource>) => {
    setSources((current) => current.map((source) => source.id === id ? { ...source, ...patch } : source));
  }, []);

  const persistSelection = useCallback((nextIn: number, nextOut: number) => {
    setInPoint(nextIn); setOutPoint(nextOut);
    if (activeSourceIdRef.current) updateSource(activeSourceIdRef.current, { inPoint: nextIn, outPoint: nextOut });
  }, [updateSource]);

  const seek = useCallback((value: number) => {
    if (!video) return;
    const next = clampTime(value, video.duration);
    setCurrentTime(next);
    if (videoRef.current) videoRef.current.currentTime = next;
  }, [video]);

  const loadVideo = useCallback(async (path: string, selection?: Pick<GifQueueItem, 'inPoint' | 'outPoint' | 'width' | 'fps' | 'quality' | 'outputDirectory'>, infoOverride?: VideoInfo, sourceId?: string) => {
    setError(null); setMessage(''); setRenderSummary(null);
    try {
      const info = infoOverride ?? await invoke<VideoInfo>('probe_video', { path });
      const resolvedSourceId = sourceId ?? sources.find((source) => source.path === path)?.id ?? `source-${crypto.randomUUID()}`;
      const nextIn = selection ? clampTime(selection.inPoint, info.duration) : 0;
      const nextOut = selection ? clampTime(selection.outPoint, info.duration) : info.duration;
      const source = sources.find((candidate) => candidate.id === resolvedSourceId);
      const restoredIn = selection ? nextIn : clampTime(source?.inPoint ?? 0, info.duration);
      const restoredOut = selection ? Math.max(nextIn, nextOut) : Math.max(restoredIn, clampTime(source?.outPoint ?? info.duration, info.duration));
      setVideo(info); setActiveSourceId(resolvedSourceId); activeSourceIdRef.current = resolvedSourceId;
      setInPoint(restoredIn); setOutPoint(restoredOut); setCurrentTime(restoredIn);
      setVisibleRange(selection ? selectionViewport(selection, info.duration) : fitTimeline(timelineDuration || info.duration));
      setWidth(selection?.width ?? Math.min(1280, info.width)); setFps(selection?.fps ?? 12); setQuality(selection?.quality ?? 80); setOutputDirectory(selection?.outputDirectory ?? '');
      setSources((current) => current.some((candidate) => candidate.id === resolvedSourceId)
        ? current.map((candidate) => candidate.id === resolvedSourceId ? { ...candidate, ...info, id: resolvedSourceId, name: fileName(path), status: 'ready', error: undefined, inPoint: restoredIn, outPoint: restoredOut } : candidate)
        : [...current, { ...info, id: resolvedSourceId, name: fileName(path), status: 'ready', inPoint: restoredIn, outPoint: restoredOut }]);
      window.setTimeout(() => { if (videoRef.current) videoRef.current.currentTime = nextIn; }, 0);
    } catch (loadError) { setVideo(null); setError(String(loadError)); }
  }, [sources, timelineDuration]);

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
    if (pickerOpen.current) return;
    pickerOpen.current = true;
    try {
      const selected = await open({ multiple: true, filters: [getVideoDialogFilter()] });
      const paths = Array.isArray(selected) ? selected : typeof selected === 'string' ? [selected] : [];
      if (paths.length) { setSelectedQueueId(null); await importVideoPaths(paths); }
    } finally {
      pickerOpen.current = false;
    }
  };
  const chooseOutputDirectory = async () => { if (pickerOpen.current) return; pickerOpen.current = true; try { const selected = await open({ directory: true, multiple: false }); if (typeof selected === 'string') setOutputDirectory(selected); } finally { pickerOpen.current = false; } };

  const selectSource = useCallback(async (sourceId: string, localTime = 0) => {
    const source = sources.find((candidate) => candidate.id === sourceId);
    if (!source || source.status !== 'ready') return;
    await loadVideo(source.path, { inPoint: source.inPoint, outPoint: source.outPoint, width, fps, quality, outputDirectory }, { ...source }, source.id);
    if (localTime > 0) window.setTimeout(() => seek(localTime), 0);
  }, [fps, loadVideo, outputDirectory, quality, seek, sources, width]);

  const moveSource = (sourceId: string, direction: -1 | 1) => {
    setSources((current) => {
      const index = current.findIndex((source) => source.id === sourceId);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
      return reordered;
    });
  };

  const removeSource = (sourceId: string) => {
    if (queue.some((item) => item.sourceId === sourceId && item.status !== 'completed')) {
      setError('This source has queued work. Finish or remove those jobs before removing it.');
      return;
    }
    const remaining = sources.filter((source) => source.id !== sourceId);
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
    if (item.sourceId) { const source = sources.find((candidate) => candidate.id === item.sourceId); if (source) { await loadVideo(source.path, item, { ...source }, source.id); return; } }
    else if (!video || video.path !== item.sourcePath) { await loadVideo(item.sourcePath, item); return; }
    else { setInPoint(clampTime(item.inPoint, video.duration)); setOutPoint(clampTime(item.outPoint, video.duration)); setWidth(item.width); setFps(item.fps); setQuality(item.quality); setOutputDirectory(item.outputDirectory); setVisibleRange(selectionViewport(item, video.duration)); seek(item.inPoint); }
  };

  const updateFromPointer = useCallback((clientX: number, handle: Handle) => {
    if (!video || !timelineRef.current || !activeSegment) return;
    const globalValue = timeFromPointer(clientX, timelineRef.current.getBoundingClientRect(), visibleRange, timelineDuration);
    if (handle === 'playhead') { seekGlobal(globalValue); return; }
    const localValue = clampTime(globalValue - activeSegment.start, video.duration);
    const next = snapToFrame(localValue, video.frameRateMode === 'vfr' ? undefined : video.fps, video.duration);
    if (handle === 'in') { const moved = moveInMarker(next, outPoint, video.duration); persistSelection(moved.inPoint, moved.outPoint); }
    else if (handle === 'out') { const moved = moveOutMarker(inPoint, next, video.duration); persistSelection(moved.inPoint, moved.outPoint); }
  }, [activeSegment, inPoint, outPoint, persistSelection, seekGlobal, timelineDuration, video, visibleRange]);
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
  const setInAtPlayhead = useCallback(() => { if (!video) return; const next = snapToFrame(currentTime, video.frameRateMode === 'vfr' ? undefined : video.fps, video.duration); const moved = moveInMarker(next, outPoint, video.duration); persistSelection(moved.inPoint, moved.outPoint); if (videoRef.current?.paused && next !== currentTime) seek(next); }, [currentTime, outPoint, persistSelection, seek, video]);
  const setOutAtPlayhead = useCallback(() => { if (!video) return; const next = snapToFrame(currentTime, video.frameRateMode === 'vfr' ? undefined : video.fps, video.duration); const moved = moveOutMarker(inPoint, next, video.duration); persistSelection(moved.inPoint, moved.outPoint); if (videoRef.current?.paused && next !== currentTime) seek(next); }, [currentTime, inPoint, persistSelection, seek, video]);
  const commitTimeFields = useCallback(() => { if (!video) return; persistSelection(snapToFrame(clampTime(inPoint, video.duration), video.frameRateMode === 'vfr' ? undefined : video.fps, video.duration), snapToFrame(clampTime(outPoint, video.duration), video.frameRateMode === 'vfr' ? undefined : video.fps, video.duration)); }, [inPoint, outPoint, persistSelection, video]);

  useEffect(() => {
    if (!draggingHandle) return;
    const move = (event: PointerEvent) => updateFromPointer(event.clientX, draggingHandle); const stop = () => setDraggingHandle(null);
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); };
  }, [draggingHandle, visibleRange, video, inPoint, outPoint, currentTime, seek]);

  const validSelection = Boolean(video && isValidSelection(inPoint, outPoint, video.duration));
  const nextName = () => { const stem = sourceStem(video?.path ?? 'video'); let index = 1; while (queue.some((item) => item.name === `${stem}_${String(index).padStart(3, '0')}.gif`)) index += 1; return `${stem}_${String(index).padStart(3, '0')}.gif`; };
  const snapshot = (name: string): GifQueueItem | null => !video || !validSelection ? null : ({ id: crypto.randomUUID(), sourceId: activeSourceId ?? undefined, sourcePath: video.path, sourceName: fileName(video.path), name, inPoint, outPoint, width, fps, quality, outputDirectory, status: 'queued' });
  const addToQueue = () => {
    if (!video) return;
    if (!validSelection) { setError('Choose an In/Out range with a duration greater than zero.'); return; }
    const item = snapshot(nextName()); if (!item) return; addQueueItem(item); setSelectedQueueId(null); setError(null); setMessage(`Added ${item.name} to the render queue.`);
  };
  const updateClip = () => {
    if (!selectedQueueId || !video) return;
    if (!validSelection) { setError('Choose an In/Out range with a duration greater than zero.'); return; }
    updateQueueItem(selectedQueueId, { sourceId: activeSourceId ?? undefined, sourcePath: video.path, sourceName: fileName(video.path), inPoint, outPoint, width, fps, quality, outputDirectory, status: 'queued', error: undefined, outputPath: undefined }); setMessage('Clip updated. Its saved settings are now refreshed.'); setError(null);
  };
  const renderOne = async (item: GifQueueItem) => {
    updateQueueItem(item.id, { status: 'rendering', progress: 0, error: undefined });
    setRenderProgress(0);
    setRenderSession((session) => ({ ...session, currentId: item.id, startedAt: Date.now() }));
    try {
      const output = await invoke<string>('export_video_to_gif', { options: { inputPath: item.sourcePath, inPoint: item.inPoint, outPoint: item.outPoint, width: item.width, fps: item.fps, quality: item.quality, outputDirectory: item.outputDirectory || null, outputFilename: item.name } });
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
    'video.fitTimeline': () => { if (video) setVisibleRange(fitTimeline(video.duration)); },
    'video.homeSelection': () => seek(inPoint),
    'video.endSelection': () => seek(outPoint),
    'video.goToIn': () => seek(inPoint),
    'video.goToOut': () => seek(outPoint),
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
  const openOutput = async (item: GifQueueItem) => { if (!item.outputPath) { setError('This GIF has no completed output yet.'); return; } try { await openPath(item.outputPath); setError(null); } catch (openError) { setError(`Could not open ${item.name}: ${String(openError)}`); } };
  const revealOutput = async (item: GifQueueItem) => { if (!item.outputPath) { setError('This GIF has no completed output yet.'); return; } try { await revealItemInDir(item.outputPath); setError(null); } catch (revealError) { setError(`Could not reveal ${item.name}: ${String(revealError)}`); } };
  const openSummaryFolder = async () => {
    if (!renderSummary?.folders.length) return;
    if (renderSummary.folders.length > 1) { setMessage('Outputs span multiple folders; use Show in Finder/Explorer on each completed row.'); return; }
    try { await openPath(renderSummary.folders[0]); } catch (openError) { setError(`Could not open output folder: ${String(openError)}`); }
  };

  const statusCounts = useMemo(() => ({ pending: queue.filter((item) => item.status === 'queued' || item.status === 'cancelled').length, rendering: queue.filter((item) => item.status === 'rendering').length, completed: queue.filter((item) => item.status === 'completed').length, failed: queue.filter((item) => item.status === 'failed').length }), [queue]);
  const pendingItems = statusCounts.pending;
  const renderableItems = pendingItems + statusCounts.failed;
  const ticks = useMemo(() => video ? buildTicks(visibleRange, video.fps) : [], [video, visibleRange]);
  const zoomLevel = timelineDuration > 0 && visibleRange.end > visibleRange.start ? Math.max(1, timelineDuration / (visibleRange.end - visibleRange.start)) : 1;
  const renderElapsed = renderSession.startedAt ? Math.max(0, renderTick - renderSession.startedAt) : 0;
  const currentRender = renderSession.currentId ? queue.find((item) => item.id === renderSession.currentId) : null;
  const PlaybackIcon = playing ? Pause : Play;
  const queueCopy = getRenderQueueCopy();
  useEffect(() => {
    if (timelineDuration > 0 && visibleRange.end > 0 && timelineDuration > visibleRange.end + 0.001) setVisibleRange(fitTimeline(timelineDuration));
  }, [timelineDuration, visibleRange.end]);

  return <main className="video-gif-workspace flex-1 overflow-y-auto p-4 md:p-6">
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <section className="video-gif-panel rounded-3xl border p-4 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0"><div className="flex items-center gap-2"><Film className="h-4 w-4 text-blue-400" /><h2 className="text-base font-semibold text-zinc-100">Video to GIF</h2></div><p className="mt-1 truncate text-xs text-zinc-400">{video ? fileName(video.path) : 'Make GIF clips from one or more videos.'}</p>{video && <p className="mt-1 text-xs text-slate-400">{video.width} × {video.height} · {video.fps ? `${video.fps.toFixed(2)} FPS` : 'FPS unavailable'} · {formatTime(video.duration)}</p>}</div>
          <button type="button" onClick={chooseVideo} className="theme-surface-control flex h-10 items-center gap-2 rounded-xl border px-3 text-sm font-medium"><FolderOpen className="h-4 w-4" /> Add videos <span className="text-xs text-zinc-500">{getShortcutLabel('video.addVideos')}</span></button>
        </div>
        {sources.length > 0 && <div className="mt-4 rounded-xl border p-2 theme-surface-elevated"><button type="button" onClick={() => setSourceListOpen((openState) => !openState)} className="flex w-full items-center justify-between px-2 py-1 text-left text-xs font-semibold theme-text-primary"><span>Sources <span className="theme-text-muted">{sources.filter((source) => source.status === 'ready').length}/{sources.length} ready</span></span>{sourceListOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}</button>{sourceListOpen && <div className="mt-1 space-y-1">{sources.map((source, index) => <div key={source.id} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${source.id === activeSourceId ? 'border-blue-500/50 bg-blue-500/5' : ''}`}><button type="button" disabled={source.status !== 'ready'} onClick={() => void selectSource(source.id)} className="min-w-0 flex-1 truncate text-left theme-text-primary disabled:opacity-50"><span>{source.name}</span><span className="ml-2 theme-text-muted">{source.status === 'loading' ? 'Loading…' : source.status === 'error' ? 'Unavailable' : formatTime(source.duration)}</span></button><button type="button" aria-label="Move source up" title="Move source up" disabled={index === 0} onClick={() => moveSource(source.id, -1)} className="theme-text-muted disabled:opacity-30"><ChevronUp className="h-3.5 w-3.5" /></button><button type="button" aria-label="Move source down" title="Move source down" disabled={index === sources.length - 1} onClick={() => moveSource(source.id, 1)} className="theme-text-muted disabled:opacity-30"><ChevronDown className="h-3.5 w-3.5" /></button><button type="button" aria-label={`Remove ${source.name}`} title="Remove source" onClick={() => removeSource(source.id)} className="theme-text-muted hover:text-red-300"><X className="h-3.5 w-3.5" /></button></div>)}</div>}</div>}
        {!video ? <div onClick={chooseVideo} className="video-gif-empty mt-4 flex min-h-48 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed"><Play className="mb-2 h-8 w-8" /><span className="text-sm">Add videos to get started</span><span className="mt-1 text-xs">You can select more than one source.</span></div> : <>
          <div className="app-media-preview mt-5 rounded-2xl"><video ref={videoRef} src={convertFileSrc(video.path)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { const next = activeSourceId ? nextSourceId(sourceSegments, activeSourceId, 1) : null; if (next) { void selectSource(next).then(() => window.setTimeout(() => { void videoRef.current?.play(); }, 0)); } else setPlaying(false); }} onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)} className="block h-full w-full object-contain" /></div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-zinc-200"><button type="button" aria-label="Step one frame backward" title="Step one frame backward" onClick={() => seek(currentTime - frameStep(video.fps))} className="theme-surface-control rounded-lg border p-2"><SkipBack className="h-4 w-4" /></button><button type="button" aria-label={playing ? 'Pause video' : 'Play video'} title={playing ? 'Pause video' : 'Play video'} onClick={togglePlayback} className="rounded-full bg-blue-600 p-2.5"><PlaybackIcon className="h-4 w-4 fill-current" /></button><button type="button" aria-label="Step one frame forward" title="Step one frame forward" onClick={() => seek(currentTime + frameStep(video.fps))} className="theme-surface-control rounded-lg border p-2"><SkipForward className="h-4 w-4" /></button><span className="font-mono text-sm">{formatTime(currentTime, true)}</span><span className="text-zinc-500">/ {formatTime(video.duration, true)}</span><span className="ml-auto text-xs text-zinc-500">{video.frameRateMode === 'vfr' ? 'VFR timestamp mode' : 'Frame-aware seeking'}</span></div>
        </>}
      </section>

      {video && <>
        <section className="video-gif-panel rounded-2xl border p-3 md:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold text-zinc-100">Timeline</h3><p className="mt-0.5 text-[11px] text-zinc-500">{sources.length > 1 ? 'Global timeline · In/Out stay on the selected source.' : 'Drag to pick a range. Use 1 / 2 to zoom.'}</p></div><div className="flex items-center gap-1"><button type="button" aria-label="Zoom out timeline" title="Zoom out" onClick={() => handleZoom(0.5)} className="theme-surface-control h-8 rounded-lg border px-2"><Minus className="h-3.5 w-3.5" /></button><span className="video-gif-info-card min-w-12 rounded-lg px-2 py-1.5 text-center text-xs font-semibold">{zoomLevel.toFixed(1)}×</span><button type="button" aria-label="Zoom in timeline" title="Zoom in" onClick={() => handleZoom(2)} className="theme-surface-control h-8 rounded-lg border px-2"><Plus className="h-3.5 w-3.5" /></button><button type="button" aria-label="Fit timeline" title="Fit" onClick={() => setVisibleRange(fitTimeline(timelineDuration || video.duration))} className="theme-surface-control flex h-8 items-center gap-1 rounded-lg border px-2 text-xs"><Maximize2 className="h-3.5 w-3.5" /> Fit</button></div></div>
          <div className="video-gif-timeline-shell mt-2 rounded-xl p-1"><TimelineTrack video={video} timelineDuration={timelineDuration || video.duration} visibleRange={visibleRange} currentGlobalTime={currentGlobalTime} selectionStartGlobal={selectionStartGlobal} selectionEndGlobal={selectionEndGlobal} segments={sourceSegments} activeSourceId={activeSourceId ?? ''} ticks={ticks} timelineRef={timelineRef} onPointerDown={handleTimelinePointerDown} onPointerMove={handleTimelinePointerMove} onPointerStop={handleTimelinePointerStop} onWheel={handleTimelineWheel} onMarkerPointerDown={handleMarkerPointerDown} onOverviewClick={handleOverviewClick} /></div>
          <div className="video-gif-summary-row mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg px-2 py-1.5 text-xs"><div><span className="text-blue-300">In</span> <span className="font-mono text-zinc-100">{formatTime(inPoint, true)}</span></div><div><span className="text-emerald-300">Out</span> <span className="font-mono text-zinc-100">{formatTime(outPoint, true)}</span></div><div><span className="text-slate-400">Length</span> <span className="font-mono text-zinc-100">{formatTime(Math.max(0, outPoint - inPoint), true)}</span></div>{sources.length > 1 && <div className="theme-text-muted">Global {formatTime(currentGlobalTime, true)} / {formatTime(timelineDuration, true)}</div>}</div>
          <div className="mt-2 flex flex-wrap items-end gap-2"><TimeField label="In" value={inPoint} accent="text-blue-300" onChange={(value) => { const moved = moveInMarker(value, outPoint, video.duration); persistSelection(moved.inPoint, moved.outPoint); }} onCommit={commitTimeFields} /><TimeField label="Out" value={outPoint} accent="text-emerald-300" onChange={(value) => { const moved = moveOutMarker(inPoint, value, video.duration); persistSelection(moved.inPoint, moved.outPoint); }} onCommit={commitTimeFields} /><button type="button" onClick={setInAtPlayhead} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs">Set In</button><button type="button" onClick={setOutAtPlayhead} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs">Set Out</button><button type="button" onClick={() => setVisibleRange(fitTimeline(timelineDuration || video.duration))} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs">Fit</button></div>
          {video.frameRateMode === 'vfr' && <div className="mt-2 flex gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-1.5 text-[11px] text-amber-300"><AlertTriangle className="h-3.5 w-3.5 shrink-0" /> VFR video: markers use timestamps.</div>}
        </section>

        <section className="video-gif-panel rounded-2xl border p-4 md:p-5">
          <div className="flex flex-wrap items-end gap-3"><div className="flex-1"><div className="mb-2 flex items-center gap-2 text-xs font-semibold text-zinc-300"><SlidersHorizontal className="h-3.5 w-3.5 text-blue-400" /> GIF settings</div><div className="grid grid-cols-2 gap-3 md:grid-cols-4"><label className="text-[11px] text-zinc-400">Width<input aria-label="GIF width" type="number" min="16" max="4096" value={width} onChange={(event) => setWidth(Number(event.target.value))} className="theme-surface-control mt-1 h-10 w-full rounded-xl border px-3 text-sm" /></label><label className="text-[11px] text-zinc-400">FPS<input aria-label="GIF FPS" type="number" min="1" max="60" value={fps} onChange={(event) => setFps(Number(event.target.value))} className="theme-surface-control mt-1 h-10 w-full rounded-xl border px-3 text-sm" /></label><label className="text-[11px] text-zinc-400">Quality <span className="text-zinc-200">{quality}</span><input aria-label="GIF quality" type="range" min="1" max="100" value={quality} onChange={(event) => setQuality(Number(event.target.value))} className="mt-3 w-full accent-blue-500" /></label><div className="text-[11px] text-zinc-400">Output folder<button type="button" onClick={chooseOutputDirectory} title="Choose output folder" className="theme-surface-control mt-1 flex h-10 w-full items-center gap-2 rounded-xl border px-3 text-left text-xs"><FolderOpen className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{outputDirectory || 'Same as input'}</span></button></div></div></div>{selectedQueueId ? <button type="button" onClick={updateClip} disabled={!validSelection || busy} className="h-10 rounded-xl bg-blue-600 px-4 text-xs font-semibold disabled:opacity-40"><Save className="mr-1 inline h-3.5 w-3.5" /> Update clip</button> : <button type="button" onClick={addToQueue} disabled={!validSelection || busy} className="h-10 rounded-xl bg-blue-600 px-4 text-sm font-semibold disabled:opacity-40"><Plus className="mr-1 inline h-4 w-4" /> Add clip <span className="text-blue-200">· Enter</span></button>}</div>{selectedQueueId && <p className="mt-2 text-[11px] text-amber-300">Editing a saved clip; changes apply only after Update.</p>}
        </section>
      </>}

      <section className="video-gif-panel rounded-2xl border p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-sm font-semibold text-zinc-100">Render Queue</h3><p className="mt-0.5 text-xs text-zinc-400">{statusCounts.completed} done · {pendingItems} pending{statusCounts.failed ? ` · ${statusCounts.failed} failed` : ''}{statusCounts.rendering ? ` · ${statusCounts.rendering} rendering` : ''}</p></div><div className="flex flex-wrap items-center gap-2">{statusCounts.failed > 0 && <button type="button" onClick={retryFailed} disabled={busy} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs disabled:opacity-40"><RefreshCw className="mr-1 inline h-3.5 w-3.5" /> Retry failed</button>}<button type="button" onClick={clearCompleted} disabled={busy || renderingAll || statusCounts.rendering > 0 || statusCounts.completed === 0} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40">Clear completed</button><button type="button" onClick={requestClearQueue} disabled={busy || renderingAll || statusCounts.rendering > 0 || queue.length === 0} className="theme-surface-control h-8 rounded-lg border px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"><Trash2 className="mr-1 inline h-3.5 w-3.5" /> {queueCopy.clearAll}</button>{queue.length === 0 ? <span className="text-xs theme-text-muted">No clips yet</span> : renderableItems > 0 ? <button type="button" onClick={renderAll} disabled={busy} className="h-8 rounded-lg bg-blue-600 px-2.5 text-xs font-semibold disabled:opacity-40">Render {renderableItems}</button> : <span className="flex items-center gap-1 text-xs text-emerald-400"><CheckCircle2 className="h-4 w-4" /> All done</span>}{renderingAll && <button type="button" onClick={cancelRendering} className="h-8 rounded-lg border border-red-500/30 px-2.5 text-xs text-red-300"><Square className="mr-1 inline h-3.5 w-3.5 fill-current" /> Cancel</button>}</div></div>
        {queue.length === 0 ? <div className="video-gif-empty mt-3 rounded-lg border border-dashed px-3 py-2.5 text-xs theme-text-muted"><span className="font-medium theme-text-primary">No clips yet.</span> Pick a range, then add your first GIF.</div> : <div className="mt-3 space-y-2">{queue.map((item) => <div key={item.id} className={`video-gif-queue-row rounded-xl border p-3 transition ${selectedQueueId === item.id ? 'border-blue-500/50 bg-blue-500/5' : ''}`}><div className="flex flex-wrap items-center gap-3"><div className="video-gif-queue-thumb flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg"><Film className="h-5 w-5" /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="truncate text-sm font-medium text-zinc-100">{renameId === item.id ? <input autoFocus value={renameValue} onChange={(event) => setRenameValue(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') commitRename(); if (event.key === 'Escape') setRenameId(null); }} onBlur={commitRename} className="theme-surface-control rounded-lg border px-2 py-1 text-sm" /> : item.name}</span><span className={`flex items-center gap-1 text-xs ${statusClass[item.status]}`}>{item.status === 'rendering' && <Loader2 className="h-3 w-3 animate-spin" />}{item.status === 'completed' && <CheckCircle2 className="h-3 w-3" />}{statusLabel[item.status]}</span></div><div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-zinc-500"><span>{formatTime(item.inPoint, true)} → {formatTime(item.outPoint, true)}</span><span>{formatTime(item.outPoint - item.inPoint, true)}</span><span>{item.width}px</span><span>{item.fps} FPS</span><span>Q{item.quality}</span></div>{item.status === 'rendering' && <div className="mt-2 flex items-center gap-2"><div className="video-gif-progress-track h-1.5 flex-1 overflow-hidden rounded-full"><div className="h-full rounded-full bg-blue-400 transition-all" style={{ width: `${Math.max(3, Math.round((item.progress ?? renderProgress) * 100))}%` }} /></div><span className="text-[10px] text-blue-300">{Math.round((item.progress ?? renderProgress) * 100)}% · {formatTime(renderElapsed / 1000, true)}</span></div>}{item.error && <div className="mt-1 break-words text-[10px] text-red-400">{item.error}</div>}{item.outputPath && item.status === 'completed' && <div className="mt-1 truncate text-[10px] text-emerald-400">Saved: {item.outputPath}</div>}</div><div className="flex shrink-0 items-center gap-1"><button type="button" aria-label="Select and edit clip" title="Edit clip" onClick={() => void applyQueueItem(item)} className="theme-surface-control rounded-lg border p-2"><Eye className="h-3.5 w-3.5" /></button>{item.status === 'completed' && <><button type="button" aria-label="Open GIF" title="Open GIF" onClick={() => void openOutput(item)} className="theme-surface-control flex items-center gap-1 rounded-lg border px-2 py-2 text-xs"><Play className="h-3.5 w-3.5" /> Open GIF</button><button type="button" aria-label="Show GIF in Finder or Explorer" title="Show in Finder / Explorer" onClick={() => void revealOutput(item)} className="theme-surface-control rounded-lg border p-2"><Search className="h-3.5 w-3.5" /></button></>}<details className="relative"><summary aria-label="More actions" title="More actions" className="theme-surface-control flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-lg border"><MoreHorizontal className="h-4 w-4" /></summary><div className="theme-surface-elevated absolute right-0 top-10 z-30 min-w-36 rounded-xl border p-1 shadow-xl"><button type="button" onClick={() => startRename(item)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs video-gif-menu-item"><Save className="h-3.5 w-3.5" /> Rename</button><button type="button" onClick={() => duplicateQueueItem(item.id, `${item.name.replace(/\.gif$/i, '')}-copy.gif`)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs video-gif-menu-item"><Copy className="h-3.5 w-3.5" /> Duplicate</button><button type="button" disabled={busy} onClick={() => void renderItems([item])} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs video-gif-menu-item disabled:opacity-40"><Download className="h-3.5 w-3.5" /> Render this clip</button><button type="button" disabled={busy} onClick={() => { removeQueueItem(item.id); if (selectedQueueId === item.id) setSelectedQueueId(null); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs video-gif-menu-item video-gif-menu-danger disabled:opacity-40"><X className="h-3.5 w-3.5" /> Remove</button></div></details></div></div></div>)}</div>}
        {renderSession.currentId && currentRender && <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-xs"><Loader2 className="h-4 w-4 animate-spin text-blue-300" /><span className="text-blue-200">Rendering {currentRender.name}</span><span className="text-zinc-400">{renderSession.completed}/{renderSession.total} processed · {formatTime(renderElapsed / 1000, true)} elapsed</span></div>}
        {renderSummary && <div className="mt-4 flex flex-wrap items-center gap-3 video-gif-queue-row rounded-xl border p-3 text-xs"><Check className="h-4 w-4 text-emerald-400" /><span>{renderSummary.successful} successful · {renderSummary.failed} failed · {renderSummary.cancelled} cancelled</span>{renderSummary.folders.length === 1 && <button type="button" onClick={() => void openSummaryFolder()} className="theme-surface-control rounded-lg border px-2 py-1.5 text-xs"><FolderOpen className="mr-1 inline h-3.5 w-3.5" /> Open Output Folder</button>}{renderSummary.folders.length > 1 && <span className="text-zinc-500">Outputs span multiple folders.</span>}</div>}
      </section>

      {(message || error) && <div className={`flex items-start gap-2 px-1 text-xs ${error ? 'text-red-400' : 'text-emerald-400'}`}>{error ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5" /> : <Check className="mt-0.5 h-3.5 w-3.5" />}<span>{error || message}</span></div>}
      <p className="px-1 text-[10px] text-zinc-600">{getShortcutLabel('video.zoomIn')} / {getShortcutLabel('video.zoomOut')} zoom · {getShortcutLabel('video.fitTimeline')} fit · {getShortcutLabel('video.setIn')}/{getShortcutLabel('video.setOut')} set In/Out · {getShortcutLabel('video.playPause')} play · {getShortcutLabel('video.addGifClip')} add</p>
    </div>
    <ConfirmDialog open={clearQueueOpen} title={queueCopy.confirmTitle} message={queueCopy.confirmMessage(queue.length)} cancelLabel={queueCopy.cancel} confirmLabel={queueCopy.clearAll} onCancel={() => setClearQueueOpen(false)} onConfirm={confirmClearQueue} />
  </main>;
};
