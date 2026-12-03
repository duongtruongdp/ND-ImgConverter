import { useEffect, useMemo, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { GLOBAL_SHORTCUT_ACTIONS, type GlobalShortcutActionId } from './shortcutRegistry';
import { activeShortcutPreset, useShortcutStore } from '../stores/shortcutStore';

type GlobalShortcutEvent = { action: GlobalShortcutActionId; binding: string };
type GlobalShortcutRegistration = { action: GlobalShortcutActionId; binding: string };

export const useGlobalShortcuts = (onAction: (action: GlobalShortcutActionId) => void) => {
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const state = useShortcutStore();
  const preset = activeShortcutPreset(state);
  const bindings = useMemo<GlobalShortcutRegistration[]>(() => GLOBAL_SHORTCUT_ACTIONS.flatMap((action) => {
    const binding = preset.globalBindings[action.id];
    return typeof binding === 'string' && binding ? [{ action: action.id, binding }] : [];
  }), [preset.globalBindings]);
  const serializedBindings = JSON.stringify(bindings);

  useEffect(() => {
    let disposed = false;
    const reconcile = async () => {
      if (!state.enabled || !state.globalHotkeysEnabled || bindings.length === 0) {
        try { await invoke('unregister_global_shortcuts'); } catch { /* Native command is unavailable in browser-only previews. */ }
        if (!disposed) state.setGlobalHotkeyStatus('disabled');
        return;
      }
      state.setGlobalHotkeyStatus('registering');
      try {
        await invoke('register_global_shortcuts', { bindings });
        if (!disposed) state.setGlobalHotkeyStatus('registered');
      } catch (error) {
        if (!disposed) state.setGlobalHotkeyStatus('error', String(error));
      }
    };
    void reconcile();
    return () => { disposed = true; };
  }, [bindings, serializedBindings, state.enabled, state.globalHotkeysEnabled]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<GlobalShortcutEvent>('nd-global-shortcut', async (event) => {
      const window = getCurrentWindow();
      try {
        await window.unminimize();
        await window.show();
        await window.setFocus();
      } catch {
        // Focusing is best effort; the action itself remains safe and explicit.
      }
      if (GLOBAL_SHORTCUT_ACTIONS.some((action) => action.id === event.payload.action)) {
        onActionRef.current(event.payload.action);
      }
    }).then((dispose) => { unlisten = dispose; });
    return () => { unlisten?.(); };
  }, []);
};
