import { env } from '../config/env.js';
import { flushErrorMonitoring, reportUnexpectedApiError } from './errorMonitoring.js';

if (env.SENTRY_ENVIRONMENT !== 'preproduction' || !env.SENTRY_DSN)
  throw new Error('La sonde Sentry exige une préproduction configurée');

const eventId = reportUnexpectedApiError(new Error('Sonde fictive Sentry'));
if (!eventId || !(await flushErrorMonitoring())) throw new Error('Sonde Sentry non transmise');
console.log(`Événement fictif Sentry : ${eventId}`);
