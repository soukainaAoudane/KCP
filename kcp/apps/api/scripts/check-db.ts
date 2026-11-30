/**
 * Verifies the PostgreSQL connection configured in apps/api/.env.
 * Usage: npm run db:check   (from the repository root)
 * Never prints the password.
 */
import 'dotenv/config';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL est absente. Copiez apps/api/.env.example vers apps/api/.env.');
  process.exit(1);
}

function describeTarget(connectionString: string): string {
  try {
    const parsed = new URL(connectionString);
    return `${parsed.username}@${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}`;
  } catch {
    return '(URL illisible)';
  }
}

interface DbInfo {
  version: string;
  db: string;
  usr: string;
  is_super: boolean;
  can_create_db: boolean;
}

const client = new pg.Client({ connectionString: url });
try {
  await client.connect();
  const { rows } = await client.query<DbInfo>(`
    select version() as version,
           current_database() as db,
           current_user as usr,
           r.rolsuper as is_super,
           r.rolcreatedb as can_create_db
    from pg_roles r
    where r.rolname = current_user
  `);
  const info = rows[0];
  console.log(`Connexion réussie : ${describeTarget(url)}`);
  if (info) {
    console.log(`  Serveur        : ${info.version}`);
    console.log(`  Base / rôle    : ${info.db} / ${info.usr}`);
    console.log(`  Superuser      : ${info.is_super}`);
    console.log(`  CREATEDB       : ${info.can_create_db}`);
    if (!info.can_create_db) {
      console.warn(
        '  ATTENTION : le rôle n’a pas CREATEDB ; Prisma Migrate en aura besoin (base shadow) en Phase 1.',
      );
    }
    if (info.is_super) {
      console.warn(
        '  ATTENTION : rôle superuser. Acceptable en développement, mais un superuser contourne le RLS ; ne pas l’utiliser en production.',
      );
    }
  }
} catch (err) {
  console.error(`Échec de connexion à ${describeTarget(url)}`);
  console.error(`  ${err instanceof Error ? err.message : String(err)}`);
  console.error('  Vérifiez : service PostgreSQL démarré, port, nom de base, rôle, mot de passe.');
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
