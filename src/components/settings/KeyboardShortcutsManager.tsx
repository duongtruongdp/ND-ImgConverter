import { useEffect, useMemo, useState } from 'react';
import { save } from '@tauri-apps/plugin-dialog';
import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { Check, Copy, Download, Keyboard, Plus, RotateCcw, Search, Upload, X } from 'lucide-react';
import { Dropdown } from '../ui/Dropdown';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { GLOBAL_SHORTCUT_ACTIONS, SHORTCUT_ACTIONS, type GlobalShortcutActionId, type ShortcutActionId, type ShortcutScope } from '../../shortcuts/shortcutRegistry';
import { eventToBinding, formatBinding, contextsOverlap, isReservedBinding } from '../../shortcuts/shortcutUtils';
import { activeShortcutPreset, useShortcutStore, type ShortcutBindings, type ShortcutPlatformOverrides } from '../../stores/shortcutStore';
import { openNativeDialog } from '../ui/nativeDialog';
import { useTranslation } from '../../i18n';

type Props = { open: boolean; referenceOpen?: boolean; onReferenceClose?: () => void; onClose: () => void };
type WorkspaceFilter = 'all' | ShortcutScope;
type ImportPayload = { schemaVersion: 1; name: string; bindings: ShortcutBindings; platformOverrides?: ShortcutPlatformOverrides; globalBindings?: Partial<Record<GlobalShortcutActionId, string | null>> };

const workspaceLabels: Record<WorkspaceFilter, string> = { all: 'All workspaces', converter: 'Image Converter', video: 'Video to GIF', 'video-converter': 'Video Converter', 'grab-stills': 'Grab Stills', 'video-downloader': 'Download', app: 'Application' };

export const KeyboardShortcutsManager = ({ open: visible, referenceOpen: requestedReferenceOpen = false, onReferenceClose, onClose }: Props) => {
  const { locale, t } = useTranslation();
  const state = useShortcutStore();
  const preset = activeShortcutPreset(state);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [workspace, setWorkspace] = useState<WorkspaceFilter>('all');
  const [recording, setRecording] = useState<ShortcutActionId | null>(null);
  const [globalRecording, setGlobalRecording] = useState<GlobalShortcutActionId | null>(null);
  const [globalCaptured, setGlobalCaptured] = useState<string | null>(null);
  const [captured, setCaptured] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [resetAllOpen, setResetAllOpen] = useState(false);
  const [view, setView] = useState<'reference' | 'customize'>(requestedReferenceOpen ? 'reference' : 'customize');
  const [globalOpen, setGlobalOpen] = useState(false);
  const [presetName, setPresetName] = useState('');

  useEffect(() => {
    if (visible) setView(requestedReferenceOpen ? 'reference' : 'customize');
  }, [requestedReferenceOpen, visible]);

  const resolveBinding = (id: ShortcutActionId, bindings = preset.bindings): string | null => Object.prototype.hasOwnProperty.call(bindings, id) ? (bindings[id] ?? null) : SHORTCUT_ACTIONS.find((action) => action.id === id)?.defaultBinding ?? null;
  const resolveGlobalBinding = (id: GlobalShortcutActionId): string | null => Object.prototype.hasOwnProperty.call(preset.globalBindings, id) ? (preset.globalBindings[id] ?? null) : null;
  const customizedCount = Object.keys(preset.bindings).length;
  const conflictFor = (id: ShortcutActionId, binding: string | null) => {
    if (!binding) return null;
    if (isReservedBinding(binding)) return 'This system-reserved shortcut cannot be assigned.';
    const action = SHORTCUT_ACTIONS.find((candidate) => candidate.id === id);
    const conflict = SHORTCUT_ACTIONS.find((candidate) => candidate.id !== id && contextsOverlap(action?.scopes ?? [], candidate.scopes) && resolveBinding(candidate.id) === binding);
    return conflict ? `Conflicts with ${conflict.label[locale]}.` : '';
  };
  const filtered = useMemo(() => SHORTCUT_ACTIONS.filter((action) => action.visible !== false).filter((action) => {
    const text = `${action.label.en} ${action.label.vi} ${action.category} ${action.scopes.map((scope) => workspaceLabels[scope]).join(' ')} ${formatBinding(resolveBinding(action.id))}`.toLowerCase();
    return (!query.trim() || text.includes(query.toLowerCase())) && (category === 'all' || action.category === category) && (workspace === 'all' || action.scopes.includes(workspace));
  }), [category, preset.bindings, query, workspace]);
  const referenceActions = useMemo(() => filtered.filter((action) => Boolean(resolveBinding(action.id))), [filtered, preset.bindings]);
  const referenceGroups = useMemo(() => {
    const groups = new Map<string, typeof referenceActions>();
    referenceActions.forEach((action) => groups.set(action.category, [...(groups.get(action.category) || []), action]));
    return Array.from(groups.entries());
  }, [referenceActions]);

  const ensureEditablePreset = () => {
    if (preset.id !== 'default') return preset.id;
    return state.createPreset('Custom');
  };
  const beginRecording = (id: ShortcutActionId) => {
    setError(''); setCaptured(resolveBinding(id)); setRecording(id);
  };
  const saveRecording = () => {
    if (!recording) return;
    const conflict = conflictFor(recording, captured);
    if (conflict) { setError(conflict); return; }
    ensureEditablePreset();
    state.setBinding(recording, captured);
    setRecording(null); setCaptured(null); setError('');
  };
  const globalConflictFor = (id: GlobalShortcutActionId, binding: string | null) => {
    if (!binding) return null;
    if (isReservedBinding(binding) || !binding.includes('+')) return 'Global shortcuts need a modifier and cannot use a reserved shortcut.';
    const globalConflict = GLOBAL_SHORTCUT_ACTIONS.find((candidate) => candidate.id !== id && resolveGlobalBinding(candidate.id) === binding);
    if (globalConflict) return `Conflicts with ${globalConflict.label[locale]}.`;
    const appConflict = SHORTCUT_ACTIONS.find((action) => resolveBinding(action.id) === binding);
    return appConflict ? `Conflicts with ${appConflict.label[locale]}.` : null;
  };
  const beginGlobalRecording = (id: GlobalShortcutActionId) => { setError(''); setGlobalCaptured(resolveGlobalBinding(id)); setGlobalRecording(id); };
  const saveGlobalRecording = () => {
    if (!globalRecording) return;
    const conflict = globalConflictFor(globalRecording, globalCaptured);
    if (conflict) { setError(conflict); return; }
    ensureEditablePreset();
    state.setGlobalBinding(globalRecording, globalCaptured);
    setGlobalRecording(null); setGlobalCaptured(null); setError('');
  };
  const resetGlobalBinding = (id: GlobalShortcutActionId) => { ensureEditablePreset(); state.resetGlobalBinding(id); setError(''); };
  const resetBinding = (id: ShortcutActionId) => {
    const conflict = conflictFor(id, SHORTCUT_ACTIONS.find((action) => action.id === id)?.defaultBinding ?? null);
    if (conflict) { setError(conflict); return; }
    ensureEditablePreset(); state.resetBinding(id); setError('');
  };
  const resetAll = () => { ensureEditablePreset(); state.resetAll(); setResetAllOpen(false); setError(''); };
  const createPreset = () => { state.createPreset(presetName || 'Custom'); setPresetName(''); };
  const exportPreset = async () => {
    const path = await save({ defaultPath: `${preset.name.replace(/[^a-z0-9-_]+/gi, '-')}-shortcuts.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (!path) return;
    await writeTextFile(path, JSON.stringify({ schemaVersion: 1, name: preset.name, bindings: preset.bindings, platformOverrides: preset.platformOverrides, globalBindings: preset.globalBindings } satisfies ImportPayload, null, 2));
  };
  const importPreset = async () => {
    const selected = await openNativeDialog({ multiple: false, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (typeof selected !== 'string') return;
    try {
      const parsed = JSON.parse(await readTextFile(selected)) as Partial<ImportPayload>;
      if (parsed.schemaVersion !== 1 || !parsed.bindings || typeof parsed.bindings !== 'object') throw new Error(parsed.schemaVersion && parsed.schemaVersion > 1 ? 'This shortcut profile was created by a newer version.' : 'Unsupported shortcut profile.');
      const valid: ShortcutBindings = {};
      const unknown = Object.keys(parsed.bindings).filter((id) => !SHORTCUT_ACTIONS.some((action) => action.id === id));
      if (unknown.length) throw new Error(`Unknown shortcut actions: ${unknown.join(', ')}`);
      for (const [id, binding] of Object.entries(parsed.bindings)) {
        if (binding !== null && typeof binding !== 'string') throw new Error(`Invalid binding for ${id}.`);
        const conflict = conflictFor(id as ShortcutActionId, binding ?? null);
        if (conflict) throw new Error(`${id}: ${conflict}`);
        valid[id as ShortcutActionId] = binding ?? null;
      }
      const platformOverrides = parsed.platformOverrides ?? {};
      for (const platform of ['macos', 'windows'] as const) {
        const override = platformOverrides[platform];
        if (override == null) continue;
        if (typeof override !== 'object' || Array.isArray(override)) throw new Error(`Invalid ${platform} platform overrides.`);
        const unknownPlatform = Object.keys(override).filter((id) => !SHORTCUT_ACTIONS.some((action) => action.id === id));
        if (unknownPlatform.length) throw new Error(`Unknown ${platform} shortcut actions: ${unknownPlatform.join(', ')}`);
        for (const [id, binding] of Object.entries(override)) if (binding !== null && typeof binding !== 'string') throw new Error(`Invalid ${platform} binding for ${id}.`);
      }
      const globalBindings: Partial<Record<GlobalShortcutActionId, string | null>> = {};
      const unknownGlobal = Object.keys(parsed.globalBindings ?? {}).filter((id) => !GLOBAL_SHORTCUT_ACTIONS.some((action) => action.id === id));
      if (unknownGlobal.length) throw new Error(`Unknown global shortcut actions: ${unknownGlobal.join(', ')}`);
      for (const [id, binding] of Object.entries(parsed.globalBindings ?? {})) {
        if (binding !== null && typeof binding !== 'string') throw new Error(`Invalid global binding for ${id}.`);
        const conflict = globalConflictFor(id as GlobalShortcutActionId, binding ?? null);
        if (conflict) throw new Error(`${id}: ${conflict}`);
        globalBindings[id as GlobalShortcutActionId] = binding ?? null;
      }
      const id = state.createPreset(`${parsed.name || 'Imported'} Imported`);
      state.replacePresetBindings(id, valid, platformOverrides, globalBindings);
      // Imported global bindings remain stored but require an explicit opt-in.
      state.setGlobalHotkeysEnabled(false);
      setError('');
    } catch (importError) { setError(`Import failed: ${String(importError)}`); }
  };

  const filterControls = (includeCustomizeControls: boolean) => <div className="flex shrink-0 flex-wrap items-center gap-2 py-3">
    <div className="relative min-w-44 flex-1"><Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 theme-text-muted" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('shortcuts.search')} className="theme-surface-control h-8 w-full rounded-lg border pl-8 pr-2 text-xs" /></div>
    <Dropdown label={t('shortcuts.action')} value={category} options={[{ value: 'all', label: locale === 'vi' ? 'Tất cả danh mục' : 'All categories' }, ...Array.from(new Set(SHORTCUT_ACTIONS.map((action) => action.category))).map((value) => ({ value, label: value }))]} onChange={setCategory} />
    <Dropdown label={t('shortcuts.scope')} value={workspace} options={Object.entries(workspaceLabels).map(([value, label]) => ({ value, label }))} onChange={(value) => setWorkspace(value as WorkspaceFilter)} />
    {includeCustomizeControls && <><span className="text-[11px] theme-text-muted">{t('shortcuts.customized', { count: customizedCount })}</span><button type="button" onClick={() => setResetAllOpen(true)} className="theme-surface-control flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs"><RotateCcw className="h-3 w-3" /> {t('shortcuts.resetDefaults')}</button><button type="button" onClick={() => void importPreset()} className="theme-surface-control rounded-lg border p-2" title={t('shortcuts.import')}><Upload className="h-3.5 w-3.5" /></button><button type="button" onClick={() => void exportPreset()} className="theme-surface-control rounded-lg border p-2" title={t('shortcuts.export')}><Download className="h-3.5 w-3.5" /></button></>}
  </div>;
  const globalSection = <div className="mt-3 shrink-0 rounded-xl border text-xs theme-text-muted"><button type="button" aria-expanded={globalOpen} onClick={() => setGlobalOpen((open) => !open)} className="flex w-full items-center justify-between gap-3 p-3 text-left"><span><span className="font-medium theme-text-primary">{t('shortcuts.globalHotkeys')}</span><span className="ml-2">{state.globalHotkeyStatus === 'registered' ? t('shortcuts.active') : state.globalHotkeyStatus === 'error' ? t('shortcuts.needsAttention') : t('shortcuts.off')}</span></span><span aria-hidden="true">{globalOpen ? '−' : '+'}</span></button>{globalOpen && <div className="border-t p-3" style={{ borderColor: 'var(--theme-border)' }}><div className="flex flex-wrap items-start justify-between gap-3"><p className="max-w-xl">{t('shortcuts.backgroundDescription')}</p><label className="flex items-center gap-2"><input type="checkbox" checked={state.globalHotkeysEnabled} onChange={(event) => state.setGlobalHotkeysEnabled(event.target.checked)} /> {t('shortcuts.enableGlobal')}</label></div><p className={`mt-2 ${state.globalHotkeyStatus === 'error' ? 'text-red-400' : state.globalHotkeyStatus === 'registered' ? 'text-emerald-400' : 'theme-text-muted'}`}>{state.globalHotkeyStatus === 'registered' ? t('shortcuts.active') : state.globalHotkeyStatus === 'registering' ? t('shortcuts.registering') : state.globalHotkeyStatus === 'error' ? t('shortcuts.registrationFailed', { error: state.globalHotkeyError ?? t('common.error') }) : t('shortcuts.off')}</p><div className="mt-2 grid gap-2 sm:grid-cols-2">{GLOBAL_SHORTCUT_ACTIONS.map((action) => <div key={action.id} className="flex items-center gap-2 rounded-lg border p-2" style={{ borderColor: 'var(--theme-border)' }}><span className="min-w-0 flex-1 truncate theme-text-primary">{action.label[locale]}</span><button type="button" onClick={() => beginGlobalRecording(action.id)} className="max-w-32 truncate rounded border px-2 py-1 font-mono text-[11px] theme-surface-control">{globalRecording === action.id ? formatBinding(globalCaptured) || t('shortcuts.press') : formatBinding(resolveGlobalBinding(action.id)) || t('shortcuts.unassigned')}</button><button type="button" onClick={() => resetGlobalBinding(action.id)} className="theme-text-muted rounded p-1" title={t('shortcuts.reset')}><RotateCcw className="h-3 w-3" /></button>{globalRecording === action.id && <><button type="button" onClick={() => { setGlobalRecording(null); setGlobalCaptured(null); }} className="theme-text-muted rounded p-1" title={t('shortcuts.cancel')}>×</button><button type="button" onClick={saveGlobalRecording} className="rounded p-1 text-emerald-400" title={t('shortcuts.save')}><Check className="h-3 w-3" /></button></>}</div>)}</div></div>}</div>;
  if (!visible) return null;
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-3 sm:p-5" onMouseDown={onClose}>
    <section role="dialog" aria-modal="true" aria-labelledby="shortcut-manager-title" className="shortcut-manager theme-surface-elevated flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border p-4 shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
      <header className="flex shrink-0 items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--theme-border)' }}><div><h2 id="shortcut-manager-title" className="theme-text-primary flex items-center gap-2 text-base font-semibold"><Keyboard className="h-4 w-4 text-blue-400" /> {locale === 'vi' ? 'Phím tắt' : 'Keyboard Shortcuts'}</h2><p className="mt-1 text-xs theme-text-muted">{locale === 'vi' ? 'Tùy chỉnh thao tác mà không cần khởi động lại.' : 'Customize actions without restarting the app.'}</p></div><button type="button" onClick={onClose} aria-label="Close" className="theme-text-muted rounded-lg p-1"><X className="h-4 w-4" /></button></header>
      <div role="tablist" aria-label="Shortcut manager view" className="mt-3 flex shrink-0 rounded-lg border p-1" style={{ borderColor: 'var(--theme-border)' }}><button type="button" role="tab" aria-selected={view === 'reference'} onClick={() => setView('reference')} className={`flex-1 rounded-md px-3 py-1.5 text-xs ${view === 'reference' ? 'bg-blue-600 text-white' : 'theme-text-muted'}`}>Quick Reference</button><button type="button" role="tab" aria-selected={view === 'customize'} onClick={() => setView('customize')} className={`flex-1 rounded-md px-3 py-1.5 text-xs ${view === 'customize' ? 'bg-blue-600 text-white' : 'theme-text-muted'}`}>Customize</button></div>
      {view === 'reference' ? <div className="flex min-h-0 flex-1 flex-col"><div className="shrink-0">{filterControls(false)}</div><div className="min-h-0 flex-1 overflow-y-auto rounded-xl border p-3"><div className="shortcut-reference-grid grid gap-4 sm:grid-cols-2">{referenceGroups.map(([category, actions]) => <section key={category} className="min-w-0"><h3 className="border-b px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide theme-text-muted">{category}</h3><div className="divide-y" style={{ borderColor: 'var(--theme-border)' }}>{actions.map((action) => <div key={action.id} className="flex min-h-8 items-center justify-between gap-3 px-1 py-1.5"><span className="min-w-0 truncate text-xs theme-text-primary">{action.label[locale]}</span><kbd className="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] theme-surface-control">{formatBinding(resolveBinding(action.id))}</kbd></div>)}</div></section>)}{referenceActions.length === 0 && <p className="col-span-full p-6 text-center text-xs theme-text-muted">No assigned shortcuts found.</p>}</div><button type="button" onClick={() => { setView('customize'); onReferenceClose?.(); }} className="mt-3 self-start rounded-lg border px-3 py-2 text-xs">Customize shortcuts</button></div></div> : <div className="min-h-0 flex-1 overflow-y-auto pr-1"><div className="flex shrink-0 flex-wrap items-center gap-2 border-b py-3" style={{ borderColor: 'var(--theme-border)' }}><Dropdown label="Preset" value={preset.id} options={state.presets.map((item) => ({ value: item.id, label: item.name }))} onChange={state.activatePreset} /><button type="button" onClick={createPreset} className="theme-surface-control rounded-lg border p-2" title="Create preset"><Plus className="h-3.5 w-3.5" /></button><button type="button" onClick={() => state.duplicatePreset(preset.id)} className="theme-surface-control rounded-lg border p-2" title="Duplicate preset"><Copy className="h-3.5 w-3.5" /></button>{preset.id !== 'default' && <><input value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder="Preset name" className="theme-surface-control h-8 w-32 rounded-lg border px-2 text-xs" /><button type="button" onClick={() => state.renamePreset(preset.id, presetName)} className="theme-surface-control rounded-lg border px-2 py-1.5 text-xs">Rename</button><button type="button" onClick={() => state.deletePreset(preset.id)} className="theme-surface-control rounded-lg border px-2 py-1.5 text-xs text-red-300">Delete</button></>}<label className="ml-auto flex items-center gap-2 text-xs theme-text-secondary"><input type="checkbox" checked={state.enabled} onChange={(event) => state.setEnabled(event.target.checked)} /> {locale === 'vi' ? 'Bật phím tắt' : 'Enable keyboard shortcuts'}</label></div>{filterControls(true)}<div className="rounded-xl border"><div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_8rem_8rem_auto] gap-2 border-b px-3 py-2 text-[10px] font-semibold uppercase tracking-wide theme-surface-elevated theme-text-muted"><span>Action</span><span>Scope</span><span>Shortcut</span><span /></div>{filtered.map((action) => <div key={action.id} className="grid grid-cols-[minmax(0,1fr)_8rem_8rem_auto] items-center gap-2 border-b px-3 py-2.5 last:border-b-0" style={{ borderColor: 'var(--theme-border)' }}><div className="min-w-0"><p className="truncate text-xs font-medium theme-text-primary">{action.label[locale]}</p><p className="truncate text-[10px] theme-text-muted">{action.category} · {action.scopes.map((scope) => workspaceLabels[scope]).join(', ')}</p></div><span className="text-[10px] theme-text-muted">{action.scopes.length > 1 ? 'Shared' : workspaceLabels[action.scopes[0]]}</span><button type="button" onClick={() => beginRecording(action.id)} className={`min-w-0 truncate rounded-lg border px-2 py-1.5 text-left font-mono text-[11px] ${recording === action.id ? 'border-blue-500 bg-blue-500/10' : 'theme-surface-control'}`}>{recording === action.id ? formatBinding(captured) || 'Press a shortcut…' : formatBinding(resolveBinding(action.id)) || (locale === 'vi' ? 'Chưa gán' : 'Unassigned')}</button><div className="flex items-center gap-1"><button type="button" onClick={() => resetBinding(action.id)} className="theme-text-muted rounded p-1" title="Reset to default"><RotateCcw className="h-3 w-3" /></button>{recording === action.id && <><button type="button" onClick={() => { setRecording(null); setCaptured(null); }} className="theme-text-muted rounded p-1" title="Cancel">×</button><button type="button" onClick={saveRecording} className="rounded p-1 text-emerald-400" title="Save"><Check className="h-3 w-3" /></button></>}</div></div>)}{filtered.length === 0 && <p className="p-6 text-center text-xs theme-text-muted">No shortcuts found.</p>}</div>{globalSection}{error && <p role="alert" className="mt-2 text-xs text-red-400">{error}</p>}</div>}
      <footer className="mt-3 flex shrink-0 justify-end border-t pt-3" style={{ borderColor: 'var(--theme-border)' }}><button type="button" onClick={onClose} className="app-primary-action rounded-lg px-4 py-2 text-xs">Close</button></footer>
    </section>
    <ConfirmDialog open={resetAllOpen} title="Reset shortcuts?" message="Reset the active preset to its default bindings?" cancelLabel="Cancel" confirmLabel="Reset defaults" onCancel={() => setResetAllOpen(false)} onConfirm={resetAll} />
    {recording && <ShortcutRecorder onCapture={setCaptured} onCancel={() => { setRecording(null); setCaptured(null); setError(''); }} />}
    {globalRecording && <ShortcutRecorder onCapture={setGlobalCaptured} onCancel={() => { setGlobalRecording(null); setGlobalCaptured(null); setError(''); }} />}
  </div>;
};

const ShortcutRecorder = ({ onCapture, onCancel }: { onCapture: (binding: string | null) => void; onCancel: () => void }) => {
  // This capture listener is active only while a row is recording and never invokes a business action.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel(); return; } event.preventDefault(); event.stopPropagation(); const binding = eventToBinding(event); if (binding) onCapture(binding); };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [onCancel, onCapture]);
  return null;
};
