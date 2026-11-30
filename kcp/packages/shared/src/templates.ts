import type { OrgType } from './enums.js';

export interface TemplateItemDef {
  title: string;
  description: string;
  category: string;
  isMandatory: boolean;
}

export interface TemplateDef {
  key: string;
  name: string;
  description: string;
  orgType: OrgType;
  categories: string[];
  items: TemplateItemDef[];
}

const item = (
  category: string,
  title: string,
  description: string,
  isMandatory = true,
): TemplateItemDef => ({ category, title, description, isMandatory });

/** Generic knowledge categories offered to every organization. */
export const BASE_KNOWLEDGE_CATEGORIES = [
  'Procédures',
  'Projets',
  'Contacts',
  'Outils',
  'Tâches récurrentes',
  'Documents',
  'Leçons apprises',
];

const ASSOCIATION_CATEGORIES = [
  'Administration et gouvernance',
  'Événements et activités',
  'Partenariats et sponsors',
  'Finances et budget',
  'Communication et réseaux sociaux',
  'Adhésions et responsabilités',
  'Projets en cours et calendrier annuel',
];

const COMPANY_CATEGORIES = [
  'Responsabilités du poste',
  'Procédures métier',
  'Projets en cours',
  'Outils et technologies',
  'Contacts professionnels',
  'Incidents connus et problèmes récurrents',
  'Rapports et documentation opérationnelle',
];

export const DEFAULT_TEMPLATES: TemplateDef[] = [
  {
    key: 'association-passation-bureau',
    name: 'Passation de bureau — association / club',
    description: 'Transmission des responsabilités entre un bureau sortant et un bureau entrant.',
    orgType: 'ASSOCIATION',
    categories: ASSOCIATION_CATEGORIES,
    items: [
      item('Administration et gouvernance', 'Statuts, règlement intérieur et documents officiels', 'Où se trouvent les statuts, procès-verbaux, récépissés et autorisations de l’établissement.'),
      item('Administration et gouvernance', 'Accès administratifs et boîtes partagées', 'Liste des comptes de l’association et des personnes à contacter pour les récupérer (sans mots de passe).'),
      item('Événements et activités', 'Procédure d’organisation d’un événement type', 'Étapes, délais, autorisations nécessaires et retours d’expérience.'),
      item('Événements et activités', 'Calendrier des événements récurrents', 'Événements annuels, dates habituelles, lieux et prestataires.', false),
      item('Partenariats et sponsors', 'Partenaires et sponsors actuels', 'Contacts, conditions, contreparties promises et échéances.'),
      item('Finances et budget', 'Processus budgétaire et suivi des dépenses', 'Budget en cours, justificatifs, validation des dépenses, relation avec l’administration.'),
      item('Communication et réseaux sociaux', 'Gestion de la communication', 'Charte, comptes, calendrier éditorial, personnes habilitées.', false),
      item('Adhésions et responsabilités', 'Organisation du bureau et passation des rôles', 'Rôles, responsabilités et membres actifs par commission.'),
      item('Projets en cours et calendrier annuel', 'Projets en cours et prochaines échéances', 'État d’avancement, prochaines étapes et risques connus.'),
    ],
  },
  {
    key: 'pme-transfert-poste',
    name: 'Transfert de poste — PME / startup',
    description: 'Transmission des responsabilités, procédures et contexte projet lors d’un départ ou changement de poste.',
    orgType: 'COMPANY',
    categories: COMPANY_CATEGORIES,
    items: [
      item('Responsabilités du poste', 'Périmètre et responsabilités du poste', 'Missions quotidiennes, décisions déléguées, interlocuteurs internes.'),
      item('Procédures métier', 'Procédures opérationnelles clés', 'Déploiement, sauvegardes, support, facturation ou toute procédure critique du poste.'),
      item('Projets en cours', 'État des projets en cours', 'Objectifs, avancement, dette technique, prochaines échéances et engagements clients.'),
      item('Outils et technologies', 'Outils, environnements et accès', 'Inventaire des outils et environnements, qui détient les accès (sans mots de passe).'),
      item('Contacts professionnels', 'Contacts clients, prestataires et partenaires', 'Qui contacter, pour quoi, historique de la relation.'),
      item('Incidents connus et problèmes récurrents', 'Incidents connus et contournements', 'Problèmes récurrents, causes connues, solutions temporaires.'),
      item('Rapports et documentation opérationnelle', 'Rapports et documentation à jour', 'Emplacement et état de la documentation technique et des rapports périodiques.', false),
    ],
  },
];

export function categoriesForOrgType(orgType: OrgType): string[] {
  const specific = orgType === 'ASSOCIATION' ? ASSOCIATION_CATEGORIES : COMPANY_CATEGORIES;
  return [...BASE_KNOWLEDGE_CATEGORIES, ...specific];
}
