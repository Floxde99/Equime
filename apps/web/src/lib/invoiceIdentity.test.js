import { InvoiceIdentity, invoiceParties } from '@equime/shared';
import { expect, it } from 'vitest';

const recipient = {
  firstName: 'Client',
  lastName: 'Fictif',
  email: 'client@example.invalid',
  address: 'Adresse fictive',
  phone: 'Non conservé',
  birthdate: 'Non conservée',
};
const issuer = {
  name: 'Club fictif',
  address: 'Adresse du club',
  demo: true,
  secret: 'Non conservé',
};
const issuedAt = new Date('2026-10-14T10:00:00Z');

it('une opposition explicite exclut une adresse pourtant stockée du document', () => {
  const data = InvoiceIdentity.capture(
    { ...recipient, billingAddressOpposed: true },
    issuer,
    issuedAt
  ).toJSON();
  expect(data.recipient.address).toBeNull();
  expect(data.recipient.billingAddressOpposed).toBe(true);
  const preview = invoiceParties({
    family: { user: { ...recipient, billingAddressOpposed: true } },
  });
  expect(preview.recipient.address).toBeNull();
});
it('les instantanés v1 antérieurs restent lisibles sans opposition inventée', () => {
  const data = InvoiceIdentity.capture(recipient, issuer, issuedAt).toJSON();
  delete data.recipient.billingAddressOpposed;
  expect(new InvoiceIdentity(data).toJSON().recipient.billingAddressOpposed).toBe(false);
});

it('capture uniquement les coordonnées imprimées et un format versionné', () => {
  const data = InvoiceIdentity.capture(recipient, issuer, issuedAt).toJSON();
  expect(data.version).toBe(1);
  expect(data.capturedAt).toBe(issuedAt.toISOString());
  expect(data.recipient).not.toHaveProperty('phone');
  expect(data.recipient).not.toHaveProperty('birthdate');
  expect(data.issuer).not.toHaveProperty('secret');
});
it('encapsule les données et renvoie des copies indépendantes', () => {
  const source = { ...recipient };
  const identity = InvoiceIdentity.capture(source, issuer, issuedAt);
  source.firstName = 'Après';
  const returned = identity.toJSON();
  returned.recipient.firstName = 'Autre mutation';
  returned.issuer.name = 'Autre club';
  expect(identity.toJSON().recipient.firstName).toBe('Client');
  expect(identity.toJSON().issuer.name).toBe('Club fictif');
});
it('se réhydrate depuis JSON sans perdre les informations', () => {
  const identity = InvoiceIdentity.capture(recipient, issuer, issuedAt);
  expect(new InvoiceIdentity(JSON.parse(JSON.stringify(identity))).toJSON()).toEqual(
    identity.toJSON()
  );
});
it('ignore le profil et le club actuels lorsqu’un instantané existe', () => {
  const billingIdentity = InvoiceIdentity.capture(recipient, issuer, issuedAt).toJSON();
  const data = invoiceParties(
    { billingIdentity, issuedAt, family: { user: { firstName: 'Après' } } },
    { name: 'Club actuel' }
  );
  expect(data.mode).toBe('frozen');
  expect(data.recipient.firstName).toBe('Client');
  expect(data.issuer.name).toBe('Club fictif');
});
it('un brouillon prévisualise les coordonnées actuelles sans inventer un instantané', () => {
  const result = invoiceParties({ issuedAt: null, family: { user: recipient } }, issuer);
  expect(result.mode).toBe('draft');
  expect(result.recipient.firstName).toBe('Client');
});
it('un historique inconnu ne prétend pas utiliser les coordonnées anciennes', () => {
  const result = invoiceParties({ issuedAt, family: { user: recipient } }, issuer);
  expect(result.mode).toBe('legacy');
  expect(result.warning).toContain('ne sont pas connues');
  expect(result.recipient.email).toBeNull();
  expect(result.recipient.firstName).not.toBe(recipient.firstName);
});
it('refuse un format inconnu et signale un instantané malformé', () => {
  expect(() => new InvoiceIdentity({ version: 99 })).toThrow();
  const result = invoiceParties(
    { issuedAt, billingIdentity: { version: 99 }, family: { user: recipient } },
    issuer
  );
  expect(result.mode).toBe('legacy');
});
