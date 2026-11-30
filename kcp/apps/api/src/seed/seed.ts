import 'dotenv/config';
import { prisma } from '../lib/prisma.js';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seedDemo } from './demo.js';
import { ensureReferenceData } from './reference.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refus : les données de démonstration ne doivent jamais être créées en production.');
  process.exit(1);
}

try {
  await ensureReferenceData(prisma);
  const { skipped } = await seedDemo(prisma);
  console.log(
    skipped
      ? 'Les données de démonstration existent déjà : rien à faire (« npm run db:reset » pour repartir de zéro).'
      : 'Données de démonstration (FICTIVES) créées.',
  );
  console.log(`\nComptes de démonstration LOCAUX — mot de passe commun : ${DEMO_PASSWORD}`);
  for (const account of DEMO_ACCOUNTS) console.log(`  ${account.email.padEnd(36)} ${account.note}`);
} catch (err) {
  console.error('Échec du seed :', err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
