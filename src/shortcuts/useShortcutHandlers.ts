import { useEffect, useRef, type MutableRefObject } from 'react';
import { SHORTCUT_ACTIONS, type ShortcutActionId, type ShortcutScope } from './shortcutRegistry';
import { isEditableShortcutTarget, matchesBinding } from './shortcutUtils';
import { activeShortcutBindings, useShortcutStore } from '../stores/shortcutStore';

type HandlerMap = Partial<Record<ShortcutActionId, () => void>>;
type Registration = { scope: ShortcutScope; active: boolean; handlers: MutableRefObject<HandlerMap> };
const registrations = new Map<string, Registration>();
let nextRegistrationId = 0;
let listenerInstalled = false;

const dispatchShortcut = (event: KeyboardEvent) => {
  if (event.isComposing || isEditableShortcutTarget(event.target)) return;
  const shortcutState = useShortcutStore.getState();
  if (!shortcutState.enabled) return;
  const overrides = activeShortcutBindings(shortcutState);
  for (const action of SHORTCUT_ACTIONS) {
    const binding = Object.prototype.hasOwnProperty.call(overrides, action.id) ? overrides[action.id] : action.defaultBinding;
    if (!matchesBinding(event, binding ?? null)) continue;
    for (const registration of registrations.values()) {
      if (!registration.active || !action.scopes.includes(registration.scope)) continue;
      const handler = registration.handlers.current[action.id];
      if (!handler) continue;
      event.preventDefault();
      handler();
      return;
    }
  }
};

export const useShortcutHandlers = (scope: ShortcutScope, handlers: HandlerMap, active = true) => {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const idRef = useRef<string | null>(null);
  if (!idRef.current) idRef.current = `shortcut-registration-${nextRegistrationId += 1}`;

  useEffect(() => {
    if (!listenerInstalled) {
      window.addEventListener('keydown', dispatchShortcut);
      listenerInstalled = true;
    }
    if (active) registrations.set(idRef.current!, { scope, active: true, handlers: handlersRef });
    else registrations.delete(idRef.current!);
    return () => { registrations.delete(idRef.current!); };
  }, [active, scope]);
};
