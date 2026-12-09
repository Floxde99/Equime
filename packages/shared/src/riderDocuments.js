import { clubCivilTime } from './clubTime.js';
import { DOCUMENT_STATUS } from './constants.js';

/** La date saisie est stockée à minuit UTC et reste valable jusqu’à la fin de ce jour à Marseille.
 * @param {Date | string | null | undefined} expiresAt
 * @param {Date} [now]
 */
export function isDocumentExpired(expiresAt, now = new Date()) {
  if (!expiresAt) return false;
  const expiry = new Date(expiresAt);
  if (!Number.isFinite(expiry.getTime())) return false;
  const expiryDay = expiry.toISOString().slice(0, 10);
  const clubDay = new Date(clubCivilTime(now)).toISOString().slice(0, 10);
  return expiryDay < clubDay;
}

/** @param {{ medicalCertificateStatus: string, licenseStatus: string,
 * medicalCertificateExpiresAt?: Date | string | null,
 * licenseExpiresAt?: Date | string | null } | undefined} rider
 * @param {Date} [now]
 */
export function riderDocumentsApproved(rider, now = new Date()) {
  return (
    rider?.medicalCertificateStatus === DOCUMENT_STATUS.APPROVED &&
    rider?.licenseStatus === DOCUMENT_STATUS.APPROVED &&
    !isDocumentExpired(rider.medicalCertificateExpiresAt, now) &&
    !isDocumentExpired(rider.licenseExpiresAt, now)
  );
}
