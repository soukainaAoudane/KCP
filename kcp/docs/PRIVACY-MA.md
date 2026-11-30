# Données personnelles — contexte marocain

> **Avertissement.** Ce document est un cadrage technique, pas un avis juridique. Il **n'affirme
> aucune conformité certifiée** à la Loi n° 09-08 ni aux exigences de la CNDP. Une revue par un
> juriste et une vérification auprès de la CNDP sont nécessaires avant toute exploitation
> commerciale ; les exigences exactes (formalités, délais) doivent être confirmées à la source.

## Cadre

La Loi 09-08 relative à la protection des personnes physiques à l'égard du traitement des données
à caractère personnel est supervisée par la Commission nationale de contrôle de la protection des
données à caractère personnel (CNDP). Elle prévoit notamment des formalités préalables auprès de la
CNDP (déclaration ou autorisation selon le traitement) et un encadrement des transferts de données
hors du Maroc. **À confirmer avec un conseil juridique pour le cas précis de KCP.**

## Données traitées par KCP (prévues)

Identité et contact des utilisateurs (nom, e-mail), appartenance et rôles, contenus saisis dans la
base de connaissances (susceptibles de contenir des contacts professionnels de tiers), pièces
jointes, journaux d'activité (acteur, horodatage), notifications.

## Principes de conception retenus

- **Minimisation** : ne collecter que le nécessaire ; pas de données sensibles requises par le produit.
- **Rôles** : l'organisation cliente est généralement responsable du traitement ; l'éditeur de la
  plateforme agit en sous-traitant pour le contenu de l'organisation (à formaliser contractuellement).
- **Sécurité** : voir SECURITY.md ; fichiers privés, isolation stricte entre organisations.
- **Droits des personnes** (accès, rectification, opposition) : prévoir export et suppression/
  anonymisation d'un utilisateur et de ses contenus (Phase 7+, ⏳).
- **Durées de conservation** : à définir avec chaque organisation ; archivage logique d'abord.
- **Hébergement et transferts** : documenter le lieu d'hébergement ; tout transfert hors Maroc
  (hébergeur, service e-mail) est à analyser avant production.
- **Secrets** : l'interface décourage le stockage de mots de passe et de clés API.

## Actions à mener avant production (liste de contrôle, ⏳)

1. Revue juridique (Loi 09-08, CNDP) et formalités éventuelles.
2. Politique de confidentialité et conditions d'utilisation en français.
3. Contrat de sous-traitance type pour les organisations clientes.
4. Procédure de gestion des incidents et de notification.
5. Choix d'hébergement et analyse des transferts.
