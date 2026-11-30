import type { ReactNode } from 'react';
import { Badge, ItemStatusBadge, ProgressBar } from '../ui';

export function Icon({ d, className = 'h-5 w-5' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {d.split(' M').map((seg, i) => <path key={i} d={i === 0 ? seg : `M${seg}`} />)}
    </svg>
  );
}
export const ICONS = {
  book: 'M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z',
  send: 'M22 2 11 13 M22 2l-7 20-4-9-9-4z',
  check: 'M22 11.08V12a10 10 0 1 1-5.93-9.14 M22 4 12 14.01l-3-3',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15 M15 6v15',
  chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  search: 'M21 21l-4.3-4.3 M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
  lock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5 M12 7v5l4 2',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  close: 'M6 6l12 12 M18 6 6 18',
};

/** Fenêtre d’application stylisée : barre latérale marine comme dans l’appli réelle. */
export function AppFrame({ active, children }: { active: string; children: ReactNode }) {
  const nav = ['Tableau de bord', 'Transmissions', 'Connaissances', 'Rapports', 'Membres'];
  return (
    <div className="overflow-hidden rounded-xl bg-white text-left shadow-xl ring-1 ring-slate-900/10" role="img" aria-label="Aperçu illustratif de l’application KCP">
      <div className="flex items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-slate-300" /><span className="h-2.5 w-2.5 rounded-full bg-slate-300" /><span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-[10.5rem_1fr]">
        <div className="hidden bg-navy-900 py-4 text-sm sm:block">
          <div className="mb-3 flex items-center gap-2 px-4"><span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent-500 text-xs font-bold text-white">K</span><span className="font-semibold text-white">KCP</span></div>
          {nav.map((n) => <p key={n} className={`px-4 py-2 ${n === active ? 'bg-white/10 font-medium text-white' : 'text-slate-400'}`}>{n}</p>)}
        </div>
        <div className="min-w-0 p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}

const ITEMS: [string, string][] = [
  ['VALIDATED', 'Contacts sponsors et partenaires'],
  ['NEEDS_CLARIFICATION', 'Contrat du traiteur'],
  ['SUBMITTED', 'Budget des événements'],
  ['IN_PROGRESS', 'Accès aux réseaux sociaux'],
  ['TO_TRANSMIT', 'Calendrier annuel'],
];

export function HandoverMock({ compact = false }: { compact?: boolean }) {
  const done = ITEMS.filter(([s]) => s === 'VALIDATED').length;
  return (
    <AppFrame active="Transmissions">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="text-xs text-slate-500">Passation</p><p className="font-semibold text-navy-900">Bureau 2025 vers 2026</p></div>
        <Badge tone="blue">En cours</Badge>
      </div>
      <div className="mt-4"><ProgressBar percent={(done / ITEMS.length) * 100} label={`${done} sur ${ITEMS.length} éléments validés`} /></div>
      <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
        {ITEMS.slice(0, compact ? 4 : 5).map(([s, l]) => (
          <li key={l} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm text-slate-800"><span className="truncate">{l}</span><ItemStatusBadge status={s} /></li>
        ))}
      </ul>
      {!compact && <p className="mt-3 text-xs text-slate-500">Sortant : A. Bennani · Successeur : S. El Idrissi (exemple fictif)</p>}
    </AppFrame>
  );
}

export function KnowledgeMock() {
  const rows: [string, string, string, string][] = [
    ['Procédure d’organisation d’un événement', 'Événements', 'Toute l’organisation', 'v3'],
    ['Contacts sponsors', 'Partenariats', 'Bureau', 'v2'],
    ['Budget annuel et justificatifs', 'Finances', 'Bureau', 'v5'],
    ['Charte graphique et modèles', 'Communication', 'Toute l’organisation', 'v1'],
  ];
  return (
    <AppFrame active="Connaissances">
      <div className="flex items-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-500"><Icon d={ICONS.search} className="h-4 w-4" />Rechercher une fiche…</div>
      <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
        {['Toutes', 'Événements', 'Partenariats', 'Finances'].map((c, i) => <span key={c} className={`rounded-full px-2.5 py-1 ${i === 0 ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-700'}`}>{c}</span>)}
      </div>
      <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
        {rows.map(([t, c, v, ver]) => (
          <li key={t} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
            <span className="min-w-0"><span className="block truncate font-medium text-navy-900">{t}</span><span className="text-xs text-slate-500">{c} · {v}</span></span>
            <span className="flex shrink-0 items-center gap-1 text-xs text-slate-500"><Icon d={ICONS.history} className="h-3.5 w-3.5" />{ver}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><Icon d={ICONS.lock} className="h-3.5 w-3.5" />Pièces jointes privées · détection des secrets</p>
    </AppFrame>
  );
}

export function ReceiptMock() {
  return (
    <AppFrame active="Rapports">
      <p className="text-xs text-slate-500">Élément à valider</p>
      <p className="font-semibold text-navy-900">Contrat du traiteur</p>
      <div className="mt-3 space-y-2 text-sm">
        <p className="max-w-[88%] rounded-lg bg-slate-100 px-3 py-2 text-slate-700"><span className="block text-xs font-medium text-slate-500">Successeur</span>Il se renouvelle quand ?</p>
        <p className="ml-auto max-w-[88%] rounded-lg bg-accent-50 px-3 py-2 text-navy-900"><span className="block text-xs font-medium text-accent-700">Sortant</span>Chaque septembre. Devis en pièce jointe.</p>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-accent-600 px-3 py-1.5 text-sm font-medium text-white"><Icon d={ICONS.check} className="h-4 w-4" />Valider la réception</span>
        <Badge tone="green">Validé</Badge>
      </div>
      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
        <p className="font-medium text-navy-900">Rapport final</p>
        <p className="mt-1 text-xs text-slate-600">Éléments, échanges, validations et exceptions éventuelles, générés à la clôture.</p>
      </div>
    </AppFrame>
  );
}
