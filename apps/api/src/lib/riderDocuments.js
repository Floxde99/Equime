// @ts-check
/**
 * Contrôle des documents cavalier requis pour une inscription (Excel 7.2).
 */
import { riderDocumentsApproved } from '@equime/shared';

import { AppError } from './appError.js';

/**
 * Refuse l'inscription si le certificat médical ou la licence n'est pas approuvé,
 * ou si la date de validité est échue (Excel 7.2).
 *
 * @param {{
 *   medicalCertificateStatus: string,
 *   licenseStatus: string,
 *   medicalCertificateExpiresAt?: Date | string | null,
 *   licenseExpiresAt?: Date | string | null,
 * }} rider
 * @param {Date} [now]
 */
export function assertRiderDocumentsApproved(rider, now = new Date()) {
  if (!riderDocumentsApproved(rider, now)) {
    throw AppError.badRequest(
      'Le certificat médical et la licence FFE doivent être validés et en cours de validité avant toute inscription'
    );
  }
}
