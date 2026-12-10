import process from 'node:process';

import { env } from '../config/env.js';

import { flushErrorMonitoring, reportUnexpectedApiError } from './errorMonitoring.js';

if (env.SENTRY_ENVIRONMENT !== 'production' || !env.SENTRY_DSN) {
  throw new Error('La sonde Sentry exige une production configurée');
}

const eventId = reportUnexpectedApiError(new Error('Sonde fictive Sentry'));
if (!eventId || !(await flushErrorMonitoring())) throw new Error('Sonde Sentry non transmise');
process.stdout.write(`Événement fictif Sentry : ${eventId}\n`);
