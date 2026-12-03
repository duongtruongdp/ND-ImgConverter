import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { GlobalShortcutActionId, ShortcutActionId } from '../shortcuts/shortcutRegistry';

export type ShortcutBindings = Partial<Record<ShortcutActionId, string | null>>;
export type ShortcutPlatformOverrides = { macos?: ShortcutBindings; windows?: ShortcutBindings };
export type ShortcutPreset = { id: string; name: string; bindings: ShortcutBindings; platformOverrides: ShortcutPlatformOverrides; globalBindings: Partial<Record<GlobalShortcutActionId, string | null>> };

type ShortcutState = {
  presets: ShortcutPreset[];
  activePresetId: string;
  enabled: boolean;
  globalHotkeysEnabled: boolean;
  globalHotkeyStatus: 'disabled' | 'registering' | 'registered' | 'error';
  globalHotkeyError: string | null;
  setEnabled: (enabled: boolean) => void;
  setGlobalHotkeysEnabled: (enabled: boolean) => void;
  setGlobalHotkeyStatus: (status: ShortcutState['globalHotkeyStatus'], error?: string | null) => void;
  setBinding: (id: ShortcutActionId, binding: string | null) => void;
  resetBinding: (id: ShortcutActionId) => void;
  setGlobalBinding: (id: GlobalShortcutActionId, binding: string | null) => void;
  resetGlobalBinding: (id: GlobalShortcutActionId) => void;
  resetAll: () => void;
  createPreset: (name: string, sourceId?: string) => string;
  duplicatePreset: (id: string) => string;
  renamePreset: (id: string, name: string) => void;
  deletePreset: (id: string) => void;
  activatePreset: (id: string) => void;
  replacePresetBindings: (id: string, bindings: ShortcutBindings, platformOverrides?: ShortcutPlatformOverrides, globalBindings?: Partial<Record<GlobalShortcutActionId, string | null>>) => void;
};

const defaultPreset = (): ShortcutPreset => ({ id: 'default', name: 'Default', bindings: {}, platformOverrides: {}, globalBindings: {} });
const customName = (name: string) => name.trim().slice(0, 60) || 'Custom';
const newId = () => `preset-${crypto.randomUUID()}`;

type PersistedShortcutState = Pick<ShortcutState, 'presets' | 'activePresetId' | 'enabled' | 'globalHotkeysEnabled'>;
const safeStorage = createJSONStorage<PersistedShortcutState>(() => ({
  getItem: (name) => { try { return localStorage.getItem(name); } catch { return null; } },
  setItem: (name, value) => { try { localStorage.setItem(name, value); } catch { /* Persistence is best effort. */ } },
  removeItem: (name) => { try { localStorage.removeItem(name); } catch { /* Persistence is best effort. */ } },
}));

export const useShortcutStore = create<ShortcutState>()(persist((set, get) => ({
  presets: [defaultPreset()],
  activePresetId: 'default',
  enabled: true,
  globalHotkeysEnabled: false,
  setEnabled: (enabled) => set({ enabled }),
  setGlobalHotkeysEnabled: (globalHotkeysEnabled) => set({ globalHotkeysEnabled }),
  globalHotkeyStatus: 'disabled',
  globalHotkeyError: null,
  setGlobalHotkeyStatus: (globalHotkeyStatus, globalHotkeyError = null) => set({ globalHotkeyStatus, globalHotkeyError }),
  setBinding: (id, binding) => set((state) => ({ presets: state.presets.map((preset) => preset.id === state.activePresetId && preset.id !== 'default' ? { ...preset, bindings: { ...preset.bindings, [id]: binding } } : preset) })),
  resetBinding: (id) => set((state) => ({ presets: state.presets.map((preset) => {
    if (preset.id !== state.activePresetId || preset.id === 'default') return preset;
    const bindings = { ...preset.bindings };
    delete bindings[id];
    return { ...preset, bindings };
  }) })),
  setGlobalBinding: (id, binding) => set((state) => ({ presets: state.presets.map((preset) => preset.id === state.activePresetId && preset.id !== 'default' ? { ...preset, globalBindings: { ...preset.globalBindings, [id]: binding } } : preset) })),
  resetGlobalBinding: (id) => set((state) => ({ presets: state.presets.map((preset) => {
    if (preset.id !== state.activePresetId || preset.id === 'default') return preset;
    const globalBindings = { ...preset.globalBindings };
    delete globalBindings[id];
    return { ...preset, globalBindings };
  }) })),
  resetAll: () => set((state) => ({ presets: state.presets.map((preset) => preset.id === state.activePresetId && preset.id !== 'default' ? { ...preset, bindings: {} } : preset) })),
  createPreset: (name, sourceId) => {
    const source = get().presets.find((preset) => preset.id === sourceId) ?? get().presets.find((preset) => preset.id === get().activePresetId) ?? defaultPreset();
    const id = newId();
    set((state) => ({ presets: [...state.presets, { id, name: customName(name), bindings: { ...source.bindings }, platformOverrides: { macos: { ...source.platformOverrides?.macos }, windows: { ...source.platformOverrides?.windows } }, globalBindings: { ...source.globalBindings } }], activePresetId: id }));
    return id;
  },
  duplicatePreset: (id) => get().createPreset(`${get().presets.find((preset) => preset.id === id)?.name ?? 'Custom'} Copy`, id),
  renamePreset: (id, name) => set((state) => ({ presets: state.presets.map((preset) => preset.id === id && id !== 'default' ? { ...preset, name: customName(name) } : preset) })),
  deletePreset: (id) => set((state) => {
    if (id === 'default') return state;
    const presets = state.presets.filter((preset) => preset.id !== id);
    return { presets: presets.length ? presets : [defaultPreset()], activePresetId: state.activePresetId === id ? 'default' : state.activePresetId };
  }),
  activatePreset: (id) => set((state) => ({ activePresetId: state.presets.some((preset) => preset.id === id) ? id : state.activePresetId })),
  replacePresetBindings: (id, bindings, platformOverrides = {}, globalBindings = {}) => set((state) => ({ presets: state.presets.map((preset) => preset.id === id && id !== 'default' ? { ...preset, bindings, platformOverrides, globalBindings } : preset) })),
}), {
  name: 'nd-image-converter-shortcuts',
  version: 2,
  storage: safeStorage,
  partialize: (state) => ({ presets: state.presets, activePresetId: state.activePresetId, enabled: state.enabled, globalHotkeysEnabled: state.globalHotkeysEnabled }),
  migrate: (persisted) => {
    const value = persisted as Partial<ShortcutState> & { overrides?: ShortcutBindings };
    if (value.presets?.length) return { ...value, presets: value.presets.map((preset) => ({ ...defaultPreset(), ...preset, platformOverrides: preset.platformOverrides ?? {}, globalBindings: preset.globalBindings ?? {} })), globalHotkeyStatus: 'disabled', globalHotkeyError: null } as ShortcutState;
    const overrides = value.overrides ?? {};
    const preset = { ...defaultPreset(), id: 'custom-migrated', name: 'Custom', bindings: overrides };
    return { presets: [defaultPreset(), preset], activePresetId: 'custom-migrated', enabled: value.enabled !== false, globalHotkeysEnabled: false, globalHotkeyStatus: 'disabled', globalHotkeyError: null } as ShortcutState;
  },
}));

export const activeShortcutPreset = (state: Pick<ShortcutState, 'presets' | 'activePresetId'>) => state.presets.find((preset) => preset.id === state.activePresetId) ?? state.presets[0] ?? defaultPreset();
export const activeShortcutBindings = (state: Pick<ShortcutState, 'presets' | 'activePresetId'>) => activeShortcutPreset(state).bindings;
