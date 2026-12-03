const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'OS', 'Command', 'Cmd', 'Ctrl', 'Option']);

export const isEditableShortcutTarget = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return Boolean(element?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]'));
};

export const normalizeKey = (key: string) => {
  if (key === ' ') return 'Space';
  if (key === 'Esc') return 'Escape';
  if (key.length === 1) return key.toUpperCase();
  return key;
};

export const eventToBinding = (event: KeyboardEvent): string | null => {
  const key = normalizeKey(event.key);
  if (MODIFIER_KEYS.has(event.key) || !key || key === 'Escape') return null;
  const modifiers: string[] = [];
  if (event.metaKey) modifiers.push('Meta');
  if (event.ctrlKey) modifiers.push('Ctrl');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');
  return [...modifiers, key].join('+');
};

export const bindingParts = (binding: string | null) => binding ? binding.split('+') : [];

export const matchesBinding = (event: KeyboardEvent, binding: string | null) => {
  if (!binding) return false;
  const parts = bindingParts(binding);
  const key = parts[parts.length - 1];
  if (!key || normalizeKey(event.key) !== key) return false;
  const modifiers = new Set(parts.slice(0, -1));
  const modExpected = modifiers.has('Mod');
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const metaExpected = modifiers.has('Meta') || (modExpected && mac);
  const ctrlExpected = modifiers.has('Ctrl') || (modExpected && !mac);
  return event.metaKey === metaExpected && event.ctrlKey === ctrlExpected && event.altKey === modifiers.has('Alt') && event.shiftKey === modifiers.has('Shift');
};

export const formatBinding = (binding: string | null) => {
  if (!binding) return '';
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  return bindingParts(binding).map((part) => {
    if (part === 'Mod') return mac ? '⌘' : 'Ctrl';
    if (part === 'Meta') return mac ? '⌘' : 'Meta';
    if (part === 'Ctrl') return mac ? '⌃' : 'Ctrl';
    if (part === 'Alt') return mac ? '⌥' : 'Alt';
    if (part === 'Shift') return mac ? '⇧' : 'Shift';
    if (part === 'ArrowLeft') return '←';
    if (part === 'ArrowRight') return '→';
    if (part === 'ArrowUp') return '↑';
    if (part === 'ArrowDown') return '↓';
    if (part === 'Backspace') return '⌫';
    if (part === 'Enter') return '↵';
    return part;
  }).join(mac ? '' : '+');
};

export const contextsOverlap = (left: string[], right: string[]) => left.some((scope) => right.includes(scope) || scope === 'app' || right.includes('app'));

export const isReservedBinding = (binding: string | null) => Boolean(binding && (binding === 'Alt+F4' || binding === 'Meta+Q' || binding === 'Ctrl+Alt+Delete'));
