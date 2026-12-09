/** Un seul lot par worker. stop attend le lot engagé et lui demande de s'interrompre. */
export function startPollingWorker({ run, onError, intervalMs = 1000 }) {
  let stopped = false,
    pending;
  const tick = () => {
    if (stopped || pending) return;
    pending = Promise.resolve()
      .then(() => (stopped ? undefined : run({ shouldStop: () => stopped })))
      .catch(onError)
      .finally(() => {
        pending = undefined;
      });
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  tick();
  return {
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await pending;
    },
  };
}
