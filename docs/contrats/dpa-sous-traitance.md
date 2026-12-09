# Contrat de sous-traitance des données personnelles — modèle

> **Modèle à faire relire par un juriste avant signature.** Il reprend les
> stipulations obligatoires de l'article 28, paragraphe 3, du RGPD et le modèle de
> clauses de la CNIL. Annexe des conditions générales (`cgv-saas.md`).

**Entre** le club (« le Responsable de traitement ») : raison sociale, forme,
immatriculation, adresse, représentant ;

**et** le fournisseur du logiciel Equime (« le Sous-traitant ») : identité,
immatriculation, adresse.

## 1. Objet

Le Sous-traitant traite, pour le compte du Responsable de traitement, les données
personnelles nécessaires au service Equime (gestion d'un centre équestre), selon
les instructions documentées du Responsable de traitement, qui sont les présentes
clauses et l'usage du logiciel par le club.

## 2. Description du traitement

| Élément | Contenu |
|---|---|
| Nature des opérations | Hébergement, stockage, sauvegarde, maintenance, support |
| Finalités | Comptes, familles et cavaliers, planning, attribution des chevaux, facturation, messagerie, notifications, newsletter (détail : politique de confidentialité de l'instance) |
| Personnes concernées | Adhérents et familles (dont mineurs), moniteurs, administrateurs, abonnés à la newsletter |
| Catégories de données | Identité, coordonnées, date de naissance, niveau équestre, licence, statut et date de validité du certificat médical (**aucun document médical n'est stocké**), présences, factures, messages |
| Durée | Celle du contrat, puis restitution et suppression (article 9) |

## 3. Obligations du Sous-traitant

Le Sous-traitant s'engage à :

1. traiter les données **uniquement pour les finalités** ci-dessus et sur
   instruction documentée ; informer immédiatement le Responsable de traitement si
   une instruction lui paraît contraire au RGPD ;
2. garantir la **confidentialité** : les personnes autorisées à traiter les
   données sont soumises à une obligation de confidentialité ;
3. mettre en œuvre les **mesures de sécurité** de l'article 32 (article 6
   ci-dessous) ;
4. ne pas utiliser les données à d'autres fins, ne pas les vendre, ne pas les
   céder.

## 4. Sous-traitants ultérieurs

Le Responsable de traitement autorise les sous-traitants ultérieurs suivants :

| Sous-traitant ultérieur | Traitement | Localisation / garanties |
|---|---|---|
| OVH SAS | Hébergement des serveurs et des sauvegardes | France (Union européenne) |
| Twilio SendGrid | Envoi des emails transactionnels | États-Unis — clauses contractuelles types / cadre UE–États-Unis (chapitre V du RGPD) |

Le paiement en ligne passe par **le propre compte Stripe du club** (Stripe
Connect) : Stripe est lié contractuellement au club, et non sous-traitant ultérieur
du fournisseur. Aucune donnée de carte ne transite par Equime.

Tout ajout ou remplacement est notifié par écrit au Responsable de traitement
**30 jours** à l'avance ; il peut s'y opposer. Le Sous-traitant impose au
sous-traitant ultérieur les mêmes obligations et reste responsable de leur respect.

## 5. Droits des personnes

Le Sous-traitant aide le Responsable de traitement à répondre aux demandes
d'exercice des droits. Le logiciel fournit l'export de portabilité et la
suppression de compte (anonymisation) en libre-service ; les autres demandes
reçues par le Sous-traitant sont transmises au club sous **5 jours ouvrés**.

## 6. Sécurité

Mesures en place (détail : `docs/securite.md`) : chiffrement TLS et HSTS ; mots de
passe hachés (argon2id) ; jetons à courte durée et révocables ; contrôle d'accès
par rôle et par famille ; limitation de débit ; validation de toutes les entrées ;
journal d'audit des actions sensibles ; instance, base et fichiers **propres à
chaque club** ; sauvegarde quotidienne et test de restauration régulier ;
correctifs de sécurité suivis (`docs/veille-securite.md`).

## 7. Violation de données

Le Sous-traitant notifie au Responsable de traitement toute violation de données
personnelles **dans un délai maximal de 48 heures** après en avoir pris
connaissance, avec les éléments utiles à la notification à la CNIL, que le
Responsable de traitement doit effectuer sous 72 heures (RGPD art. 33).

## 8. Assistance et audit

Le Sous-traitant aide le Responsable de traitement pour les analyses d'impact et la
consultation préalable (art. 35 et 36). Il met à sa disposition les informations
nécessaires pour démontrer le respect du présent contrat et permet des audits,
avec un préavis raisonnable.

## 9. Fin du contrat

Au terme du contrat, le Sous-traitant **restitue** au club l'intégralité de ses
données (export de la base et des fichiers, format ouvert) sous 30 jours, puis
**détruit** toutes les copies, sauvegardes comprises à l'expiration de leur
rotation, et en justifie par écrit.

## 10. Registre

Le Sous-traitant tient le registre des catégories de traitements effectués pour le
compte de ses clients (RGPD art. 30.2).

*Fait à …, le …, en deux exemplaires.*
