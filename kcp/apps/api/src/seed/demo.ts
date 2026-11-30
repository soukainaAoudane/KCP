import type { PrismaClient } from '@prisma/client';
import type { TenantInfo } from '../lib/context.js';
import { hashPassword } from '../lib/password.js';
import { loadTenant } from '../middleware/tenant.js';
import { completeHandover, createHandover, startHandover, submitHandoverForReview } from '../modules/handovers.js';
import { createItem, transitionItem, updateItem } from '../modules/items.js';
import { createOrganization } from '../modules/orgs.js';

/** Local demo credentials: FICTIONAL people, never use this password anywhere real. */
export const DEMO_PASSWORD = 'Demo-KCP-2026!';
export const DEMO_ACCOUNTS = [
  { email: 'yassine.elamrani@demo.kcp.local', name: 'Yassine El Amrani', note: 'Club — président sortant (admin, transmetteur)' },
  { email: 'salma.bennani@demo.kcp.local', name: 'Salma Bennani', note: 'Club — présidente entrante (successeur)' },
  { email: 'karim.alaoui@demo.kcp.local', name: 'Pr. Karim Alaoui', note: 'Club — encadrant (manager, superviseur)' },
  { email: 'nadia.cherkaoui@demo.kcp.local', name: 'Nadia Cherkaoui', note: 'PME — directrice (admin, superviseure)' },
  { email: 'mehdi.lahlou@demo.kcp.local', name: 'Mehdi Lahlou', note: 'PME — développeur sortant (transmetteur)' },
  { email: 'imane.fassi@demo.kcp.local', name: 'Imane Fassi', note: 'PME — développeuse entrante (successeur)' },
  { email: 'hamza.idrissi@demo.kcp.local', name: 'Hamza Idrissi', note: 'PME — collaborateur (lecture seule, non participant)' },
  { email: 'platform.demo@demo.kcp.local', name: 'Admin plateforme (démo)', note: 'Administrateur de plateforme (aucun accès aux données des organisations)' },
];

const DAY = 86_400_000;
const days = (n: number): Date => new Date(Date.now() + n * DAY);

export async function seedDemo(db: PrismaClient): Promise<{ skipped: boolean }> {
  if (await db.user.findUnique({ where: { email: DEMO_ACCOUNTS[0]!.email } })) return { skipped: true };

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const ids = new Map<string, string>();
  for (const account of DEMO_ACCOUNTS) {
    const user = await db.user.create({
      data: { email: account.email, name: account.name, passwordHash, isPlatformAdmin: account.email.startsWith('platform.') },
    });
    ids.set(account.email.split('.')[0]!, user.id);
  }
  const id = (key: string): string => ids.get(key)!;
  const tenant = async (userId: string, orgId: string): Promise<TenantInfo> => {
    const t = await loadTenant(userId, orgId);
    if (!t) throw new Error('Tenant introuvable pendant le seed');
    return t;
  };
  const template = async (key: string): Promise<string> => {
    const row = await db.handoverTemplate.findFirst({ where: { organizationId: null, key } });
    if (!row) throw new Error(`Modèle « ${key} » absent : exécutez « npm run db:reference ».`);
    return row.id;
  };
  const category = async (orgId: string, name: string): Promise<string> => {
    const row = await db.knowledgeCategory.findFirstOrThrow({ where: { organizationId: orgId, name } });
    return row.id;
  };

  /* ===================== 1. Club universitaire (ASSOCIATION) ===================== */
  const club = await createOrganization(id('yassine'), { name: 'Club Technologie Atlas (démo)', type: 'ASSOCIATION' });
  await db.membership.createMany({
    data: [
      { userId: id('salma'), organizationId: club.id, roles: ['SUCCESSOR'] },
      { userId: id('karim'), organizationId: club.id, roles: ['MANAGER'] },
    ],
  });
  const clubKnowledge = [
    ['Statuts et règlement intérieur', 'Administration et gouvernance', 'HIGH', 'Les statuts validés par la faculté sont archivés dans le dossier partagé « Administratif ». Le règlement intérieur est révisé chaque rentrée.'],
    ['Checklist d’organisation d’un hackathon', 'Événements et activités', 'HIGH', 'Réserver la salle 6 semaines avant, demander l’autorisation au vice-doyen, prévoir restauration et jury, ouvrir les inscriptions 4 semaines avant.'],
    ['Contacts partenaires (fictifs)', 'Partenariats et sponsors', 'MEDIUM', 'Atlas Cloud (sponsor principal) : contact commercial Sara Ouazzani. Imprimerie Al Amal : devis annuel en septembre.'],
    ['Calendrier annuel du club', 'Projets en cours et calendrier annuel', 'MEDIUM', 'Septembre : journée d’accueil. Novembre : hackathon. Février : forum entreprises. Mai : assemblée générale.'],
  ] as const;
  for (const [title, cat, priority, description] of clubKnowledge) {
    await db.knowledgeEntry.create({
      data: {
        organizationId: club.id, categoryId: await category(club.id, cat), title, description, priority,
        ownerId: id('yassine'), createdById: id('yassine'), tags: ['démo', 'club'],
      },
    });
  }
  const tY = await tenant(id('yassine'), club.id);
  const tS = await tenant(id('salma'), club.id);
  const h1 = await createHandover(tY, id('yassine'), {
    title: 'Passation de la présidence — bureau 2026-2027',
    description: 'Transmission des responsabilités entre le président sortant et la présidente entrante (données de démonstration fictives).',
    reason: 'COMMITTEE_RENEWAL', priority: 'HIGH', startDate: days(-21), deadline: days(7),
    templateId: await template('association-passation-bureau'),
    transmitterIds: [id('yassine')], successorIds: [id('salma')], supervisorIds: [id('karim')],
  });
  await startHandover(tY, id('yassine'), h1.id);
  const items1 = await db.handoverItem.findMany({ where: { handoverId: h1.id }, orderBy: { position: 'asc' } });
  const hackathonEntry = await db.knowledgeEntry.findFirstOrThrow({ where: { organizationId: club.id, title: { startsWith: 'Checklist' } } });
  const contents1: Record<number, string> = {
    0: 'Statuts, PV de l’assemblée générale et récépissé de déclaration sont dans le dossier « Administratif ». Le cachet est détenu par le secrétaire général.',
    1: 'Comptes partagés : boîte e-mail du club et page Instagram. Les accès sont remis en main propre par le secrétaire général (aucun mot de passe consigné ici).',
    2: 'Voir la fiche de connaissance liée : étapes, délais d’autorisation et prestataires habituels du hackathon annuel.',
    3: 'Événements récurrents : journée d’accueil (septembre), hackathon (novembre), forum entreprises (février).',
    4: 'Partenaires actuels : Atlas Cloud (sponsor principal) et l’imprimerie Al Amal. Contreparties promises : logo sur les affiches et stand lors du forum.',
    5: 'Budget annuel : 25 000 MAD. Toute dépense supérieure à 1 500 MAD nécessite la validation de l’encadrant. Justificatifs conservés par le trésorier.',
    6: 'Communication : charte graphique, calendrier éditorial mensuel et validation des publications par le responsable communication.',
    7: 'Organisation du bureau : 7 membres, 4 commissions (événements, partenariats, communication, technique). Fiches de poste dans le dossier « Bureau ».',
    8: 'Projets en cours : plateforme d’inscription au hackathon (80 %) et cycle de formations Git (planifié en décembre).',
  };
  for (const [index, item] of items1.entries()) {
    await updateItem(tY, id('yassine'), item.id, {
      content: contents1[index] ?? 'Contenu transmis.',
      ...(index === 2 ? { knowledgeEntryId: hackathonEntry.id } : {}),
    });
    if (index % 2 === 0) await transitionItem(tY, id('yassine'), item.id, { to: 'IN_PROGRESS' });
    await transitionItem(tY, id('yassine'), item.id, { to: 'SUBMITTED' });
  }
  // Clarification loop on the sponsors item (real workflow, performed through the services).
  const sponsors = items1[4]!;
  await transitionItem(tS, id('salma'), sponsors.id, {
    to: 'NEEDS_CLARIFICATION', comment: 'Quelles sont les dates de renouvellement des conventions de sponsoring ?',
  });
  await updateItem(tY, id('yassine'), sponsors.id, {
    content: `${contents1[4]} Renouvellement : convention Atlas Cloud en janvier, imprimerie Al Amal en septembre.`,
  });
  await transitionItem(tY, id('yassine'), sponsors.id, { to: 'SUBMITTED', comment: 'Dates de renouvellement ajoutées dans le contenu transmis.' });
  await submitHandoverForReview(tY, id('yassine'), h1.id);
  for (const item of items1) await transitionItem(tS, id('salma'), item.id, { to: 'VALIDATED' });
  await completeHandover(tY, id('yassine'), h1.id);

  /* ===================== 2. PME marocaine (COMPANY) ===================== */
  const sme = await createOrganization(id('nadia'), { name: 'Atlas Digital Solutions (démo)', type: 'COMPANY' });
  await db.membership.createMany({
    data: [
      { userId: id('mehdi'), organizationId: sme.id, roles: ['TRANSMITTER'] },
      { userId: id('imane'), organizationId: sme.id, roles: ['SUCCESSOR'] },
      { userId: id('hamza'), organizationId: sme.id, roles: ['COLLABORATOR'] },
    ],
  });
  const smeKnowledge = [
    ['Architecture du portail clients', 'Projets', 'HIGH', 'Application React + API Node.js + PostgreSQL, déployée sur un VPS via Docker. Les sauvegardes quotidiennes sont stockées sur un second serveur.', 'ORGANIZATION'],
    ['Procédure de déploiement en production', 'Procédures', 'CRITICAL', '1) Merge sur main. 2) Pipeline CI : tests puis build. 3) Déploiement manuel validé par le responsable technique. 4) Vérification de la santé du service.', 'ORGANIZATION'],
    ['Contacts hébergeur et prestataires (fictifs)', 'Contacts', 'MEDIUM', 'Support hébergeur : portail de tickets (délai de réponse 4 h). Prestataire design : Studio Zellige.', 'RESTRICTED'],
  ] as const;
  for (const [title, cat, priority, description, visibility] of smeKnowledge) {
    await db.knowledgeEntry.create({
      data: {
        organizationId: sme.id, categoryId: await category(sme.id, cat), title, description, priority, visibility,
        ownerId: id('mehdi'), createdById: id('mehdi'), tags: ['démo', 'pme'],
      },
    });
  }
  const tN = await tenant(id('nadia'), sme.id);
  const tM = await tenant(id('mehdi'), sme.id);
  const tI = await tenant(id('imane'), sme.id);
  const h2 = await createHandover(tN, id('nadia'), {
    title: 'Transfert du projet « Portail clients » — départ de Mehdi Lahlou',
    description: 'Transfert des responsabilités et du contexte technique du développeur sortant vers sa successeure (données de démonstration fictives).',
    reason: 'EMPLOYEE_DEPARTURE', priority: 'HIGH', startDate: days(-10), deadline: days(12),
    templateId: await template('pme-transfert-poste'),
    transmitterIds: [id('mehdi')], successorIds: [id('imane')], supervisorIds: [id('nadia')],
  });
  await createItem(tN, id('nadia'), h2.id, {
    title: 'Accès au dépôt Git et au pipeline CI', category: 'Outils et technologies', isMandatory: true,
    assigneeId: id('mehdi'), dueDate: days(-2),
    description: 'Qui administre le dépôt et le pipeline, comment demander les droits (sans mots de passe).',
  });
  await startHandover(tN, id('nadia'), h2.id);
  const items2 = await db.handoverItem.findMany({ where: { handoverId: h2.id }, orderBy: { position: 'asc' } });
  const text2 = [
    'Responsable du portail clients : évolutions, corrections et support de niveau 2. Décisions déléguées : mises en production hors périmètre contractuel.',
    'Procédures : déploiement hebdomadaire le jeudi, sauvegarde quotidienne à 2 h, restauration testée chaque trimestre.',
    'Projets : migration vers la v2 du module de facturation (60 %), dette technique sur la gestion des droits.',
    'Outils : dépôt Git, pipeline CI, serveur de préproduction, outil de tickets. Les accès sont délégués par la directrice.',
    'Contacts : client pilote (responsable informatique), hébergeur (portail de tickets), prestataire design.',
    'Incident récurrent : timeouts sur l’export PDF les fins de mois (contournement : relancer le service de rendu).',
    'Rapports mensuels d’activité : modèle dans le dossier « Rapports ».',
  ];
  const byIndex = (i: number) => items2[i]!.id;
  for (const i of [0, 1, 2, 3]) {
    await updateItem(tM, id('mehdi'), byIndex(i), { content: text2[i]! });
    await transitionItem(tM, id('mehdi'), byIndex(i), { to: 'SUBMITTED' });
  }
  await transitionItem(tI, id('imane'), byIndex(0), { to: 'VALIDATED' });
  await transitionItem(tI, id('imane'), byIndex(1), { to: 'VALIDATED' });
  // item 2: submitted, waiting for review. item 3: clarification requested, waiting for an answer.
  await transitionItem(tI, id('imane'), byIndex(3), {
    to: 'NEEDS_CLARIFICATION', comment: 'Quel est le processus pour obtenir les droits d’administration sur le dépôt ?',
  });
  // item 4: in progress with partial content, due soon.
  await updateItem(tM, id('mehdi'), byIndex(4), { content: text2[4]! });
  await updateItem(tN, id('nadia'), byIndex(4), { dueDate: days(3) });
  await transitionItem(tM, id('mehdi'), byIndex(4), { to: 'IN_PROGRESS' });
  // item 5: blocked with a reason.
  await transitionItem(tM, id('mehdi'), byIndex(5), { to: 'IN_PROGRESS' });
  await transitionItem(tM, id('mehdi'), byIndex(5), {
    to: 'BLOCKED', blockedReason: 'En attente de l’export des tickets du support.',
  });
  // item 6 (optional) untouched; the extra Git item stays "to transmit" and is overdue.
  await updateItem(tN, id('nadia'), byIndex(6), { dueDate: days(10) });
  return { skipped: false };
}
