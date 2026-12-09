import { z } from 'zod';

const text = z.string().nullable();
const recipientSchema = z.object({
  firstName: text,
  lastName: text,
  email: text,
  address: text,
  billingAddressOpposed: z.boolean().default(false),
});
const issuerSchema = z.object({
  name: text,
  legalForm: text,
  registration: text,
  vatNumber: text,
  vatExemptionMention: text,
  address: text,
  phone: text,
  email: text,
  demo: z.boolean(),
});
const identitySchema = z.object({
  version: z.literal(1),
  capturedAt: z.iso.datetime(),
  recipient: recipientSchema,
  issuer: issuerSchema,
});

/** Objet valeur métier : format validé et identité inaccessible à une mutation externe. */
export class InvoiceIdentity {
  #value;

  constructor(value) {
    this.#value = identitySchema.parse(value);
  }

  static capture(recipient, issuer, issuedAt) {
    const selected = (source, keys) =>
      Object.fromEntries(keys.map((key) => [key, source?.[key] ?? null]));
    return new InvoiceIdentity({
      version: 1,
      capturedAt: issuedAt.toISOString(),
      recipient: {
        ...selected(recipient, ['firstName', 'lastName', 'email', 'address']),
        address: recipient?.billingAddressOpposed ? null : (recipient?.address ?? null),
        billingAddressOpposed: recipient?.billingAddressOpposed === true,
      },
      issuer: {
        ...selected(issuer, [
          'name',
          'legalForm',
          'registration',
          'vatNumber',
          'vatExemptionMention',
          'address',
          'phone',
          'email',
        ]),
        demo: Boolean(issuer?.demo),
      },
    });
  }

  toJSON() {
    return {
      ...this.#value,
      recipient: { ...this.#value.recipient },
      issuer: { ...this.#value.issuer },
    };
  }
}

/** Distinguer une prévisualisation, une identité figée et un historique inconnu. */
export function invoiceParties(invoice, currentIssuer = {}) {
  if (invoice?.billingIdentity) {
    try {
      return {
        ...new InvoiceIdentity(invoice.billingIdentity).toJSON(),
        mode: 'frozen',
        warning: null,
      };
    } catch {
      // Instantané malformé : ne pas le remplacer silencieusement par le profil actuel.
    }
  } else if (!invoice?.issuedAt) {
    return {
      recipient: {
        ...invoice?.family?.user,
        address: invoice?.family?.user?.billingAddressOpposed
          ? null
          : invoice?.family?.user?.address,
      },
      issuer: currentIssuer,
      mode: 'draft',
      warning: null,
    };
  }
  return {
    recipient: {
      firstName: 'Identité historique non figée',
      lastName: '',
      email: null,
      address: null,
    },
    issuer: { name: 'Émetteur historique non figé' },
    mode: 'legacy',
    warning: 'Les coordonnées à l’émission ne sont pas connues pour cette facture historique.',
  };
}
