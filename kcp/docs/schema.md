# Schéma de données

Statut : **implémenté** dans `apps/api/prisma/schema.prisma` (21 tables) ; migrations `20261118000000_init` (générée hors ligne depuis le schéma) et `20261118000100_append_only_guards` (déclencheurs). **Jamais appliquées à un vrai PostgreSQL à ce jour.**

```mermaid
erDiagram
  User ||--o{ Membership : has
  Organization ||--o{ Membership : has
  Organization ||--o{ Invitation : issues
  Organization }o--|| SubscriptionPlan : subscribes
  Organization ||--o{ KnowledgeCategory : defines
  Organization ||--o{ KnowledgeEntry : owns
  KnowledgeCategory ||--o{ KnowledgeEntry : classifies
  KnowledgeEntry ||--o{ KnowledgeEntryRevision : versions
  KnowledgeEntry ||--o{ Attachment : has
  Organization ||--o{ HandoverTemplate : offers
  HandoverTemplate ||--o{ HandoverTemplateItem : lists
  Organization ||--o{ Handover : runs
  Handover ||--o{ HandoverParticipant : involves
  User ||--o{ HandoverParticipant : acts_as
  Handover ||--o{ HandoverItem : contains
  KnowledgeEntry |o--o{ HandoverItem : links
  HandoverItem ||--o{ Comment : discusses
  HandoverItem ||--o{ Attachment : evidences
  HandoverItem ||--o{ HandoverItemEvent : transitions
  Handover ||--o{ HandoverException : records
  User ||--o{ Notification : receives
  Organization ||--o{ ActivityLog : audits
  User ||--o{ Session : authenticates
  User ||--o{ PasswordResetToken : requests
```

## Décisions de conception

- Toute table tenant : `organizationId NOT NULL` + index `(organizationId, …)` ; dénormalisé sur
  `Attachment`, `HandoverItem`, `Comment`, `Notification` pour des contrôles sans jointure.
- `Membership.roles` : tableau de rôles (plusieurs rôles par adhésion) ; unique `(userId, organizationId)`.
- `HandoverParticipant` : unique `(handoverId, userId, role)` → **plusieurs** transmetteurs,
  successeurs et superviseurs par handover.
- `HandoverItemEvent`, `Comment`, `ActivityLog`, `KnowledgeEntryRevision` : **append-only**.
- `Session`, jetons de réinitialisation et d'invitation : stockés **hachés**.
- `KnowledgeEntry` : index plein texte (GIN), `archivedAt` pour l'archivage logique.
- Plans : limites en colonnes/JSON ; aucune donnée de paiement.
- Enums de domaine : voir `packages/shared/src/enums.ts` (source unique, 📝 écrit).

## Écarts et précisions
- `Notification.dedupeKey` + unique `(userId, dedupeKey)` : rappels d'échéance dédupliqués.
- `HandoverTemplate.organizationId` nul = modèle standard ; unique `(organizationId, key)` (les NULL n'étant pas dédupliqués par PostgreSQL, le seed vérifie l'existence).
- Pas de FK `ON DELETE CASCADE` sur les tables d'historique (append-only) : aucune suppression d'organisation n'est supportée.
- `KnowledgeEntryRevision` conserve l'état **précédent** (titre, description, métadonnées) à chaque modification.
