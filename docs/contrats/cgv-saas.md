# Conditions générales de service Equime (B2B) — modèle

> **Modèle à faire relire par un juriste avant toute vente.** Contrat entre
> professionnels : le fournisseur du logiciel Equime et le club, qui l'utilise
> pour gérer son centre équestre. À distinguer des CGV **du club** envers les
> familles (page `/cgv` de chaque instance).

## 1. Objet

Mise à disposition du logiciel Equime en mode SaaS : une instance dédiée au club
(base de données, fichiers et configuration propres), accessible en ligne, avec
hébergement, maintenance, sauvegardes et support.

## 2. Accès et comptes

Le club désigne un ou plusieurs administrateurs, qui créent les comptes des
moniteurs et des familles. Il est responsable des accès qu'il délivre et de la
confidentialité des mots de passe.

## 3. Durée

Abonnement mensuel ou annuel, renouvelé tacitement. Période pilote : … mois, sans
frais / au tarif de … (à préciser).

## 4. Prix et paiement

Abonnement : … € HT par mois (à préciser), payable d'avance. Aucune commission
n'est prélevée sur les paiements des familles (paramétrable, 0 % par défaut).
Les frais de paiement de Stripe sont à la charge du club, titulaire de son compte.

## 5. Encaissements du club

Les familles paient **directement le club**, via son propre compte Stripe relié à
la plateforme (Stripe Connect). Le fournisseur ne détient ni les fonds, ni les
clés secrètes, ni les données de carte. Le club reste seul responsable de ses
ventes, de ses factures et de ses obligations fiscales ; Equime lui fournit des
factures conformes et un export comptable.

## 6. Disponibilité et support

- Obligation de moyens ; objectif de disponibilité mensuelle : 99 % hors
  maintenance programmée, annoncée 48 h à l'avance.
- Support par email, réponse sous 2 jours ouvrés ; incident bloquant pris en
  charge le jour même (jours ouvrés).
- Mises à jour correctives et de sécurité incluses.

## 7. Sauvegardes

Sauvegarde quotidienne de la base et des fichiers, conservée 14 jours ; la
restauration est vérifiée régulièrement. Perte de données maximale visée : 24 h.

## 8. Données personnelles

Le club est **responsable de traitement** ; le fournisseur est son
**sous-traitant**. Le contrat de sous-traitance (`dpa-sous-traitance.md`) fait
partie intégrante des présentes. Aucun document médical n'est stocké : le club
vérifie les certificats et questionnaires de santé sur place.

## 9. Réversibilité

À tout moment, et au plus tard dans les 30 jours suivant la fin du contrat, le
club obtient sur demande l'export complet de ses données (base de données et
fichiers, formats ouverts), et à tout moment l'export comptable de ses factures.
Les données sont ensuite détruites (contrat de sous-traitance, article 9).

## 10. Propriété intellectuelle

Le fournisseur reste titulaire du logiciel ; le club dispose d'un droit
d'utilisation non exclusif pendant la durée du contrat. Le club reste propriétaire
de ses données et de ses contenus (textes, photos).

## 11. Responsabilité

La responsabilité du fournisseur est limitée aux dommages directs, dans la limite
des sommes payées au titre des 12 derniers mois. Le fournisseur n'est pas
responsable du contenu saisi par le club, ni de ses relations avec les familles.

## 12. Résiliation

Chaque partie peut résilier avec un préavis d'un mois avant l'échéance. En cas de
manquement grave non corrigé sous 30 jours après mise en demeure, résiliation de
plein droit.

## 13. Droit applicable

Droit français. À défaut d'accord amiable, tribunal de commerce du siège du
fournisseur.
