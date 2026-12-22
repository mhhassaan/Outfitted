import { useSyncExternalStore } from 'react';

/** `in` = signing in, `out` = signing out. The overlay in `components/shell/auth-transition.tsx` shows while this is set. */
export type AuthTransitionKind = 'in' | 'out';
interface State {
  kind: AuthTransitionKind | null;
  startedAt: number;
  fromPath: string;
}

let state: State = { kind: null, startedAt: 0, fromPath: '' };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function startAuthTransition(kind: AuthTransitionKind) {
  state = { kind, startedAt: Date.now(), fromPath: window.location.pathname };
  emit();
}
export function endAuthTransition() {
  if (state.kind === null) return;
  state = { kind: null, startedAt: 0, fromPath: '' };
  emit();
}
export const getAuthTransition = () => state;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export function useAuthTransition(): State {
  return useSyncExternalStore(subscribe, getAuthTransition, getAuthTransition);
}
