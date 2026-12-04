import { useEffect, useRef, useState } from 'react';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { Camera, ChevronDown, Download, FolderOpen, Loader2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useShortcutHandlers } from '../../shortcuts/useShortcutHandlers';
import { getVideoDialogFilter, supportedVideoPath } from './videoPicker';
import { openNativeDialog } from '../ui/nativeDialog';
import { useTranslation } from '../../i18n';

type VideoInfo = { path: string; duration: number; width: number; height: number; codec: string; fps?: number; frameRateMode?: string };
const time = (value: number) => new Date(Math.max(0, value) * 1000).toISOString().slice(11, 19);

export const GrabStillsTab = ({ active = true }: { active?: boolean }) => {
  const { t } = useTranslation();
  const [video, setVideo] = useState<VideoInfo | null>(null);
  const [position, setPosition] = useState(0);
  const [format, setFormat] = useState('jpeg');
  const [quality, setQuality] = useState(85);
  const [directory, setDirectory] = useState('');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState('');
  const [previewError, setPreviewError] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pickerOpen = useRef(false);

  const load = async (path: string) => {
    setMessage(''); setPreviewError(false); setPlaying(false);
    try { const info = await invoke<VideoInfo>('probe_video', { path }); setVideo(info); setPosition(0); }
    catch (error) { setVideo(null); setMessage(String(error)); }
  };

  useEffect(() => {
    if (!active) return;
    const listener = getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === 'drop') {
        const path = event.payload.paths.find(supportedVideoPath);
        if (path) void load(path); else setMessage('No supported video file was dropped.');
      }
    });
    return () => { listener.then((unlisten) => unlisten()); };
  }, [active]);

  const choose = async () => {
    if (pickerOpen.current) return;
    pickerOpen.current = true;
    try { const selected = await openNativeDialog({ multiple: false, filters: [getVideoDialogFilter()] }); if (typeof selected === 'string' && supportedVideoPath(selected)) await load(selected); }
    finally { pickerOpen.current = false; }
  };
  const seek = (value: number) => { if (!video) return; const next = Math.max(0, Math.min(video.duration, value)); setPosition(next); if (videoRef.current) videoRef.current.currentTime = next; };
  const step = (direction: number) => seek(position + direction / (video?.fps && video.fps > 0 ? video.fps : 30));
  const togglePlayback = () => { if (!videoRef.current) return; if (videoRef.current.paused) void videoRef.current.play(); else videoRef.current.pause(); };
  const chooseDirectory = async () => { const selected = await openNativeDialog({ directory: true, multiple: false }); if (typeof selected === 'string') setDirectory(selected); };
  const grab = async () => { if (!video || busy) return; setBusy(true); setMessage(''); try { const output = await invoke<string>('grab_video_still', { options: { inputPath: video.path, timestamp: position, outputFormat: format, quality, outputDirectory: directory || null } }); setMessage(`Saved: ${output}`); } catch (error) { setMessage(String(error)); } finally { setBusy(false); } };
  useShortcutHandlers('grab-stills', { 'video.playPause': togglePlayback, 'video.previousFrame': () => step(-1), 'video.nextFrame': () => step(1), 'video.backTenFrames': () => step(-10), 'video.forwardTenFrames': () => step(10), 'video.grabStill': () => void grab() }, active && Boolean(video));

  return <main className="flex-1 w-full max-w-5xl mx-auto overflow-y-auto p-6"><div className="theme-surface-elevated space-y-6 rounded-3xl border p-6">
    <div className="flex items-center justify-between"><div><h2 className="flex items-center gap-2 text-sm font-semibold"><Camera className="h-4 w-4 text-blue-400" /> {t('grabStills.title')}</h2><p className="mt-1 text-xs theme-text-muted">{t('workspace.description.grabStills')}</p></div><button onClick={choose} className="app-primary-action flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium"><FolderOpen className="h-3.5 w-3.5" /> {t('workspace.chooseVideo')}</button></div>
    {video ? <>
      <div className="relative aspect-video max-h-[min(70vh,42rem)] w-full overflow-hidden rounded-2xl bg-black"><video ref={videoRef} src={convertFileSrc(video.path)} onError={() => setPreviewError(true)} onLoadedData={() => setPreviewError(false)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)} className="block h-full w-full object-contain" />{previewError && <div className="absolute inset-0 flex items-center justify-center bg-black/75 p-6 text-center text-xs text-white">{t('workspace.previewUnavailable')}<br /><span className="text-zinc-300">{t('workspace.frameExtractionAvailable')}</span></div>}</div>
      <div className="app-info-surface rounded-xl px-3 py-2 text-xs font-mono">{video.path.split(/[\\/]/).pop()} · {video.codec} · {video.width}×{video.height} · {time(video.duration)}{video.fps ? ` · ${video.fps.toFixed(2)} FPS` : ''}</div>
      <div className="space-y-2"><input aria-label={t('workspace.frameAt', { time: '' })} type="range" min="0" max={video.duration || 0.01} step="0.001" value={position} onChange={(event) => seek(Number(event.target.value))} className="w-full accent-blue-500" /><div className="flex justify-between font-mono text-xs theme-text-muted"><span>{time(position)}</span><span>{time(video.duration)}</span></div></div>
      <div className="flex flex-wrap items-center gap-2"><button type="button" aria-label={t('workspace.previousFrame')} onClick={() => step(-1)} className="theme-surface-control flex h-9 items-center gap-1 rounded-lg border px-3 text-xs"><SkipBack className="h-3 w-3" /> {t('workspace.previous')}</button><button type="button" aria-label={playing ? t('workspace.pausePreview') : t('workspace.playPreview')} onClick={togglePlayback} className="app-primary-action flex h-9 items-center gap-1 rounded-lg px-3 text-xs"><span>{playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}</span>{playing ? t('workspace.pause') : t('workspace.play')}</button><button type="button" aria-label={t('workspace.nextFrame')} onClick={() => step(1)} className="theme-surface-control flex h-9 items-center gap-1 rounded-lg border px-3 text-xs">{t('workspace.next')} <SkipForward className="h-3 w-3" /></button><span className="font-mono text-xs text-blue-400">{t('workspace.frameAt', { time: time(position) })}</span></div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3"><label className="text-xs theme-text-muted">{t('workspace.outputFormat')}<div className="relative mt-1"><select value={format} onChange={(event) => setFormat(event.target.value)} className="theme-surface-control h-10 w-full appearance-none rounded-xl border px-3 text-xs uppercase"><option value="jpeg">JPEG</option><option value="png">PNG</option><option value="webp">WEBP</option></select><ChevronDown className="pointer-events-none absolute right-3 top-3 h-3.5 w-3.5 theme-text-muted" /></div></label><label className="text-xs theme-text-muted">{t('workspace.quality')} ({quality})<input type="range" min="1" max="100" disabled={format === 'png'} value={quality} onChange={(event) => setQuality(Number(event.target.value))} className="mt-3 w-full accent-blue-500 disabled:opacity-40" /></label><div className="text-xs theme-text-muted"><span>{t('workspace.outputFolder')}</span><button type="button" onClick={chooseDirectory} className="theme-surface-control mt-1 h-10 w-full truncate rounded-xl border px-3 text-left text-xs">{directory || t('workspace.sameAsInputShort')}</button></div></div>
      <button onClick={grab} disabled={busy} className="app-primary-action flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}{busy ? t('workspace.grabbing') : t('workspace.grabStill')}</button>{message && <p className={`text-xs ${message.startsWith('Saved:') ? 'text-emerald-400' : 'text-red-400'}`}>{message}</p>}
    </> : <div onClick={choose} className="flex h-48 cursor-pointer items-center justify-center rounded-2xl border border-dashed text-xs theme-text-muted">{t('workspace.dropVideo')}</div>}
  </div></main>;
};
