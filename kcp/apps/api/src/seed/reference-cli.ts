import 'dotenv/config';
import { prisma } from '../lib/prisma.js';
import { ensureReferenceData } from './reference.js';

const result = await ensureReferenceData(prisma);
console.log(`Données de référence prêtes : ${result.plans} plans, ${result.templates} modèle(s) créé(s).`);
await prisma.$disconnect();
