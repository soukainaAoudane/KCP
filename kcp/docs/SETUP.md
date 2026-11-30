# SETUP — Windows 11 (PowerShell) avec PostgreSQL 18 local

> Ces commandes n'ont **pas** pu être exécutées par l'auteur du code (sandbox sans réseau ni PostgreSQL).
> Consignez vos résultats dans `IMPLEMENTATION_STATUS.md` (journal de vérification).

## 1. Prérequis
```powershell
node -v      # >= 20.11 (22 LTS recommandé)
npm -v
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" --version   # adapter le chemin si besoin
```

## 2. Dépendances
```powershell
cd kcp
npm install        # installe aussi Prisma et exécute « prisma generate » (postinstall de @kcp/api)
npm run format     # une fois : normalise le formatage des fichiers écrits à la main
```

## 3. Rôle et bases PostgreSQL
```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -h localhost
```
```sql
CREATE ROLE kcp LOGIN PASSWORD 'mot_de_passe_long_et_unique' CREATEDB;
CREATE DATABASE kcp_dev  OWNER kcp;
CREATE DATABASE kcp_test OWNER kcp;
\q
```
`CREATEDB` est requis par `prisma migrate dev` (base « shadow »). Alternative Docker : `docker compose up -d db`
(port **5433**, bases `kcp_dev` et `kcp_test` ; voir `docker-compose.yml`).

## 4. Environnement
```powershell
Copy-Item apps\api\.env.example apps\api\.env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # → SESSION_SECRET
```
Éditez `apps\api\.env` : `DATABASE_URL`, `TEST_DATABASE_URL` (**base différente**, son nom doit contenir « test »),
`SESSION_SECRET`. Encodez en URL les caractères spéciaux du mot de passe (`@ : / # ? %`).

## 5. Base de données
```powershell
npm run db:check      # test de connexion
npm run db:deploy     # applique les migrations (2 migrations : init + gardes d'audit append-only)
npm run db:seed       # données de référence (plans, modèles) + 2 organisations de DÉMONSTRATION fictives
```
Si `prisma migrate dev` signale une dérive (les migrations ont été générées hors ligne à partir du schéma), exécutez
`npx prisma migrate dev --name reconcile -w @kcp/api` sur la base de développement vide, ou `npm run db:reset`.

## 6. Vérifications
```powershell
npm run lint
npm run typecheck
npm test            # unitaires + intégration (les tests PostgreSQL utilisent TEST_DATABASE_URL)
npm run build
# ou tout enchaîner :
npm run verify
```
Sans `TEST_DATABASE_URL`, les 50 tests d'intégration PostgreSQL sont **ignorés** (message d'avertissement).

## 7. Lancer
```powershell
npm run dev       # API http://localhost:4000 · Web http://localhost:5173
```
Comptes de démonstration LOCAUX (fictifs), mot de passe commun **`Demo-KCP-2026!`** :

| E-mail | Rôle dans la démo |
| --- | --- |
| `yassine.elamrani@demo.kcp.local` | Club — président sortant (admin, transmetteur) |
| `salma.bennani@demo.kcp.local` | Club — présidente entrante (successeur) |
| `karim.alaoui@demo.kcp.local` | Club — encadrant (manager, superviseur) |
| `nadia.cherkaoui@demo.kcp.local` | PME — directrice (admin, superviseure) |
| `mehdi.lahlou@demo.kcp.local` | PME — développeur sortant (transmetteur) |
| `imane.fassi@demo.kcp.local` | PME — développeuse entrante (successeur) |
| `hamza.idrissi@demo.kcp.local` | PME — collaborateur (non participant : ne voit pas la transmission) |
| `platform.demo@demo.kcp.local` | Administrateur de plateforme (aucun accès aux données des organisations) |

Le seed refuse de s'exécuter si `NODE_ENV=production`.

## E-mails
Sans fournisseur configuré (`MAIL_DRIVER=console`), les liens d'invitation et de réinitialisation s'affichent dans la console
de l'API ; l'écran « Inviter un membre » affiche aussi le lien à copier. Pour SMTP : `MAIL_DRIVER=smtp` + `SMTP_*`.
Seuls les e-mails d'invitation et de réinitialisation sont implémentés ; les autres notifications sont dans l'application.

## Dépannage
| Symptôme | Piste |
| --- | --- |
| `REFERENCE_DATA_MISSING` | `npm run db:reference` (plans et modèles) |
| `Configuration invalide` au démarrage | Lire les variables listées ; `SESSION_SECRET` ≥ 32 caractères |
| `prisma generate` échoue à l'installation | Vérifier `apps/api/prisma/schema.prisma` ; relancer `npm run db:generate -w @kcp/api` |
| Erreur de types sur `@kcp/shared` | `npm run build:shared` |
| 403 `CSRF_INVALID` en appel manuel | Appeler `GET /api/v1/auth/csrf` puis envoyer `X-CSRF-Token` + cookie |
