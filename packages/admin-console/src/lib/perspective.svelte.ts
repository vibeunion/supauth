import {
  isConsolePerspective,
  readStoredPerspective,
  recommendedPerspective,
  writeStoredPerspective,
  type ConsolePerspective,
} from './console-perspective.js';

const initialPerspective = readStoredPerspective() ?? 'overview';

export const perspectiveState = $state<{ current: ConsolePerspective }>({
  current: initialPerspective,
});

export function setConsolePerspective(
  next: ConsolePerspective,
  persist = true,
): ConsolePerspective {
  if (!isConsolePerspective(next)) return perspectiveState.current;
  perspectiveState.current = next;
  if (persist) writeStoredPerspective(next);
  return next;
}

export function initConsolePerspective(
  roles: readonly string[] = [],
  permissions: readonly string[] = [],
): ConsolePerspective {
  const stored = readStoredPerspective();
  if (stored) {
    perspectiveState.current = stored;
    return stored;
  }
  const next = recommendedPerspective(roles, permissions);
  perspectiveState.current = next;
  return next;
}
