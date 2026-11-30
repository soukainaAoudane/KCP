# ARCHITECTURE

Statut : architecture **approuvée** le 2026-11-18 et **implémentée** (code écrit ; exécution partielle : voir IMPLEMENTATION_STATUS.md).

## 1. Principes

1. **Monolithe modulaire** : une API, des modules de domaine ; pas de microservices.
2. **Autorisation toujours côté serveur** ; l'interface ne fait que masquer des actions déjà interdites.
3. **Isolation multi-tenant par construction** : aucune requête sur une table « tenant » sans `organizationId`.
4. **Un produit, deux segments** : les différences (association / PME) sont des **données** (modèles,
   catégories, paramètres d'organisation), jamais des branches de code métier.
5. **Écrit ≠ vérifié** : un élément n'est « fonctionnel » qu'après exécution réelle (voir IMPLEMENTATION_STATUS.md).

## 2. Vue d'ensemble

```
Navigateur (React SPA)  ──HTTP/JSON, cookie de session──►  API Express
                                                          │ middlewares :
                                                          │ helmet → json → (Phase 1) cookies/session
                                                          │ → CSRF → validation Zod → tenant → permission
                                                          │ routes → contrôleurs → services → dépôts (Prisma)
                                                          ▼
                                   PostgreSQL · StorageProvider (local) · Mailer (console/SMTP)
```

- **Contrôleurs** : parsing/réponse uniquement.
- **Services** : règles métier (machine à états, règles de complétion, quotas de plan).
- **Dépôts** : seul endroit autorisé à parler à Prisma ; chaque fonction exige `organizationId`.
- **Développement** : Vite proxifie `/api` vers l'API, donc même origine que la SPA (cookies
  `SameSite=Lax` et CSRF identiques à la production).

## 3. Isolation multi-tenant (MVP) et préparation au RLS

**MVP (obligatoire, ne jamais affaiblir)**

- Le tenant vient **uniquement du chemin** `/api/v1/orgs/:orgId/...`, jamais du corps de requête.
- Middleware `tenant` : charge l'adhésion active de l'utilisateur pour `:orgId` ; absente → **404** (pas 403).
- Toute lecture d'enfant utilise `{ id, organizationId }` (anti-IDOR).
- Pièces jointes, items, commentaires dénormalisent `organizationId` pour que le contrôle n'exige pas de jointure.
- Tests d'isolation : deux organisations, chaque type de ressource (fichiers, commentaires,
  notifications, rapports, handovers, connaissances, audit) testé en lecture, écriture, suppression,
  téléchargement, par devinette d'identifiant et par substitution de `:orgId`.

**RLS différé, mais sans réécriture future** — règles de conception dès la Phase 1 :

1. Toute table tenant porte `organizationId NOT NULL` (indexé) ; clés étrangères composites quand utile.
2. **Point de passage unique** `withTenant(orgId, fn)` pour tout accès DB tenant : plus tard il
   émettra `SET LOCAL app.current_org = …` dans la transaction, sans toucher aux modules métier.
3. Aucun SQL brut hors dépôts ; aucune requête Prisma hors dépôts.
4. Deux rôles PostgreSQL à terme : propriétaire des migrations vs rôle d'exécution non propriétaire,
   non superuser (un superuser/propriétaire contourne le RLS sauf `FORCE ROW LEVEL SECURITY`).
5. Tables d'audit : droits `INSERT, SELECT` seulement + déclencheur interdisant UPDATE/DELETE.

## 4. Authentification (Phase 1)

Sessions **côté serveur** stockées en base, identifiant haché ; cookie `HttpOnly`, `SameSite=Lax`,
`Secure` en production (refus de démarrer sinon) ; rotation à la connexion ; révocation à la
déconnexion et au changement de mot de passe ; CSRF par jeton « double submit » ; mots de passe
argon2id ; limitation de débit et verrouillage temporaire ; réponses génériques (pas d'énumération
de comptes) ; jetons de réinitialisation et d'invitation stockés hachés, à usage unique, avec expiration.

## 5. Autorisations (Phase 1)

Deux couches, une **matrice unique** dans `packages/shared` consommée par le serveur (décision) et
l'interface (affichage) :

1. **Rôles d'organisation** (tableau sur l'adhésion) : `ORG_ADMIN`, `MANAGER`, `TRANSMITTER`,
   `SUCCESSOR`, `COLLABORATOR`. `isPlatformAdmin` (drapeau utilisateur) ne donne **aucun** accès
   aux données d'un tenant ; il sert aux seules routes `/platform/*`.
2. **Rôles contextuels de handover** (`HandoverParticipant`) : `TRANSMITTER`, `SUCCESSOR`,
   `SUPERVISOR`, plusieurs de chaque possibles.

Exemples : seul un successeur du handover (ou superviseur/admin) valide ou demande une clarification ;
seul le transmetteur de l'item soumet/re-soumet ; seul un superviseur/admin clôture avec exception
justifiée.

## 6. Machine à états (Phase 3)

```
Item : TO_TRANSMIT → IN_PROGRESS → SUBMITTED → VALIDATED
                          ▲            │
                          └── NEEDS_CLARIFICATION ◄┘  (re-soumission → SUBMITTED)
       tout état non terminal ⇄ BLOCKED (motif obligatoire)
Handover : DRAFT → IN_PROGRESS → PENDING_REVIEW → COMPLETED ;  CANCELLED depuis tout état non terminé
```

Clôture : tous les items obligatoires `VALIDATED`, ou exception enregistrée (superviseur, motif).
Chaque transition écrit un événement **append-only** (acteur, horodatage, de/vers, commentaire) et une
entrée d'audit. « Validé » = le successeur confirme réception et compréhension ; le système ne prétend
pas le prouver.

## 7. Modèles configurables (Phase 3)

`HandoverTemplate` / `HandoverTemplateItem` (globaux ou par organisation) fournissent catégories et
items, y compris leur caractère obligatoire. `Organization.type` et `Organization.settings` ne font que
**sélectionner** quels modèles et catégories sont proposés. Le workflow est identique pour les deux segments.

## 8. Abonnements (préparation)

`SubscriptionPlan` (Starter/Team/Business) avec limites (membres, stockage, fonctions). Un
`PlanGuard` applique les limites. Aucun paiement ; l'interface affichera « Démo, facturation non activée ».

## 9. Rapports

Phase 4 : rapport HTML optimisé pour l'impression (`window.print()`), alimenté par des enregistrements
réels. PDF serveur différé.

## 10. Structure cible (créée au fil des phases)

```
apps/api/src/{config,middleware,lib,storage,mail,modules/*,tests}
apps/web/src/{api,components,features,pages,i18n,styles}
packages/shared/src/{enums,permissions,schemas}
```

## 11. Internationalisation

Interface en français d'abord ; chaînes via `react-i18next` (Phase 6), espaces de noms `fr/en/ar`,
propriétés CSS logiques pour un futur RTL. Les libellés ne vivent pas dans `packages/shared`.


## 12. Notes d'implémentation et écarts
- Pipeline `/api/v1` : helmet → CORS (liste blanche) → JSON (100 ko) → cookies → limitation de débit → CSRF → session → routes ;
  `/orgs/:orgId/*` : `requireAuth` → `tenantMiddleware` (adhésion active) → permission → handler.
- Services dans `apps/api/src/modules/*` (routes + règles) ; les helpers de visibilité sont centralisés dans `modules/access.ts`.
  Les fonctions de service de transmission (`createHandover`, `transitionItem`, …) sont indépendantes de HTTP et réutilisées par le seed.
- Règles métier pures dans `packages/shared` (testées) : permissions, machines à états, progression, fichiers, secrets, modèles.
- Concurrence : les transitions utilisent `updateMany` conditionné par l'ancien statut (`STATE_CONFLICT` en cas de course).
- Écarts : scrypt au lieu d'argon2id ; pas de couche repository ni de `withTenant` (RLS futur : voir D-014) ; recherche `ILIKE`.
