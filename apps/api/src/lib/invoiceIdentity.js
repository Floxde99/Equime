import { InvoiceIdentity } from '@equime/shared';

import { env, isSimulatedPaymentAllowed } from '../config/env.js';

import { AppError } from './appError.js';

export function clubIssuer() {
  return {
    name: env.CLUB_LEGAL_NAME ?? env.CLUB_NAME,
    legalForm: env.CLUB_LEGAL_FORM,
    registration: env.CLUB_REGISTRATION,
    vatNumber: env.CLUB_VAT_NUMBER,
    vatExemptionMention: env.CLUB_VAT_EXEMPTION_MENTION,
    address: env.CLUB_ADDRESS,
    phone: env.CLUB_PHONE,
    email: env.CLUB_EMAIL,
    demo: env.LEGAL_DEMO_INSTANCE || isSimulatedPaymentAllowed(),
  };
}

/** Une seule lecture des coordonnées ; aucune reconstruction des factures déjà émises. */
export async function captureInvoiceIdentity(tx, familyId, issuedAt) {
  const family = await tx.family.findUnique({
    where: { id: familyId },
    select: {
      user: {
        select: {
          firstName: true,
          lastName: true,
          email: true,
          address: true,
          billingAddressOpposed: true,
          anonymizedAt: true,
        },
      },
    },
  });
  if (!family) throw AppError.notFound('Famille introuvable');
  if (family.user.anonymizedAt) throw AppError.conflict('Ce compte famille a été supprimé');
  if (!family.user.address?.trim() && !family.user.billingAddressOpposed)
    throw AppError.badRequest(
      'Avant de créer une facture, renseignez l’adresse postale dans « Mon compte » ou exprimez votre opposition à sa présence sur les factures.'
    );
  return InvoiceIdentity.capture(family.user, clubIssuer(), issuedAt).toJSON();
}
