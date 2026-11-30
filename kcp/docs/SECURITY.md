# SECURITY

Politique et **état réel** des contrôles. Aucune affirmation de conformité ou de certification n'est faite.
✅ = exécuté dans le sandbox · 📝 = écrit, à vérifier (tests d'intégration PostgreSQL non exécutés).

| Contrôle | Implémentation | Statut |
| --- | --- | --- |
| Hachage des mots de passe | scrypt (N=32768, r=8, p=1), sel aléatoire, comparaison à temps constant, `dummyVerify` contre l'énumération par le temps | ✅ testé (unitaire) |
| Politique de mot de passe | 12 caractères min., lettres + chiffres (Zod, côté serveur) | ✅ schéma testé indirectement ; 📝 via API |
| Sessions serveur | jeton aléatoire 256 bits, **haché** (SHA-256) en base, cookie `HttpOnly`, `SameSite=Lax`, `Secure` en production (démarrage refusé sinon) | 📝 |
| Rotation / révocation | nouvelle session à chaque connexion ; révocation à la déconnexion, au changement et à la réinitialisation du mot de passe | 📝 |
| CSRF | jeton signé HMAC en double soumission (cookie + `X-CSRF-Token`) + liste blanche d'`Origin` sur toute requête non sûre | ✅ jetons testés ; 📝 middleware |
| Force brute | limitation par IP (désactivable en test) + verrouillage 15 min après 5 échecs ; réponse identique pour compte inconnu/mauvais mot de passe | 📝 |
| Isolation multi-tenant | tenant lu **uniquement** dans l'URL, adhésion active obligatoire sinon 404 ; `organizationId` dans chaque requête ; identifiants hors tenant → 404 | 📝 (8 tests d'isolation écrits) |
| Autorisation | matrice unique `packages/shared/src/permissions.ts` + règles contextuelles de transmission ; le serveur décide, l'interface reçoit des « actions autorisées » calculées par le serveur | ✅ règles testées ; 📝 HTTP |
| Séparation des tâches | on ne peut pas valider sa propre soumission | ✅ testé |
| Uploads | liste blanche d'extensions, signature binaire (PDF/PNG/JPEG/ZIP-Office/texte), taille, MIME client ignoré, nom nettoyé, clé de stockage aléatoire hors racine web, quota de plan | ✅ règles testées ; 📝 endpoint |
| Téléchargements | uniquement via endpoint authentifié ; mêmes règles de lecture que la ressource ; `Content-Disposition: attachment`, `nosniff`, `no-store` | 📝 |
| Stockage | `LocalStorage` : clé validée par expression régulière, chemin résolu sous la racine, écriture exclusive | ✅ testé (traversée de chemin) |
| Journal d'audit | table append-only + déclencheurs PostgreSQL interdisant UPDATE/DELETE (ActivityLog, HandoverItemEvent, Comment, KnowledgeEntryRevision) | 📝 (migration non appliquée) |
| Injection SQL | Prisma paramétré ; un seul SQL brut : nettoyage `TRUNCATE` des tests | 📝 |
| XSS | contenu saisi stocké en texte brut et rendu par React (échappement) ; `helmet` | 📝 |
| Secrets | `.env` ignoré par Git ; validation d'environnement ; refus des secrets d'exemple en production | ✅ (tests env écrits, 📝 exécution) |
| Secrets dans les fiches | détection heuristique + avertissement (non bloquant) | ✅ testé |
| Redirections | redirection post-connexion limitée aux chemins relatifs du site | 📝 |

## Constats de l'audit de code (relecture, sans exécution)
1. **Défaut corrigé** : `LocalStorage.get` levait de façon synchrone (détecté par test).
2. **Énumération de comptes à l'inscription** : `POST /auth/register` répond 409 si l'e-mail existe (compromis assumé ; connexion et réinitialisation sont uniformes).
3. **Limitation de débit en mémoire** (par processus) : à remplacer par un magasin partagé derrière plusieurs instances.
4. **Journal d'activité** : protégé par déclencheurs ; un administrateur de base de données reste capable de les désactiver (hors périmètre applicatif).
5. **RLS PostgreSQL** non activé (différé) ; l'isolation repose sur le code et les tests.
6. **Pas de scan antivirus** des fichiers (signature et liste blanche seulement).
7. **Notifications e-mail** non implémentées (invitation et réinitialisation seulement).
8. **Rôle PostgreSQL** : utiliser en production un rôle d'exécution non superuser, distinct du rôle de migration.

## Tests d'isolation prévus (écrits, à exécuter)
Deux organisations A/B ; pour connaissances, pièces jointes, commentaires, notifications, transmissions, éléments, rapports,
historique, journal d'audit, membres, invitations : lecture, écriture, suppression, téléchargement, substitution de `:orgId`,
identifiants devinés, participants/catégories étrangers, membre suspendu, administrateur de plateforme.
