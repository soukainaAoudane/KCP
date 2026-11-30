/**
 * French UI vocabulary. Enum labels are centralised here so that English/Arabic dictionaries can be
 * added later (a react-i18next layer is planned; see docs/ARCHITECTURE.md).
 */
export const orgTypeLabel: Record<string, string> = {
  ASSOCIATION: 'Association / club universitaire',
  COMPANY: 'PME / startup',
};
export const roleLabel: Record<string, string> = {
  ORG_ADMIN: 'Administrateur',
  MANAGER: 'Responsable de transmission',
  TRANSMITTER: 'Transmetteur',
  SUCCESSOR: 'Successeur',
  COLLABORATOR: 'Collaborateur',
};
export const participantRoleLabel: Record<string, string> = {
  TRANSMITTER: 'Transmetteur', SUCCESSOR: 'Successeur', SUPERVISOR: 'Superviseur',
};
export const reasonLabel: Record<string, string> = {
  EMPLOYEE_DEPARTURE: 'Départ d’un employé',
  ROLE_CHANGE: 'Changement de poste',
  PROJECT_COMPLETION: 'Fin de projet',
  COMMITTEE_RENEWAL: 'Renouvellement du bureau',
  TEMPORARY_ABSENCE: 'Absence temporaire',
  OTHER: 'Autre',
};
export const handoverStatusLabel: Record<string, string> = {
  DRAFT: 'Brouillon', IN_PROGRESS: 'En cours', PENDING_REVIEW: 'En revue finale', COMPLETED: 'Terminée', CANCELLED: 'Annulée',
};
export const itemStatusLabel: Record<string, string> = {
  TO_TRANSMIT: 'À transmettre', IN_PROGRESS: 'En cours', SUBMITTED: 'Soumis',
  NEEDS_CLARIFICATION: 'Clarification demandée', VALIDATED: 'Validé', BLOCKED: 'Bloqué',
};
export const transitionActionLabel: Record<string, string> = {
  IN_PROGRESS: 'Démarrer / reprendre', SUBMITTED: 'Soumettre au successeur', VALIDATED: 'Valider la réception',
  NEEDS_CLARIFICATION: 'Demander une clarification', BLOCKED: 'Signaler un blocage',
};
export const priorityLabel: Record<string, string> = { LOW: 'Basse', MEDIUM: 'Moyenne', HIGH: 'Haute', CRITICAL: 'Critique' };
export const visibilityLabel: Record<string, string> = {
  ORGANIZATION: 'Toute l’organisation', HANDOVER_ONLY: 'Participants de la transmission', RESTRICTED: 'Restreinte (propriétaire et responsables)',
};
export const commentKindLabel: Record<string, string> = {
  COMMENT: 'Commentaire', CLARIFICATION_REQUEST: 'Demande de clarification', RESPONSE: 'Réponse',
};
export const auditActionLabel: Record<string, string> = {
  'org.created': 'Organisation créée', 'org.updated': 'Organisation modifiée',
  'member.updated': 'Membre modifié', 'member.removed': 'Membre retiré',
  'invitation.created': 'Invitation envoyée', 'invitation.accepted': 'Invitation acceptée', 'invitation.revoked': 'Invitation révoquée',
  'knowledge.created': 'Fiche créée', 'knowledge.updated': 'Fiche modifiée', 'knowledge.archived': 'Fiche archivée', 'knowledge.restored': 'Fiche restaurée',
  'category.created': 'Catégorie créée', 'category.updated': 'Catégorie modifiée',
  'handover.created': 'Transmission créée', 'handover.updated': 'Transmission modifiée', 'handover.started': 'Transmission démarrée',
  'handover.submitted_for_review': 'Revue finale demandée', 'handover.reopened': 'Transmission rouverte',
  'handover.completed': 'Transmission clôturée', 'handover.cancelled': 'Transmission annulée',
  'handover.participant_added': 'Participant ajouté', 'handover.participant_removed': 'Participant retiré',
  'item.created': 'Élément créé', 'item.updated': 'Élément modifié', 'item.deleted': 'Élément supprimé',
  'item.started': 'Élément démarré', 'item.submitted': 'Élément soumis', 'item.resubmitted': 'Élément resoumis',
  'item.clarification_requested': 'Clarification demandée', 'item.validated': 'Élément validé',
  'item.blocked': 'Élément bloqué', 'item.unblocked': 'Élément débloqué', 'comment.added': 'Commentaire ajouté',
  'attachment.uploaded': 'Fichier ajouté', 'attachment.deleted': 'Fichier supprimé',
  'template.created': 'Modèle créé', 'report.generated': 'Rapport généré', 'plan.changed': 'Plan modifié',
};
export const planFeatureLabel: Record<string, string> = {
  reports: 'Rapports de transmission', customTemplates: 'Modèles personnalisés', auditExport: 'Export du journal d’audit',
};
