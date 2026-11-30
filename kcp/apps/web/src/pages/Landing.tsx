import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Logo } from '../components/layout/AppLayout';
import { HandoverMock, ICONS, Icon, KnowledgeMock, ReceiptMock } from '../components/landing/Mockups';
import AnimatedContent from '../components/react-bits/AnimatedContent';
import ScrollReveal from '../components/react-bits/ScrollReveal';
import SplitText from '../components/react-bits/SplitText';
import { buttonClass } from '../components/ui';
import { SmoothScroll } from '../lib/SmoothScroll';

const NAV: [string, string][] = [['Fonctionnalités', '#fonctionnalites'], ['Comment ça marche', '#fonctionnement'], ['À propos', '#a-propos']];

const FEATURES = [
  {
    id: 'connaissances', n: '01', label: 'Gestion des connaissances', icon: ICONS.book,
    title: 'Une bibliothèque claire pour ce que votre organisation sait déjà.',
    bullets: ['Fiches classées par catégorie, avec recherche, filtres et tri', 'Visibilité réglable fiche par fiche', 'Historique des versions', 'Pièces jointes privées : formats autorisés, taille et quota', 'Détection des secrets courants (mots de passe, clés)'],
    mock: <KnowledgeMock />,
  },
  {
    id: 'transmission', n: '02', label: 'Transmission des connaissances', icon: ICONS.send,
    title: 'Une passation structurée, de la liste de départ à la clôture.',
    bullets: ['Création à partir d’un modèle adapté (club ou PME)', 'Éléments avec responsable et échéance', 'Soumission, clarification et commentaires sur chaque élément', 'Revue finale, réouverture, clôture avec exception justifiée'],
    mock: <HandoverMock />,
  },
  {
    id: 'reception', n: '03', label: 'Confirmation de réception', icon: ICONS.check,
    title: 'Le successeur confirme, KCP en garde la trace.',
    bullets: ['Validation élément par élément par celui qui arrive', 'Journal des actions qui ne peut pas être modifié', 'Rapport final généré à partir des données réelles', 'Notifications avant les échéances'],
    mock: <ReceiptMock />,
    note: '« Validé » signifie que le successeur confirme avoir reçu et compris. KCP enregistre cette confirmation ; il ne prétend pas prouver la compréhension.',
  },
];

const STEPS = [
  [ICONS.map, 'Cartographier', 'Listez ce qui doit être transmis grâce à un modèle adapté à votre organisation.', 'Administrateur'],
  [ICONS.send, 'Transmettre', 'Le sortant renseigne chaque élément, joint ses documents et soumet.', 'Sortant'],
  [ICONS.chat, 'Clarifier', 'Le successeur pose ses questions ; le sortant répond, avec trace de chaque échange.', 'Sortant et successeur'],
  [ICONS.check, 'Valider et clôturer', 'Le successeur confirme la réception ; un rapport final est généré.', 'Successeur'],
];

function goTo(e: React.MouseEvent<HTMLAnchorElement>, href: string, close?: () => void) {
  const el = document.getElementById(href.slice(1));
  if (!el) return;
  e.preventDefault();
  close?.();
  el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function Nav() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const link = 'text-sm font-medium text-slate-600 transition-colors hover:text-navy-900';
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
        <Link to="/" aria-label="KCP, accueil"><Logo dark={false} /></Link>
        <nav aria-label="Navigation principale" className="hidden items-center gap-8 md:flex">
          {NAV.map(([l, h]) => <a key={h} href={h} onClick={(e) => goTo(e, h)} className={link}>{l}</a>)}
        </nav>
        <div className="hidden items-center gap-4 md:flex">
          {user ? <Link to="/app" className={buttonClass('primary', true)}>Ouvrir l’application</Link> : (
            <>
              <Link to="/connexion" className={link}>Connexion</Link>
              <Link to="/inscription" className={buttonClass('primary', true)}>Commencer</Link>
            </>
          )}
        </div>
        <button type="button" className="rounded-md p-2 text-navy-900 md:hidden" aria-expanded={open} aria-controls="menu-mobile" aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'} onClick={() => setOpen(!open)}>
          <Icon d={open ? ICONS.close : ICONS.menu} />
        </button>
      </div>
      {open && (
        <div id="menu-mobile" className="border-t border-slate-200 bg-white px-4 pb-4 md:hidden">
          {NAV.map(([l, h]) => <a key={h} href={h} onClick={(e) => goTo(e, h, () => setOpen(false))} className="block py-3 text-sm font-medium text-navy-900">{l}</a>)}
          <div className="mt-2 flex gap-3">
            {user ? <Link to="/app" className={buttonClass('primary')}>Ouvrir l’application</Link> : (
              <><Link to="/connexion" className={buttonClass('secondary')}>Connexion</Link><Link to="/inscription" className={buttonClass('primary')}>Commencer</Link></>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

function Hero() {
  return (
    <section className="bg-gradient-to-b from-accent-50 via-white to-white pt-16 sm:pt-24">
      <div className="mx-auto max-w-6xl px-4 text-center sm:px-6">
        <SplitText
          tag="h1" text="Quand quelqu’un part, que son savoir reste." splitType="words" effect="rise" mask trigger="load" textAlign="center"
          className="mx-auto max-w-4xl text-4xl font-bold leading-[1.08] tracking-tight text-navy-900 sm:text-6xl"
        />
        <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-slate-600">
          KCP structure la passation : ce qui doit être transmis, par qui, pour qui, avec validation et traçabilité. Pas un simple espace de stockage de documents.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link to="/inscription" className={`${buttonClass('primary')} !px-6 !py-3 !text-base`}>Créer mon organisation</Link>
          <a href="#fonctionnement" onClick={(e) => goTo(e, '#fonctionnement')} className={`${buttonClass('secondary')} !px-6 !py-3 !text-base`}>Voir comment ça marche</a>
        </div>
        <ul className="mt-8 flex flex-wrap items-center justify-center gap-2 text-sm text-slate-700">
          {FEATURES.map((f) => <li key={f.id} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 ring-1 ring-slate-200"><Icon d={f.icon} className="h-4 w-4 text-accent-600" />{f.label}</li>)}
        </ul>
      </div>
      <AnimatedContent distance={40} duration={0.9} delay={0.5} trigger="mount">
        <div className="relative mx-auto mt-14 max-w-5xl px-4 sm:px-6">
          <div className="rounded-2xl bg-gradient-to-b from-navy-700 to-navy-900 p-3 shadow-2xl sm:p-6">
            <HandoverMock />
          </div>
          <span className="motion-safe:animate-float absolute -left-1 top-16 hidden items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-medium text-navy-900 shadow-lg ring-1 ring-slate-200 md:inline-flex"><span className="h-2 w-2 rounded-full bg-amber-500" />Question posée au sortant</span>
          <span className="motion-safe:animate-float absolute -right-1 bottom-24 hidden items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-medium text-navy-900 shadow-lg ring-1 ring-slate-200 [animation-delay:2s] md:inline-flex"><span className="h-2 w-2 rounded-full bg-emerald-500" />Réception confirmée</span>
          <p className="mt-3 text-center text-xs text-slate-500">Aperçu illustratif, données fictives.</p>
        </div>
      </AnimatedContent>
    </section>
  );
}

function ProblemSolution() {
  const pains = ['Les contacts dorment dans une messagerie', 'Le budget vit dans un tableur', 'La méthode est dans la tête de quelqu’un'];
  const gains = ['Ce qui doit être transmis est listé et attribué', 'Chaque question et chaque réponse restent écrites', 'La réception est confirmée, puis tracée dans un rapport'];
  return (
    <section className="mx-auto max-w-6xl px-4 py-24 sm:px-6" aria-labelledby="pb">
      <ScrollReveal baseOpacity={0.15} enableBlur blurStrength={4} textClassName="!text-2xl !leading-snug font-semibold tracking-tight text-navy-900 sm:!text-4xl">
        Un bureau se renouvelle. Un responsable change de poste. Et la mémoire de l’organisation s’en va avec eux.
      </ScrollReveal>
      <h2 id="pb" className="sr-only">Le problème et la solution</h2>
      <AnimatedContent distance={30} duration={0.8} threshold={0.15} once>
        <div className="mt-12 grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8">
            <p className="text-sm font-semibold text-slate-500">Sans cadre</p>
            <ul className="mt-5 space-y-3">
              {pains.map((p) => <li key={p} className="flex gap-3 text-slate-700"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-slate-400" />{p}</li>)}
            </ul>
            <p className="mt-6 text-sm text-slate-500">Le successeur redécouvre tout, souvent au pire moment.</p>
          </div>
          <div className="rounded-2xl bg-navy-900 p-8 text-white">
            <p className="text-sm font-semibold text-accent-500">Avec KCP</p>
            <ul className="mt-5 space-y-3">
              {gains.map((g) => <li key={g} className="flex gap-3 text-slate-100"><Icon d={ICONS.check} className="mt-0.5 h-5 w-5 shrink-0 text-accent-500" />{g}</li>)}
            </ul>
            <p className="mt-6 text-sm text-slate-300">KCP ne cherche pas à tout stocker : il pose un cadre pour que rien d’important ne parte avec la personne.</p>
          </div>
        </div>
      </AnimatedContent>
    </section>
  );
}

function Features() {
  const [i, setI] = useState(0);
  const f = FEATURES[i]!;
  return (
    <section id="fonctionnalites" className="scroll-mt-20 bg-slate-50 py-24" aria-labelledby="ft">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 id="ft" className="max-w-2xl text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">Trois fonctions pour que le savoir change de mains sans se perdre.</h2>
        <div className="mt-12 grid gap-10 lg:grid-cols-[22rem_1fr] lg:gap-14">
          <div>
            <div role="tablist" aria-label="Fonctionnalités" className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible">
              {FEATURES.map((x, k) => (
                <button key={x.id} id={`tab-${x.id}`} role="tab" type="button" aria-selected={k === i} aria-controls="panel-ft" onClick={() => setI(k)}
                  className={`flex shrink-0 items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-semibold transition-colors ${k === i ? 'bg-white text-navy-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:bg-white/60'}`}>
                  <span className={`text-xs ${k === i ? 'text-accent-600' : 'text-slate-400'}`}>{x.n}</span>{x.label}
                </button>
              ))}
            </div>
            <div key={f.id} id="panel-ft" role="tabpanel" aria-labelledby={`tab-${f.id}`} className="mt-6 motion-safe:animate-fade">
              <h3 className="text-2xl font-semibold leading-snug text-navy-900">{f.title}</h3>
              <ul className="mt-5 space-y-3">
                {f.bullets.map((b) => <li key={b} className="flex gap-3 text-slate-700"><Icon d={ICONS.check} className="mt-0.5 h-5 w-5 shrink-0 text-accent-600" />{b}</li>)}
              </ul>
              {f.note && <p className="mt-5 rounded-lg bg-accent-50 p-3 text-sm text-slate-700">{f.note}</p>}
            </div>
          </div>
          <div key={`m-${f.id}`} className="motion-safe:animate-fade self-start rounded-2xl bg-gradient-to-br from-navy-700 to-navy-900 p-3 sm:p-6">{f.mock}</div>
        </div>
      </div>
    </section>
  );
}

function How() {
  return (
    <section id="fonctionnement" className="scroll-mt-20 mx-auto max-w-6xl px-4 py-24 sm:px-6" aria-labelledby="hw">
      <h2 id="hw" className="text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">Comment ça marche</h2>
      <p className="mt-3 max-w-xl text-slate-600">Un parcours de passation clair, en quatre temps.</p>
      <AnimatedContent distance={30} duration={0.8} threshold={0.15} once>
        <ol className="relative mt-14 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
          <span className="absolute left-0 right-0 top-6 hidden h-px bg-slate-200 lg:block" aria-hidden="true" />
          {STEPS.map(([ic, t, d, who], k) => (
            <li key={t} className="relative">
              <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-navy-900 text-white ring-8 ring-white"><Icon d={ic as string} /></span>
              <p className="mt-5 text-xs font-semibold text-accent-700">Étape {k + 1} · {who}</p>
              <h3 className="mt-1 text-lg font-semibold text-navy-900">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{d}</p>
            </li>
          ))}
        </ol>
      </AnimatedContent>
    </section>
  );
}

function About() {
  const cards = [
    ['Clubs et associations universitaires', 'Passation entre bureau sortant et bureau entrant : procédures d’événements, contacts partenaires et sponsors, budgets, projets en cours et mémoire du club.', 'Modèle : gouvernance, événements, partenariats, finances, communication, adhésions, calendrier annuel.'],
    ['PME et startups marocaines', 'Départ ou changement de poste : responsabilités, procédures métier, contexte projet, outils, contacts et incidents connus, transférés et validés.', 'Modèle : responsabilités, procédures, projets, outils, contacts, incidents, documentation.'],
  ];
  return (
    <section id="a-propos" className="scroll-mt-20 border-t border-slate-200 bg-slate-50 py-24" aria-labelledby="ab">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 id="ab" className="text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">Un seul produit, deux contextes</h2>
        <p className="mt-3 max-w-2xl text-slate-600">KCP est un projet en cours de développement, pensé pour les organisations marocaines où les équipes changent souvent.</p>
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          {cards.map(([t, d, m]) => (
            <div key={t} className="rounded-2xl border border-slate-200 bg-white p-7">
              <h3 className="text-lg font-semibold text-navy-900">{t}</h3>
              <p className="mt-3 text-sm leading-relaxed text-slate-700">{d}</p>
              <p className="mt-4 text-xs text-slate-500">{m}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="px-4 py-24 sm:px-6">
      <div className="mx-auto max-w-5xl overflow-hidden rounded-3xl bg-gradient-to-br from-navy-800 to-navy-900 px-6 py-16 text-center text-white sm:px-12">
        <h2 className="mx-auto max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">Préparez la prochaine passation avant qu’elle ne soit urgente.</h2>
        <p className="mx-auto mt-4 max-w-xl text-slate-300">Créez votre organisation, choisissez un modèle et invitez celui qui part et celui qui arrive.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link to="/inscription" className={`${buttonClass('primary')} !px-6 !py-3 !text-base`}>Créer mon organisation</Link>
          <Link to="/connexion" className="inline-flex items-center rounded-md px-6 py-3 text-base font-medium text-white ring-1 ring-inset ring-white/30 hover:bg-white/10">Se connecter</Link>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  const col = 'text-sm text-slate-300 hover:text-white';
  return (
    <footer className="bg-navy-900 text-slate-300">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div><Logo /><p className="mt-4 max-w-xs text-sm text-slate-400">Knowledge Continuity Platform : la passation des connaissances, structurée, validée et tracée.</p></div>
        <nav aria-label="Produit"><p className="text-sm font-semibold text-white">Produit</p><ul className="mt-3 space-y-2"><li><a className={col} href="#fonctionnalites" onClick={(e) => goTo(e, '#fonctionnalites')}>Fonctionnalités</a></li><li><a className={col} href="#fonctionnement" onClick={(e) => goTo(e, '#fonctionnement')}>Comment ça marche</a></li></ul></nav>
        <nav aria-label="Accès"><p className="text-sm font-semibold text-white">Accès</p><ul className="mt-3 space-y-2"><li><Link className={col} to="/connexion">Connexion</Link></li><li><Link className={col} to="/inscription">Créer un compte</Link></li></ul></nav>
        <nav aria-label="Projet"><p className="text-sm font-semibold text-white">Projet</p><ul className="mt-3 space-y-2"><li><a className={col} href="#a-propos" onClick={(e) => goTo(e, '#a-propos')}>À propos</a></li></ul></nav>
      </div>
      <div className="border-t border-white/10"><p className="mx-auto max-w-6xl px-4 py-5 text-xs text-slate-400 sm:px-6">KCP — Knowledge Continuity Platform. Projet en développement : aucune facturation n’est active.</p></div>
    </footer>
  );
}

export function LandingPage() {
  return (
    <SmoothScroll>
      <div className="bg-white">
        <Nav />
        <main>
          <Hero />
          <ProblemSolution />
          <Features />
          <How />
          <About />
          <FinalCta />
        </main>
        <Footer />
      </div>
    </SmoothScroll>
  );
}
