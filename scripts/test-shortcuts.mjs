import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBAL_SHORTCUT_ACTIONS, SHORTCUT_ACTIONS } from '../src/shortcuts/shortcutRegistry.ts';
import { contextsOverlap, eventToBinding, isEditableShortcutTarget, isReservedBinding, matchesBinding } from '../src/shortcuts/shortcutUtils.ts';

const storage = new Map();
globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) };
globalThis.window = { localStorage: globalThis.localStorage };
const { useShortcutStore } = await import('../src/stores/shortcutStore.ts');

const action = (id) => SHORTCUT_ACTIONS.find((candidate) => candidate.id === id);
const keyEvent = (key, modifiers = {}) => ({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...modifiers });

test('registry keeps shared actions and safety defaults explicit', () => {
  assert.equal(action('general.openShortcutReference')?.defaultBinding, 'Mod+Shift+K');
  assert.deepEqual(action('video.playPause')?.scopes, ['video', 'grab-stills']);
  assert.equal(action('queue.clearCompleted')?.defaultBinding, null);
  assert.equal(action('downloader.cancelDownload')?.defaultBinding, null);
  assert.equal(action('queue.renderAll')?.defaultBinding, 'Mod+Shift+R');
  assert.equal(action('video.addVideos')?.defaultBinding, 'Mod+O');
  assert.equal(action('video.previousSource')?.defaultBinding, 'Shift+PageUp');
  assert.equal(action('video.nextSource')?.defaultBinding, 'Shift+PageDown');
  assert.deepEqual(GLOBAL_SHORTCUT_ACTIONS.map((item) => item.id), ['global.showApplication', 'global.openShortcuts', 'global.openReference']);
  assert.equal(SHORTCUT_ACTIONS.some((item) => item.visible !== false && item.id === 'video.homeSelection'), false);
});

test('portable Mod bindings normalize to the active platform', () => {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  assert.equal(matchesBinding(keyEvent('o', mac ? { metaKey: true } : { ctrlKey: true }), 'Mod+O'), true);
  assert.equal(matchesBinding(keyEvent('o', mac ? { ctrlKey: true } : { metaKey: true }), 'Mod+O'), false);
  assert.equal(matchesBinding(keyEvent('o', { metaKey: true, shiftKey: true }), 'Mod+O'), false);
  assert.equal(eventToBinding(keyEvent('Enter', { metaKey: true, shiftKey: true })), 'Meta+Shift+Enter');
});

test('shortcut dispatch guards editable controls and modal content', () => {
  const input = { closest: (selector) => selector.includes('input') ? {} : null };
  const dialog = { closest: (selector) => selector.includes('[role="dialog"]') ? {} : null };
  const plain = { closest: () => null };
  assert.equal(isEditableShortcutTarget(input), true);
  assert.equal(isEditableShortcutTarget(dialog), true);
  assert.equal(isEditableShortcutTarget(plain), false);
});

test('context conflicts and reserved combinations are rejected', () => {
  assert.equal(contextsOverlap(['video'], ['video']), true);
  assert.equal(contextsOverlap(['video'], ['converter']), false);
  assert.equal(contextsOverlap(['app'], ['converter']), true);
  assert.equal(isReservedBinding('Alt+F4'), true);
  assert.equal(isReservedBinding('Ctrl+Alt+Delete'), true);
  assert.equal(isReservedBinding('Mod+Shift+K'), false);
});

test('presets are editable, duplicable, persistent in shape, and protect Default', () => {
  const store = useShortcutStore;
  store.setState({ presets: [{ id: 'default', name: 'Default', bindings: {}, platformOverrides: {}, globalBindings: {} }], activePresetId: 'default', enabled: true, globalHotkeysEnabled: false, globalHotkeyStatus: 'disabled', globalHotkeyError: null });
  const customId = store.getState().createPreset('Creator');
  store.getState().setBinding('video.setIn', 'Meta+J');
  const custom = store.getState().presets.find((preset) => preset.id === customId);
  assert.equal(custom?.bindings['video.setIn'], 'Meta+J');
  assert.deepEqual(custom?.platformOverrides, { macos: {}, windows: {} });
  const copyId = store.getState().duplicatePreset(customId);
  assert.equal(store.getState().presets.find((preset) => preset.id === copyId)?.bindings['video.setIn'], 'Meta+J');
  store.getState().deletePreset('default');
  assert.ok(store.getState().presets.some((preset) => preset.id === 'default'));
  store.getState().activatePreset(copyId);
  store.getState().replacePresetBindings(copyId, { 'video.setIn': null }, { macos: { 'video.setOut': 'Meta+K' } }, {});
  const importedShape = store.getState().presets.find((preset) => preset.id === copyId);
  assert.equal(importedShape?.bindings['video.setIn'], null);
  assert.equal(importedShape?.platformOverrides.macos?.['video.setOut'], 'Meta+K');
  store.getState().setGlobalBinding('global.openShortcuts', 'Meta+Alt+F12');
  assert.equal(store.getState().presets.find((preset) => preset.id === copyId)?.globalBindings['global.openShortcuts'], 'Meta+Alt+F12');
  store.setState({ presets: [{ id: 'default', name: 'Default', bindings: {}, platformOverrides: {}, globalBindings: {} }], activePresetId: 'default' });
});
