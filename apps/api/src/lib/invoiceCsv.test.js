import { InvoiceIdentity } from '@equime/shared';
import { describe, expect, it } from 'vitest';

import { buildInvoicesCsv } from './invoiceCsv.js';

const BOM = '\uFEFF';

const invoice = {
  number: 'FAC-2026-0001',
  issuedAt: new Date('2026-09-01T08:00:00.000Z'),
  paidAt: new Date('2026-09-03T10:00:00.000Z'),
  status: 'paid',
  totalCents: 8900,
  vatRateBp: 550,
  vatCents: 464,
  stripePaymentIntentId: 'pi_123',
  family: {
    user: {
      firstName: 'Lina',
      lastName: 'Martin',
      email: 'lina@test.fr',
      address: '3 rue des Lilas; Albi',
    },
  },
};

describe('buildInvoicesCsv', () => {
  const frozen = {
    ...invoice,
    billingIdentity: InvoiceIdentity.capture(
      invoice.family.user,
      { demo: true },
      invoice.issuedAt
    ).toJSON(),
  };
  it('exporte le remboursement sans modifier les montants de la facture et neutralise sa référence', () => {
    const csv = buildInvoicesCsv([
      {
        ...frozen,
        refund: { amountCents: 8900, occurredOn: new Date('2026-10-01'), reference: '=refund' },
      },
    ]);
    expect(csv).toContain(";89,00;Payée;2026-09-03;pi_123;89,00;2026-10-01;'=refund");
  });
  it('produit une ligne comptable HT / TVA / TTC par facture', () => {
    const [header, row] = buildInvoicesCsv([frozen]).replace(BOM, '').trim().split('\r\n');
    expect(header.split(';')[0]).toBe('Numéro');
    expect(row).toBe(
      'FAC-2026-0001;2026-09-01;Lina Martin;"3 rue des Lilas; Albi";lina@test.fr;84,36;5,5 %;4,64;89,00;Payée;2026-09-03;pi_123;;;'
    );
  });

  it('commence par un BOM pour qu’Excel lise l’UTF-8', () => {
    expect(buildInvoicesCsv([]).startsWith(BOM)).toBe(true);
  });

  it('neutralise une formule saisie par un utilisateur (injection CSV)', () => {
    const csv = buildInvoicesCsv([
      {
        ...frozen,
        billingIdentity: InvoiceIdentity.capture(
          { ...invoice.family.user, firstName: '=HYPERLINK("x")' },
          { demo: true },
          invoice.issuedAt
        ).toJSON(),
      },
    ]);
    expect(csv).toContain(`"'=HYPERLINK(""x"") Martin"`);
  });

  it('indique « Non applicable » pour un club sans TVA', () => {
    const csv = buildInvoicesCsv([{ ...frozen, vatRateBp: 0, vatCents: 0 }]);
    expect(csv).toContain(';89,00;Non applicable;0,00;89,00;');
  });
});
