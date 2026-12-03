import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { CheckCircle2, Cpu, ChevronDown, RefreshCw, RotateCcw, TriangleAlert } from 'lucide-react';
import { useMediaDownloadStore } from '../../stores/mediaDownloadStore';
import { getShortcutLocale } from '../../shortcuts/shortcutRegistry';

import {
  checkEngineUpdatesNow,
  type EngineAsset,
  type UpdateCheckResult,
} from './engineUpdateService';

type EngineStatus = {
  key: string;
  label: string;
  installedVersion?: string;
  status: string;
  source: string;
  path?: string;
  rollbackAvailable: boolean;
  detail?: string;
};

const sourceLabel = (source: string) => source === 'bundled' ? 'Bundled' : source === 'managed' ? 'Managed' : source === 'explicit' ? 'Explicit' : source === 'system' ? 'System' : 'Unavailable';
const visibleVersion = (value: string) => value.split(/\r?\n/, 1)[0].replace(/^\S+\s+version\s+/i, '').split(/\s+Copyright\b/i, 1)[0].trim().slice(0, 80);

export const MediaEngines = () => {
  const locale = getShortcutLocale();
  const [items, setItems] = useState<EngineStatus[]>([]);
  const [check, setCheck] = useState<UpdateCheckResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  const [updateStage, setUpdateStage] = useState<'downloading' | 'verifying' | 'installing' | null>(null);
  const [updateProgress, setUpdateProgress] = useState<{ completed: number; total: number } | null>(null);
  const requestRef = useRef<Promise<void> | null>(null);
  const checkRequestRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => () => { mountedRef.current = false; }, []);
  useEffect(() => {
    const subscription = listen<{ completed: number; total: number }>('engine-update-progress', (event) => {
      if (mountedRef.current) setUpdateProgress(event.payload);
    });
    return () => { subscription.then((unlisten) => unlisten()); };
  }, []);

  const refresh = useCallback(async (force = false) => {
    if (requestRef.current) return requestRef.current;
    performance.mark('nd-about-engines-start');
    setLoading(true);
    setError(null);
    const request = invoke<EngineStatus[]>(force ? 'refresh_engine_inventory' : 'get_engine_inventory')
      .then((nextItems) => {
        if (!mountedRef.current) return;
        setItems(nextItems);
        setLoaded(true);
      })
      .catch((reason) => {
        if (mountedRef.current) setError(String(reason));
      })
      .finally(() => {
        performance.mark('nd-about-engines-load-end');
        performance.measure('nd-about-engines-load', 'nd-about-engines-start', 'nd-about-engines-load-end');
        if (mountedRef.current) setLoading(false);
        requestRef.current = null;
      });
    requestRef.current = request;
    return request;
  }, []);

  useEffect(() => {
    const refreshAfterUpdate = () => { void refresh(true); };
    window.addEventListener('nd-engine-inventory-invalidated', refreshAfterUpdate);
    return () => window.removeEventListener('nd-engine-inventory-invalidated', refreshAfterUpdate);
  }, [refresh]);

  const checkForUpdates = async () => {
    if (requestRef.current || checkRequestRef.current) return checkRequestRef.current;
    performance.mark('nd-engine-check-click');
    setLoading(true);
    setError(null);
    const request = checkEngineUpdatesNow()
      .then((nextCheck) => {
        if (mountedRef.current) {
          setCheck(nextCheck);
          requestAnimationFrame(() => {
            performance.mark('nd-engine-check-visible');
            performance.measure('nd-engine-check-click-to-visible', 'nd-engine-check-click', 'nd-engine-check-visible');
            const [measure] = performance.getEntriesByName('nd-engine-check-click-to-visible').slice(-1);
            if (measure) console.debug(`[engine-update] click-to-visible: ${measure.duration.toFixed(1)}ms`);
          });
        }
      })
      .catch((reason) => {
        if (mountedRef.current) setError(String(reason));
      })
      .finally(() => {
        if (mountedRef.current) setLoading(false);
        checkRequestRef.current = null;
      });
    checkRequestRef.current = request;
    return request;
  };

  const rollback = async (engine: string) => {
    if (useMediaDownloadStore.getState().jobs.some((job) => ['analyzing', 'downloading', 'processing'].includes(job.status))) {
      setError('Finish active media downloads before changing an engine.');
      return;
    }
    setLoading(true);
    try {
      await invoke('rollback_engine', { engine });
      await refresh(true);
    } catch (reason) {
      if (mountedRef.current) setError(String(reason));
    } finally {
      setLoading(false);
    }
  };

  const update = async (asset: EngineAsset) => {
    if (useMediaDownloadStore.getState().jobs.some((job) => ['analyzing', 'downloading', 'processing'].includes(job.status))) {
      setError('Update paused while a media download is running.');
      return;
    }
    setUpdating(asset.engine); setUpdateStage('downloading'); setUpdateProgress(null); setError(null);
    try {
      const stagedPath = await invoke<string>('download_engine_update', { asset });
      setUpdateStage('verifying');
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      setUpdateStage('installing');
      await invoke('install_engine_update', { request: { asset, stagedPath, activeJobs: 0 } });
      await refresh(true);
      setCheck((current) => current ? { ...current, updates: current.updates.filter((candidate) => !(candidate.engine === asset.engine && candidate.version === asset.version)), state: 'upToDate', message: 'Engine updated and checked.' } : current);
    } catch (reason) {
      if (mountedRef.current) setError(String(reason));
    } finally {
      if (mountedRef.current) { setUpdating(null); setUpdateStage(null); setUpdateProgress(null); }
    }
  };

  return <details className="about-collapsible mt-4 border-t pt-4" onToggle={(event) => { if (event.currentTarget.open && !loaded) void refresh(); }}>
    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg py-1 text-sm theme-text-primary"><span className="flex items-center gap-2"><Cpu className="h-4 w-4 text-blue-400" /><span><span className="block font-semibold">{locale === 'vi' ? 'Media Engines' : 'Media Engines'}</span><span className="mt-0.5 block text-xs font-normal theme-text-muted">{locale === 'vi' ? 'Quản lý engine tích hợp và đã cài đặt' : 'Manage bundled and installed engines'}</span></span></span><ChevronDown className="h-4 w-4 theme-text-muted transition-transform details-chevron" /></summary>
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[11px] theme-text-muted">{check?.state === 'notConfigured' ? "Verified updates aren't configured yet." : 'Updates use a signed manifest.'}</p><button type="button" onClick={() => void checkForUpdates()} disabled={loading || Boolean(updating)} className="theme-surface-control flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px]"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Check</button></div>
      {loading && <p className="text-[10px] theme-text-muted">Checking engines…</p>}
      {updating && <p className="text-[10px] text-blue-300">{updateStage === 'downloading' ? 'Downloading' : updateStage === 'verifying' ? 'Verifying' : 'Activating'} {updating}… {updateStage === 'downloading' && updateProgress && updateProgress.total > 0 ? `${Math.min(99, Math.round(updateProgress.completed / updateProgress.total * 100))}%` : ''}</p>}
      {error && <p className="text-[10px] theme-error">Couldn’t load media engines: {error}</p>}
      {check && <p className={`rounded-lg px-2 py-1.5 text-[11px] ${check.state === 'failed' ? 'theme-error bg-red-500/5' : 'theme-text-muted bg-blue-500/5'}`}>{check.message}</p>}
      {items.map((item) => { const available = check?.updates.find((candidate) => candidate.engine === item.key); return <div key={item.key} className="theme-surface-elevated rounded-lg border px-2.5 py-2"><div className="flex items-center gap-2"><span className="text-xs font-medium theme-text-primary">{item.label}</span>{item.status === 'available' ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : <TriangleAlert className="h-3.5 w-3.5 text-amber-400" />}<span className="text-[10px] theme-text-muted">{item.installedVersion ? visibleVersion(item.installedVersion) : item.status}</span><span className="ml-auto text-[10px] theme-text-muted">{sourceLabel(item.source)}</span></div><div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] theme-text-muted">{available && <><span>Available: {visibleVersion(available.version)}</span><button type="button" onClick={() => void update(available)} disabled={loading || Boolean(updating)} className="theme-link disabled:opacity-50">Update</button></>}{item.rollbackAvailable && <button type="button" onClick={() => void rollback(item.key)} disabled={loading || Boolean(updating)} className="flex items-center gap-1 theme-link disabled:opacity-50"><RotateCcw className="h-3 w-3" /> Restore previous</button>}</div></div>; })}
      {loaded && items.length === 0 && <p className="text-[10px] theme-text-muted">No media engines found.</p>}
    </div>
  </details>;
};
