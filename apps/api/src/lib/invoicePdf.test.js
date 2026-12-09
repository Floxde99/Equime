import { describe, expect, it } from 'vitest';

import {
  buildInvoicePdf,
  invoicePdfFilename,
  invoiceTaxSummary,
  issuerLegalLines,
} from './invoicePdf.js';

const sampleInvoice = {
  number: 'FAC-2026-PDF',
  status: 'sent',
  issuedAt: new Date('2026-08-01T00:00:00.000Z'),
  dueAt: new Date('2026-08-15T00:00:00.000Z'),
  paidAt: null,
  totalCents: 8900,
  family: { user: { firstName: 'Lina', lastName: 'Martin', email: 'lina@test.fr' } },
  items: [{ label: 'Formule Classique', quantity: 1, unitCents: 8900, totalCents: 8900 }],
};

describe('invoicePdfFilename', () => {
  it('conserve un numéro ASCII et refuse les caractères spéciaux', () => {
    expect(invoicePdfFilename('FAC-2026-0001')).toBe('facture-FAC-2026-0001.pdf');
    expect(invoicePdfFilename('FAC 2026/../x')).toBe('facture-FAC_2026_.._x.pdf');
  });
});

describe('buildInvoicePdf', () => {
  it('produit un buffer PDF valide', async () => {
    const buffer = await buildInvoicePdf(sampleInvoice, {
      name: 'Equime',
      address: '12 chemin des Écuries, 31000 Toulouse',
      phone: '05 61 00 00 00',
      email: 'contact@equime.local',
    });
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 4).toString('latin1')).toBe('%PDF');
    expect(buffer.length).toBeGreaterThan(500);
  });
});

describe('mentions obligatoires (ADR 010)', () => {
  const issuer = {
    name: 'Écurie du Lac',
    legalForm: 'SARL au capital de 10 000 €',
    registration: 'SIRET 123 456 789 00012',
    vatNumber: 'FR12123456789',
    address: '1 route du Lac, 31000 Toulouse',
    vatExemptionMention: 'TVA non applicable, article 293 B du CGI',
  };

  it('imprime forme juridique, immatriculation et numéro de TVA', () => {
    expect(issuerLegalLines(issuer)).toEqual([
      'SARL au capital de 10 000 €',
      '1 route du Lac, 31000 Toulouse',
      'SIRET 123 456 789 00012',
      'N° TVA : FR12123456789',
    ]);
  });

  it('détaille HT, TVA et TTC pour un club assujetti', () => {
    const summary = invoiceTaxSummary({ ...sampleInvoice, vatRateBp: 550, vatCents: 464 }, issuer);
    expect(summary.rows.map(([label]) => label)).toEqual(['Total HT', 'TVA 5,5 %', 'Total TTC']);
    expect(summary.rows[0][1]).toMatch(/84,36/);
    expect(summary.mention).toBeNull();
  });

  it('imprime la mention d’exonération sans TVA', () => {
    const summary = invoiceTaxSummary(sampleInvoice, issuer);
    expect(summary.rows).toHaveLength(1);
    expect(summary.mention).toBe('TVA non applicable, article 293 B du CGI');
  });

  it('génère le PDF avec TVA et adresse du client', async () => {
    const buffer = await buildInvoicePdf(
      {
        ...sampleInvoice,
        vatRateBp: 550,
        vatCents: 464,
        refund: {
          amountCents: 8900,
          occurredOn: new Date('2026-09-01'),
          reference: 'Virement fictif de test',
        },
        family: { user: { ...sampleInvoice.family.user, address: '3 rue des Lilas, Albi' } },
      },
      issuer
    );
    expect(buffer.subarray(0, 4).toString('latin1')).toBe('%PDF');
  });
});
