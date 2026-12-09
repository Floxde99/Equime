/** Retrait irréversible de la readiness pour ce processus. */
export function createRuntimeState() {
  let draining = false;
  return {
    isDraining: () => draining,
    drain: () => {
      draining = true;
    },
  };
}

export const runtimeState = createRuntimeState();
