/** Une seule opération active ; un délai HTTP dépassé n'en lance pas une seconde. */
export function createHealthProbe(task, { timeoutMs = 500, cacheMs = 1000 } = {}) {
  let pending = null;
  let cached = false;
  let expiresAt = 0;
  return function probe() {
    if (pending) return pending.response;
    if (Date.now() < expiresAt) return Promise.resolve(cached);
    const operation = Promise.resolve()
      .then(task)
      .then(Boolean, () => false);
    let timer;
    const state = {};
    state.response = Promise.race([
      operation,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ])
      .then((result) => {
        cached = result;
        expiresAt = Date.now() + cacheMs;
        return result;
      })
      .finally(() => clearTimeout(timer));
    pending = state;
    operation.finally(() => {
      if (pending === state) pending = null;
    });
    return state.response;
  };
}
