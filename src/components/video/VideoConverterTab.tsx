import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { listen } from '@tauri-apps/api/event';
import { ArrowRightLeft, FolderOpen, Loader2, Trash2, X } from 'lucide-react';
import { useSettingsStore } from '../../stores/settingsStore';
import { VIDEO_CODECS, VIDEO_FPS_OPTIONS, VIDEO_OUTPUT_FORMATS } from '../../types/video';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Dropdown } from '../ui/Dropdown';
import { getRenderQueueCopy } from './renderQueueCopy';
import { useShortcutHandlers } from '../../shortcuts/useShortcutHandlers';
import { getVideoDialogFilter, supportedVideoPath } from './videoPicker';
import { openNativeDialog } from '../ui/nativeDialog';
import { useTranslation } from '../../i18n';

type VideoInfo = { path: string; duration: number; width: number; height: number; codec: string };
type VideoItem = VideoInfo & { status: 'ready' | 'converting' | 'completed' | 'failed'; error?: string };
const duration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const videoStatusClass = (status: VideoItem['status']) => status === 'ready' ? 'app-status-ready' : status === 'converting' ? 'border-blue-500/30 bg-blue-500/10 text-blue-300' : status === 'completed' ? 'app-status-done' : 'border-red-500/30 bg-red-500/10 text-red-300';

export const VideoConverterTab = ({ active = true }: { active?: boolean }) => {
  const settings = useSettingsStore();
  const { t } = useTranslation();
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [outputDirectory, setOutputDirectory] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [message, setMessage] = useState('');
  const [clearQueueOpen, setClearQueueOpen] = useState(false);
  const pickerOpen = useRef(false);

  const addVideos = async (paths: string[]) => {
    const valid = paths.filter(supportedVideoPath);
    const existing = new Set(videos.map((video) => video.path));
    const candidates = valid.filter((path) => !existing.has(path));
    const probed = await Promise.allSettled(candidates.map((path) => invoke<VideoInfo>('probe_video', { path })));
    const loaded = probed.flatMap((result) => result.status === 'fulfilled' ? [{ ...result.value, status: 'ready' as const }] : []);
    setVideos((current) => [...current, ...loaded]);
    const rejected = paths.length - valid.length + probed.filter((result) => result.status === 'rejected').length;
    setMessage(rejected ? `${loaded.length} ${t('workspace.queuedVideos')}; ${rejected} ${t('common.failed').toLowerCase()}.` : '');
  };

  useEffect(() => {
    if (!active) return;
    const drop = getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === 'drop') void addVideos(event.payload.paths);
    });
    return () => { drop.then((unlisten) => unlisten()); };
  }, [active, videos]);

  useEffect(() => {
    const progressListener = listen<{ filePath: string; status: string; error?: string; completed: number; total: number }>('video-batch-progress', (event) => {
      const update = event.payload;
      setVideos((current) => current.map((video) => video.path === update.filePath ? { ...video, status: update.status as VideoItem['status'], error: update.error } : video));
      if (update.status === 'completed' || update.status === 'failed') {
        setProgress('');
      } else {
        setProgress(`Converting ${Math.min(update.completed + (update.status === 'converting' ? 1 : 0), update.total)} of ${update.total}`);
      }
    });
    return () => { progressListener.then((unlisten) => unlisten()); };
  }, []);

  const choose = async () => {
    if (pickerOpen.current) return;
    pickerOpen.current = true;
    try {
      const selected = await openNativeDialog({ multiple: true, filters: [getVideoDialogFilter()] });
      if (Array.isArray(selected)) await addVideos(selected);
    } finally {
      pickerOpen.current = false;
    }
  };
  const chooseOutputDirectory = async () => {
    const selected = await openNativeDialog({ directory: true, multiple: false });
    if (typeof selected === 'string') setOutputDirectory(selected);
  };
  const convert = async () => {
    if (!videos.length || busy) return;
    setBusy(true); setMessage(''); setProgress(`Converting 1 of ${videos.length}`);
    try {
      const outputs = await invoke<string[]>('convert_videos', { batch: { inputPaths: videos.map((video) => video.path), outputFormat: settings.videoOutputFormat, videoCodec: settings.videoCodec, quality: settings.videoQuality, audio: settings.videoAudio, rateControl: settings.videoRateControl, crf: settings.videoCrf, bitrateKbps: settings.videoBitrateKbps, audioCodec: settings.videoAudioCodec, audioBitrateKbps: settings.videoAudioBitrateKbps, fastStart: settings.videoFastStart, maxHeight: settings.videoMaxHeight, outputDirectory: outputDirectory || null, forceCfr: settings.videoForceCfr, targetFps: settings.videoForceCfr ? Number(settings.videoTargetFps) : null } });
      setProgress('');
      setMessage(`${t('common.completed')} ${outputs.length}/${videos.length} ${t('workspace.queuedVideos')}.`);
    } catch (error) { setProgress(''); setMessage(String(error)); } finally { setBusy(false); }
  };
  const queueBusy = busy || videos.some((video) => video.status === 'converting');
  const queueCopy = getRenderQueueCopy();
  const requestClearQueue = () => { if (queueBusy || videos.length === 0) return; setClearQueueOpen(true); };
  const confirmClearQueue = () => {
    setClearQueueOpen(false);
    if (queueBusy || videos.length === 0) return;
    setVideos([]);
    setProgress('');
    setMessage('');
  };
  const clearCompleted = () => { if (queueBusy) return; setVideos((current) => current.filter((video) => video.status !== 'completed')); };
  useShortcutHandlers('video-converter', {
    'queue.clearAll': requestClearQueue,
    'queue.clearCompleted': clearCompleted,
    'queue.renderAll': convert,
  }, active && !clearQueueOpen);
  const isProRes = settings.videoCodec === 'prores-422-hq';
  const setVideoCodec = (value: string) => settings.setVideoProfile(value === 'prores-422-hq'
    ? { videoCodec: value as typeof settings.videoCodec, videoOutputFormat: 'mov', videoAudioCodec: 'pcm_s24le', videoRateControl: 'crf', videoMaxHeight: null, videoFastStart: false }
    : { videoCodec: value as typeof settings.videoCodec, videoAudioCodec: 'aac' });
  const menu = (value: string, label: string, options: Array<{ value: string; label: string }>, setValue: (value: string) => void, disabled = false) => <div className={`min-w-0 ${disabled ? 'opacity-50' : ''}`}><span className={`text-xs ${disabled ? 'text-zinc-600' : 'theme-text-secondary'}`}>{label}</span><Dropdown className="mt-1 w-full" triggerClassName="h-10 w-full rounded-xl text-xs" label={label} value={value} options={options} onChange={setValue} /></div>;

  return (
    <main className="video-converter-workspace flex-1 overflow-y-auto p-6 w-full">
      <div className="video-converter-shell theme-surface-elevated mx-auto flex w-full max-w-5xl flex-col gap-5 rounded-3xl border p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="flex items-center gap-2 text-base font-semibold theme-text-primary"><ArrowRightLeft className="h-4 w-4 text-blue-400" /> {t('nav.videoConverter')}</h2><p className="mt-1 text-sm theme-text-muted">{t('workspace.description.videoConverter')}</p></div>
          <button onClick={choose} className="app-primary-action flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium"><FolderOpen className="h-3.5 w-3.5" /> {t('workspace.chooseVideos')}</button>
        </header>

        {videos.length > 0 && <section className="video-converter-settings theme-surface-muted rounded-2xl border p-4" aria-labelledby="video-settings-title">
          <h3 id="video-settings-title" className="text-sm font-semibold theme-text-primary">{t('workspace.conversionSettings')}</h3>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {menu(settings.videoOutputFormat, t('workspace.outputFormat'), VIDEO_OUTPUT_FORMATS.map((format) => ({ value: format, label: format })), (value) => settings.setVideoProfile({ videoOutputFormat: value as typeof settings.videoOutputFormat, ...(value !== 'mp4' ? { videoFastStart: false } : {}) }))}
            {menu(settings.videoCodec, t('workspace.videoCodec'), VIDEO_CODECS.map((codec) => ({ value: codec.value, label: codec.label })), setVideoCodec)}
            {isProRes ? <div className="min-w-0 text-xs theme-text-secondary"><span>{t('workspace.proresProfile')}</span><div className="theme-surface-control mt-1 flex h-10 items-center rounded-xl border px-3 font-medium theme-text-primary">ProRes 422 HQ</div></div> : <label className="min-w-0 text-xs theme-text-secondary">{settings.videoRateControl === 'crf' ? 'CRF' : t('workspace.quality')} <span className="theme-text-primary">{settings.videoRateControl === 'crf' ? settings.videoCrf : settings.videoQuality}</span><input type="range" min={settings.videoRateControl === 'crf' ? 0 : 1} max={settings.videoRateControl === 'crf' ? 51 : 100} value={settings.videoRateControl === 'crf' ? settings.videoCrf : settings.videoQuality} onChange={(event) => { const value = Number(event.target.value); settings.setVideoProfile(settings.videoRateControl === 'crf' ? { videoCrf: value } : { videoQuality: value }); }} className="app-shared-slider mt-1 w-full" style={{ '--slider-progress': `${settings.videoRateControl === 'crf' ? (settings.videoCrf / 51) * 100 : settings.videoQuality}%` } as CSSProperties} /></label>}
            <div className="min-w-0 text-xs theme-text-secondary"><span>{t('workspace.outputFolder')}</span><button type="button" onClick={chooseOutputDirectory} className="theme-surface-control mt-1 h-10 w-full truncate rounded-xl border px-3 text-left text-xs transition">{outputDirectory || t('workspace.sameAsInput')}</button></div>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3 text-sm theme-text-secondary">
            <label className="flex h-10 items-center gap-2"><input type="checkbox" checked={settings.videoForceCfr} onChange={(event) => settings.setVideoProfile({ videoForceCfr: event.target.checked })} /> {t('workspace.convertVfrToCfr')}</label>
            {menu(settings.videoTargetFps, t('workspace.targetFps'), VIDEO_FPS_OPTIONS.map((fps) => ({ value: fps, label: `${fps} FPS` })), (value) => settings.setVideoProfile({ videoTargetFps: value }), !settings.videoForceCfr)}
            <label className="flex h-10 items-center gap-2"><input type="checkbox" checked={settings.videoAudio} onChange={(event) => settings.setVideoProfile({ videoAudio: event.target.checked })} /> {t('workspace.preserveAudio')}</label>
          </div>
          <details className="mt-3 rounded-xl border p-3 theme-surface-control">
            <summary className="cursor-pointer text-xs font-semibold theme-text-primary">{t('workspace.advancedSettings')}</summary>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {!isProRes && <>{menu(settings.videoRateControl, t('workspace.rateControl'), [{ value: 'crf', label: 'CRF' }, { value: 'bitrate', label: 'Bitrate' }], (value) => settings.setVideoProfile({ videoRateControl: value as 'crf' | 'bitrate' }))}
              {settings.videoRateControl === 'crf' ? <label className="text-xs theme-text-secondary">CRF<input type="number" min="0" max="51" value={settings.videoCrf} onChange={(event) => settings.setVideoProfile({ videoCrf: Number(event.target.value) })} className="theme-surface-control mt-1 h-10 w-full rounded-xl border px-3" /></label> : <label className="text-xs theme-text-secondary">{t('workspace.videoBitrate')}<input type="number" min="1" value={settings.videoBitrateKbps} onChange={(event) => settings.setVideoProfile({ videoBitrateKbps: Number(event.target.value) })} className="theme-surface-control mt-1 h-10 w-full rounded-xl border px-3" /></label>}</>}
              {menu(settings.videoAudioCodec, t('workspace.audioCodec'), isProRes ? [{ value: 'pcm_s24le', label: 'PCM 24-bit' }] : [{ value: 'aac', label: 'AAC' }], (value) => settings.setVideoProfile({ videoAudioCodec: value as 'aac' | 'pcm_s24le' }), settings.videoOutputFormat === 'webm' && !isProRes)}
              {!isProRes && settings.videoAudioCodec === 'aac' && <label className="text-xs theme-text-secondary">{t('workspace.audioBitrate')}<input type="number" min="1" value={settings.videoAudioBitrateKbps} onChange={(event) => settings.setVideoProfile({ videoAudioBitrateKbps: Number(event.target.value) })} className="theme-surface-control mt-1 h-10 w-full rounded-xl border px-3" /></label>}
              {menu(String(settings.videoMaxHeight ?? ''), t('workspace.maxResolution'), [{ value: '', label: t('workspace.original') }, { value: '1080', label: '1080p maximum' }, { value: '720', label: '720p maximum' }], (value) => settings.setVideoProfile({ videoMaxHeight: value ? Number(value) : null }), isProRes)}
              {settings.videoOutputFormat === 'mp4' && <label className="flex items-center gap-2 self-end text-xs theme-text-secondary"><input type="checkbox" checked={settings.videoFastStart} onChange={(event) => settings.setVideoProfile({ videoFastStart: event.target.checked })} /> {t('workspace.fastStart')}</label>}
            </div>
          </details>
          {progress && <p className="mt-3 text-sm text-blue-400">{progress}</p>}
          {message && <p className="mt-2 text-sm theme-text-secondary">{message}</p>}
        </section>}

        <section className="video-converter-queue space-y-3" aria-labelledby="video-render-queue-title">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 id="video-render-queue-title" className="text-base font-semibold theme-text-primary">{t('video.renderQueue')}</h3><p className="mt-1 text-sm theme-text-muted">{videos.length} {videos.length === 1 ? t('workspace.item') : t('workspace.items')}</p></div><div className="flex items-center gap-2"><button type="button" onClick={clearCompleted} disabled={queueBusy || !videos.some((video) => video.status === 'completed')} className="theme-surface-control h-9 rounded-lg border px-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-40">{t('workspace.clearCompleted')}</button><button type="button" onClick={requestClearQueue} disabled={queueBusy || videos.length === 0} className="theme-surface-control flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /> {queueCopy.clearAll}</button></div></div>
          {videos.length ? <div className="space-y-2">{videos.map((video) => <div key={video.path} className="app-info-surface flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-sm"><div className="min-w-0"><div className="truncate font-medium theme-text-primary">{video.path.split('/').pop()}</div><div className="mt-1 truncate font-mono text-xs theme-text-muted">{video.codec} · {video.width}×{video.height} · {duration(video.duration)}</div>{video.error && <div className="truncate text-xs text-red-400">{video.error}</div>}</div><div className="flex items-center gap-2"><span className={`rounded-md border px-2 py-1 text-xs ${videoStatusClass(video.status)}`}>{video.status === 'ready' ? t('workspace.ready') : video.status === 'converting' ? t('workspace.converting') : video.status === 'completed' ? t('common.completed') : t('workspace.error')}</span><button type="button" disabled={queueBusy} onClick={() => setVideos((current) => current.filter((item) => item.path !== video.path))} className="rounded p-1 theme-text-muted hover:text-red-400 disabled:opacity-40" aria-label={`${t('workspace.remove')} ${video.path.split('/').pop()}`}><X className="h-3.5 w-3.5" /></button></div></div>)}</div> : <div onClick={choose} className="flex h-32 cursor-pointer items-center justify-center rounded-2xl border border-dashed text-sm theme-text-muted">{t('workspace.dropVideos')}</div>}
        </section>

        <footer className="video-converter-footer theme-surface-muted flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3"><span className="text-sm theme-text-muted">{videos.length ? `${videos.length} ${videos.length === 1 ? t('workspace.queuedVideo') : t('workspace.queuedVideos')}` : t('workspace.noVideosQueued')}</span><button type="button" onClick={convert} disabled={queueBusy || videos.length === 0} className="app-primary-action flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-40">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{busy ? t('workspace.rendering') : t('workspace.renderAll')}</button></footer>
      </div>
      <ConfirmDialog open={clearQueueOpen} title={queueCopy.confirmTitle} message={queueCopy.confirmMessage(videos.length)} cancelLabel={queueCopy.cancel} confirmLabel={queueCopy.clearAll} onCancel={() => setClearQueueOpen(false)} onConfirm={confirmClearQueue} />
    </main>
  );
};
