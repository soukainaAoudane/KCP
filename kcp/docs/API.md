# API

Base : `/api/v1` · JSON · session par cookie `HttpOnly` · en-tête `X-CSRF-Token` obligatoire sur toute requête
qui modifie des données (récupérer le jeton avec `GET /auth/csrf`).

Statut : tous les endpoints ci-dessous sont **écrits** ; seuls les éléments marqués ✅ dans
`IMPLEMENTATION_STATUS.md` ont été exécutés. Les tests d'intégration correspondants (`apps/api/tests/integration`) restent à exécuter sur une base PostgreSQL de test.

## Conventions

- Erreur : `{ "error": { "code": "NOT_FOUND", "message": "…", "details"?: … } }`
- Pagination : `?page=1&pageSize=20` → `{ items, total, page, pageSize }`
- Tenant : uniquement via `/orgs/:orgId/...`. Un utilisateur non membre (ou membre suspendu) reçoit **404**.
- Identifiants invalides (non UUID) → 404. Ressource d'une autre organisation → 404.
- Codes métier notables : `VALIDATION_ERROR` (400), `CSRF_INVALID` / `FORBIDDEN` (403), `STATE_CONFLICT`,
  `INVALID_TRANSITION`, `MANDATORY_ITEMS_NOT_VALIDATED`, `PLAN_LIMIT_REACHED`, `LAST_ADMIN` (409),
  `SUBMISSION_EMPTY`, `COMMENT_REQUIRED`, `REASON_REQUIRED`, `UPLOAD_REJECTED` (422/413), `RATE_LIMITED` (429).

## Public
| Méthode | Chemin | Rôle |
| --- | --- | --- |
| GET | `/health` | Vivacité (sans base de données) |
| GET | `/plans` | Plans de démonstration (limites ; facturation non active) |
| GET | `/invitations/preview?token=` | Organisation, e-mail et rôles d'une invitation valide |

## Authentification et profil
| Méthode | Chemin | Rôle |
| --- | --- | --- |
| GET | `/auth/csrf` | Émet/réutilise le jeton CSRF signé (cookie + corps) |
| POST | `/auth/register` | Crée le compte et ouvre une session |
| POST | `/auth/login` | Connexion (rotation de session, verrouillage après 5 échecs) |
| POST | `/auth/logout` | Révoque la session |
| GET | `/auth/me` | Utilisateur et organisations actives |
| POST | `/auth/forgot-password` | Toujours 200 ; lien envoyé par e-mail ou affiché dans la console du serveur |
| POST | `/auth/reset-password` | Jeton à usage unique ; révoque toutes les sessions |
| PATCH | `/me` | Nom, langue |
| POST | `/me/password` | Change le mot de passe, révoque toutes les sessions, ouvre une nouvelle session |
| GET | `/me/organizations` | Organisations actives |
| GET | `/me/tasks` | Tableau de bord personnel (à transmettre, à relire, échéances) |
| GET | `/notifications` · `/notifications/unread-count` | Notifications des organisations où l'utilisateur est membre actif |
| POST | `/notifications/read-all` · `/notifications/:id/read` | Marquer comme lu |
| POST | `/orgs` | Crée une organisation (administrateur = créateur) |
| POST | `/invitations/accept` | Accepte une invitation (e-mail du compte = e-mail invité) |

## Organisation `/orgs/:orgId`
| Méthode | Chemin | Permission |
| --- | --- | --- |
| GET · PATCH | `/` | membre · `org.update` |
| GET | `/plan` | `plan.read` |
| GET | `/members` | `member.list` |
| PATCH · DELETE | `/members/:id` | `member.manage` (garde « dernier administrateur ») |
| GET · POST | `/invitations` | `member.invite` (limite de plan) |
| DELETE | `/invitations/:id` | `member.invite` |
| GET · POST · PATCH | `/categories` · `/categories/:id` | lecture · `category.manage` |
| GET · POST | `/knowledge` | lecture (filtres `q, categoryId, tag, priority, ownerId, archived, sort, order`) · `knowledge.write` |
| GET · PATCH | `/knowledge/:id` | visibilité (ORGANIZATION / HANDOVER_ONLY / RESTRICTED) · propriétaire ou responsable |
| POST | `/knowledge/:id/archive` · `/restore` | `knowledge.archive` |
| GET | `/knowledge/:id/revisions` | lecture de la fiche |
| POST | `/attachments` (multipart `file` + `entryId` ou `itemId`) | selon la cible ; liste blanche + signature binaire + quota |
| GET · DELETE | `/attachments/:id/download` · `/attachments/:id` | mêmes règles de lecture que la cible |
| GET · POST | `/templates` | lecture · `template.manage` |
| GET · POST | `/handovers` | visibles : responsables = toutes, autres = participations · `handover.create` |
| GET · PATCH | `/handovers/:id` | participant ou responsable · responsable/superviseur |
| POST | `/handovers/:id/start` · `/submit-review` · `/reopen` · `/complete` · `/cancel` | responsable/superviseur |
| POST · DELETE | `/handovers/:id/participants` · `/participants/:participantId` | responsable/superviseur |
| GET | `/handovers/:id/history` · `/report` | participant ou responsable |
| GET · POST | `/handovers/:id/items` | participant · transmetteur ou responsable |
| GET | `/items` | checklist transversale (filtres `status, assigneeId, category, handoverId, dueBefore, overdue`) |
| GET · PATCH · DELETE | `/items/:itemId` | selon le rôle (voir workflow) |
| POST | `/items/:itemId/transition` `{ to, comment?, blockedReason? }` | règles de `packages/shared/src/workflow.ts` |
| GET · POST | `/items/:itemId/comments` | participant ou responsable |
| GET | `/dashboard` | chiffres limités à ce que l'utilisateur peut voir |
| GET | `/audit` | `audit.read` |

## Plateforme (administrateur de plateforme uniquement, aucun accès aux données des organisations)
`GET /platform/orgs` · `PATCH /platform/orgs/:id/plan`
