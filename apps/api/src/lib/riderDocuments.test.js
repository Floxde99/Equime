import { isDocumentExpired } from '@equime/shared';
import { describe, expect, it } from 'vitest';

import { AppError } from './appError.js';
import { assertRiderDocumentsApproved } from './riderDocuments.js';

const approved = {
  medicalCertificateStatus: 'approved',
  licenseStatus: 'approved',
};

describe('isDocumentExpired', () => {
  it('considère une date antérieure à aujourd’hui comme expirée', () => {
    expect(
      isDocumentExpired(new Date('2020-01-01T00:00:00.000Z'), new Date('2026-08-18T12:00:00.000Z'))
    ).toBe(true);
  });

  it.each([
    ['2026-08-18', '2026-08-18T21:59:59.999Z', '2026-08-18T22:00:00.000Z'],
    ['2026-12-31', '2026-12-31T22:59:59.999Z', '2026-12-31T23:00:00.000Z'],
  ])('expire la date civile %s à minuit à Marseille', (date, before, after) => {
    expect(isDocumentExpired(date, new Date(before))).toBe(false);
    expect(isDocumentExpired(date, new Date(after))).toBe(true);

    const rider = { ...approved, licenseExpiresAt: new Date(date) };
    expect(() => assertRiderDocumentsApproved(rider, new Date(before))).not.toThrow();
    expect(() => assertRiderDocumentsApproved(rider, new Date(after))).toThrow(AppError);
  });

  it('ignore une date absente', () => {
    expect(isDocumentExpired(null, new Date('2026-08-18T12:00:00.000Z'))).toBe(false);
  });
});

describe('assertRiderDocumentsApproved', () => {
  it('accepte un cavalier aux deux documents approuvés', () => {
    expect(() => assertRiderDocumentsApproved(approved)).not.toThrow();
  });

  it('refuse un certificat ou une licence non approuvés', () => {
    expect(() =>
      assertRiderDocumentsApproved({
        medicalCertificateStatus: 'pending',
        licenseStatus: 'approved',
      })
    ).toThrow(AppError);
    expect(() =>
      assertRiderDocumentsApproved({
        medicalCertificateStatus: 'approved',
        licenseStatus: 'missing',
      })
    ).toThrow(AppError);
  });

  it('refuse un certificat ou une licence expirés même s’ils sont approuvés', () => {
    expect(() =>
      assertRiderDocumentsApproved(
        {
          ...approved,
          medicalCertificateExpiresAt: new Date('2026-01-01T00:00:00.000Z'),
          licenseExpiresAt: new Date('2027-01-01T00:00:00.000Z'),
        },
        new Date('2026-08-18T12:00:00.000Z')
      )
    ).toThrow(AppError);
    expect(() =>
      assertRiderDocumentsApproved(
        {
          ...approved,
          medicalCertificateExpiresAt: new Date('2027-01-01T00:00:00.000Z'),
          licenseExpiresAt: new Date('2025-12-31T00:00:00.000Z'),
        },
        new Date('2026-08-18T12:00:00.000Z')
      )
    ).toThrow(AppError);
  });

  it('accepte des dates d’expiration encore valides', () => {
    expect(() =>
      assertRiderDocumentsApproved(
        {
          ...approved,
          medicalCertificateExpiresAt: new Date('2026-08-18T00:00:00.000Z'),
          licenseExpiresAt: new Date('2026-12-31T00:00:00.000Z'),
        },
        new Date('2026-08-18T12:00:00.000Z')
      )
    ).not.toThrow();
  });
});
