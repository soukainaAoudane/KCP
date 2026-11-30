# KCP — Knowledge Continuity Platform

Plateforme SaaS multi-organisation qui structure la **transmission des connaissances** lorsqu'un membre quitte une
organisation, change de rôle ou termine un projet. Un seul produit, deux segments configurés par modèles :
**clubs et associations universitaires** et **PME / startups marocaines**.

> **État : application complète écrite, vérification partielle.** Tout le code (API, base de données, frontend, tests,
> données de démonstration) est écrit. Le sandbox de développement n'avait ni réseau ni PostgreSQL : l'installation,
> les migrations, les tests d'intégration, le lint et le build de production **n'ont pas pu être exécutés** et sont à
> lancer sur votre machine. Voir [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) pour la liste exacte de ce qui a été
> exécuté (✅) et de ce qui ne l'a pas été (📝).

## Fonctionnalités
Comptes et sessions sécurisés · organisations multi-tenant, membres, invitations, rôles · bibliothèque de connaissances
(catégories, recherche, historique des versions, pièces jointes privées) · transmissions (modèles, participants multiples,
checklist, soumission, clarification, validation, exception justifiée, clôture) · tableaux de bord réels · notifications ·
journal d'audit append-only · rapport final imprimable · plans de démonstration · interface française responsive.

## Démarrage
```powershell
npm install
npm run format
Copy-Item apps\api\.env.example apps\api\.env      # puis renseigner DATABASE_URL, TEST_DATABASE_URL, SESSION_SECRET
npm run db:deploy
npm run db:seed
npm run verify
npm run dev
```
Procédure détaillée et comptes de démonstration : [docs/SETUP.md](docs/SETUP.md).

## Structure
```
apps/api/            API Express + Prisma (prisma/, src/{lib,middleware,modules,mail,storage,seed}, tests/)
apps/web/            SPA React (src/{auth,components,pages,lib,i18n})
packages/shared/     Enums, permissions, machine à états, schémas Zod, règles de fichiers (testés)
docs/                ARCHITECTURE, SECURITY, API, schema, SETUP, PRIVACY-MA, DECISIONS
```

## Documentation
[SETUP](docs/SETUP.md) · [ARCHITECTURE](docs/ARCHITECTURE.md) · [SECURITY](docs/SECURITY.md) · [API](docs/API.md) ·
[schéma](docs/schema.md) · [données personnelles (Maroc)](docs/PRIVACY-MA.md) · [décisions](docs/DECISIONS.md) ·
[statut](IMPLEMENTATION_STATUS.md)

Toutes les données de démonstration sont **fictives** et étiquetées. Les plans affichés sont des plans de démonstration : aucune facturation n'est active.
