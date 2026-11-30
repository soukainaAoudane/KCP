# IMPLEMENTATION_STATUS

Dernière mise à jour : 2026-11-19 — application complète **écrite** ; vérification **partielle** (voir ci-dessous).

## Règle de transparence
| Symbole | Signification |
| --- | --- |
| ✅ | **Exécuté** dans le sandbox, résultat réel consigné ci-dessous |
| 📝 | **Écrit, non exécuté** (nécessite `npm install`, PostgreSQL, Vite ou Vitest, absents du sandbox) |

Le sandbox n'avait **ni accès réseau ni PostgreSQL** : `npm install`, Prisma, les migrations, le seed, les tests
d'intégration, ESLint, Prettier, Vitest et `vite build` n'ont **pas** pu être lancés. Rien ci-dessous n'est déclaré
fonctionnel sans exécution.

## Ce qui a réellement été exécuté (✅)
| Vérification | Résultat réel |
| --- | --- |
| Tests unitaires `packages/shared` (workflow, permissions, fichiers, secrets, modèles) — compilés avec esbuild et exécutés avec `node:test` via une petite couche d'émulation de l'API Vitest (`describe/it/expect`) | **50/50 réussis** (1 attente de test erronée corrigée : nom de fichier `</script>`) |
| Tests unitaires `apps/api/tests/unit/security.test.ts` (scrypt, jetons CSRF signés, jetons, `LocalStorage` incl. traversée de chemin) — même méthode | **12/12 réussis** (1 **vrai défaut** trouvé et corrigé : `LocalStorage.get` levait une erreur synchrone au lieu de rejeter) |
| Vérification de types TypeScript 6.0.3 (compilateur du sandbox) sur `shared` | Aucune erreur hors artefacts du stub `zod` |
| Vérification de types sur `apps/api` (src + tests + scripts) avec bibliothèques tierces **remplacées par des stubs `any`** | Aucun identifiant manquant, aucun import/export incohérent, aucune variable ou import inutilisé ; reste uniquement du bruit dû aux stubs. **Les types Prisma/Express/Zod réels n'ont pas été vérifiés.** |
| Vérification de types sur `apps/web` avec React/Router stubés | Aucune erreur de code propre (6 artefacts de stubs) ; imports de types conformes à `consistent-type-imports` |
| Bundle esbuild de tout `apps/web` | OK (les imports relatifs et exports se résolvent) |
| JSON / YAML de configuration | Valides |

Limites de ces vérifications : la couche d'émulation Vitest n'est pas Vitest ; le typage tiers est stubé ; aucune vérification ESLint/Prettier.

## Non exécuté (📝)
| Élément | Statut |
| --- | --- |
| `npm install`, `prisma generate` | 📝 |
| Migrations (`prisma/migrations/*`) — SQL **généré hors ligne** à partir de `schema.prisma` (21 tables, 11 enums, 41 index, 47 clés étrangères) + 4 déclencheurs append-only | 📝 jamais appliquées à un vrai PostgreSQL |
| Seed de référence et de démonstration (`npm run db:seed`) | 📝 |
| 50 tests d'intégration PostgreSQL (auth 11, workflow 10, isolation 8, dashboard 7, connaissances/membres 7, uploads 7) | 📝 |
| Tests `env` (9) et `health` (4) de l'API | 📝 (dépendent de zod / supertest / Prisma générés) |
| ESLint, Prettier, `tsc` réel, `vite build`, démarrage de l'API et du frontend | 📝 |

## Modules implémentés (code écrit)
| Module | Statut | Fichiers principaux |
| --- | --- | --- |
| Règles métier partagées (permissions, machine à états item/handover, progression, fichiers, secrets, modèles) | ✅ testé (50 tests unitaires exécutés) | `packages/shared/src` |
| Authentification : inscription, connexion, rotation de session, verrouillage, déconnexion, réinitialisation, changement de mot de passe (révocation), CSRF signé, limitation de débit | 📝 | `modules/auth.ts`, `middleware/session.ts`, `middleware/csrf.ts` |
| Organisations multi-tenant, membres, invitations (liées à l'e-mail), limites de plan, garde « dernier administrateur » | 📝 | `modules/orgs.ts`, `middleware/tenant.ts` |
| Bibliothèque : CRUD, catégories, recherche/filtres/tri/pagination, visibilité, historique des versions, détection de secrets | 📝 | `modules/knowledge.ts` |
| Pièces jointes privées : liste blanche, signature binaire, taille, quota, noms nettoyés, téléchargement autorisé | 📝 | `modules/attachments.ts`, `storage/storage.ts` |
| Transmissions : création depuis modèle, participants multiples, démarrage, revue finale, réouverture, clôture, exception justifiée, annulation | 📝 | `modules/handovers.ts` |
| Workflow d'élément : soumission, clarification, réponse, validation, blocage, commentaires, concurrence optimiste | 📝 | `modules/items.ts` |
| Tableaux de bord (organisation et personnel), rapport final, notifications (échéances dédupliquées), audit, plateforme | 📝 | `modules/dashboard.ts`, `notifications.ts`, `audit.ts`, `platform.ts` |
| Journal append-only au niveau base de données | 📝 | migration `20261118000100_append_only_guards` |
| Frontend : 17 écrans, composants accessibles, mise en page responsive, impression du rapport | 📝 | `apps/web/src` |
| Données de démonstration (club + PME) construites via les vrais services | 📝 | `apps/api/src/seed` |

## Écarts par rapport à l'architecture approuvée
1. **Mots de passe : scrypt** (module `node:crypto`) au lieu d'argon2id, pour éviter une dépendance native à compiler sous Windows (D-013).
2. **Dépôts fusionnés dans les services** : pas de couche « repository » séparée ; l'isolation repose sur `organizationId` dans chaque requête + helpers centralisés (`modules/access.ts`). Le point de passage unique `withTenant` pour un futur RLS n'est **pas** encore créé (D-014).
3. **Recherche** : `ILIKE` (insensible à la casse) au lieu d'un index plein texte GIN.
4. **i18n** : libellés français centralisés (`apps/web/src/i18n/fr.ts`), pas encore de bibliothèque de traduction.
5. **Rapport PDF** : impression HTML (`window.print()`), comme approuvé.
6. **Administration de plateforme** : API seulement, pas d'écran.
7. **E-mails** : uniquement invitation et réinitialisation ; autres notifications dans l'application.
8. **Pas de tests frontend automatisés.**

## Journal de vérification (à compléter avec les résultats RÉELS sur votre machine)
| Date | Commande | Résultat | Remarques |
| --- | --- | --- | --- |
| | `npm install` | | |
| | `npm run format` | | |
| | `npm run db:check` | | |
| | `npm run db:deploy` | | |
| | `npm run db:seed` | | |
| | `npm run lint` | | |
| | `npm run typecheck` | | |
| | `npm test` | | |
| | `npm run build` | | |
| | `npm run dev` + parcours de démo | | |

## Risques connus avant la première exécution
- Types Prisma/Express/Zod réels non vérifiés : de petites erreurs de compilation sont probables.
- Versions des dépendances choisies sans accès au registre (plages semver).
- Migration SQL générée hors ligne : tout écart de nommage avec ce que Prisma attend se règle par `prisma migrate dev`.
- Le comportement exact de Prisma sur certains filtres JSON (`metadata.path`) et `groupBy` avec filtre relationnel est à confirmer par les tests d'intégration.
