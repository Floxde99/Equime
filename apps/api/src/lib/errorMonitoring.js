import * as Sentry from '@sentry/node';

import { env } from '../config/env.js';

const enabled = env.NODE_ENV === 'production' && Boolean(env.SENTRY_DSN);

if (enabled) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT,
    release: env.SENTRY_RELEASE,
    defaultIntegrations: false,
    enableOpenTelemetrySetup: false,
    sendDefaultPii: false,
    sendClientReports: false,
    beforeSend(event) {
      return {
        event_id: event.event_id,
        timestamp: event.timestamp,
        platform: 'node',
        level: 'error',
        environment: env.SENTRY_ENVIRONMENT,
        release: env.SENTRY_RELEASE,
        exception: event.exception,
      };
    },
  });
}

export function reportUnexpectedApiError(error) {
  if (!enabled) return;
  const frames = [];
  for (const line of String(error?.stack ?? '')
    .split('\n')
    .slice(1)) {
    const location = /[\\/]apps[\\/]api[\\/]src[\\/]([\w./\\-]+\.js):(\d+):(\d+)\)?$/.exec(line);
    if (!location) continue;
    frames.unshift({
      filename: `app:///apps/api/src/${location[1].replaceAll('\\', '/')}`,
      lineno: Number(location[2]),
      colno: Number(location[3]),
      in_app: true,
    });
  }
  return Sentry.captureEvent({
    exception: {
      values: [
        { type: 'UnexpectedApiError', value: 'Erreur inattendue de l’API', stacktrace: { frames } },
      ],
    },
  });
}

export function flushErrorMonitoring() {
  return enabled ? Sentry.flush(2000) : Promise.resolve(true);
}
