# Journal des décisions d'architecture

| #     | Date       | Décision                                                                                           |
| ----- | ---------- | -------------------------------------------------------------------------------------------------- |
| D-001 | 2026-11-18 | Monolithe modulaire (API Express + SPA React) ; pas de microservices                               |
| D-002 | 2026-11-18 | Développement : code rédigé dans le sandbox, exécuté et vérifié sur Windows 11 par l'utilisatrice  |
| D-003 | 2026-11-18 | PostgreSQL 18 local = option principale ; `docker-compose.yml` = alternative facultative (port 5433) |
| D-004 | 2026-11-18 | Isolation MVP par dépôts scopés (`organizationId` obligatoire) + tests ; RLS différé, architecture prête |
| D-005 | 2026-11-18 | Sessions serveur + cookies HttpOnly/SameSite=Lax/Secure(prod) ; CSRF ; rotation et révocation      |
| D-006 | 2026-11-18 | Rapports : HTML imprimable (`window.print()`) ; PDF serveur différé                                |
| D-007 | 2026-11-18 | npm workspaces (`apps/*`, `packages/*`)                                                            |
| D-008 | 2026-11-18 | `@kcp/shared` compilé vers `dist/` (ESM, NodeNext) ; imports internes avec extension `.js`         |
| D-009 | 2026-11-18 | Modèles (templates) = données configurables ; aucun code métier spécifique à un segment            |
| D-010 | 2026-11-18 | Plusieurs transmetteurs/successeurs/superviseurs via `HandoverParticipant` ; transitions auditées  |
| D-011 | 2026-11-18 | Tailwind CSS 3.x (configuration classique) ; React 18 ; Vite ; Vitest + supertest                  |
| D-012 | 2026-11-18 | Le health endpoint n'expose ni environnement ni version (limiter la fuite d'informations)          |
| D-013 | 2026-11-19 | Mots de passe hachés avec scrypt (`node:crypto`) plutôt qu'argon2id : aucune dépendance native sous Windows ; paramètres N=32768, r=8, p=1 |
| D-014 | 2026-11-19 | Pas de couche repository ni de `withTenant` dans le MVP : isolation par `organizationId` + helpers de visibilité (`modules/access.ts`) + tests ; RLS toujours différé |
| D-015 | 2026-11-19 | Journal append-only garanti par déclencheurs PostgreSQL (UPDATE/DELETE interdits) en plus de l'absence de routes d'écriture |
| D-016 | 2026-11-19 | Transitions concurrentes protégées par `updateMany` conditionnel (verrouillage optimiste) |
| D-017 | 2026-11-19 | Le serveur calcule les « actions autorisées » renvoyées à l'interface ; l'interface n'implémente aucune règle de droits |
| D-018 | 2026-11-19 | Migration initiale générée hors ligne depuis `schema.prisma` (aucun réseau) ; à réconcilier par `prisma migrate dev` si Prisma signale une dérive |
| D-019 | 2026-11-19 | Le validateur d'un élément ne peut pas être celui qui l'a soumis (séparation des tâches) |

