import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Cloud,
  Headphones,
  KeyRound,
  Layers,
  MessageSquarePlus,
  Search,
  ShoppingCart,
  Smartphone,
  Users,
  Vault,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { NavigationTab } from '../../types';

type GuideCategory =
  | 'all'
  | 'start'
  | 'pos'
  | 'stock'
  | 'customers'
  | 'sync';

interface GuideStepItem {
  id: string;
  stepNumber: string;
  category: Exclude<GuideCategory, 'all'>;
  categoryLabel: string;
  title: string;
  summary: string;
  steps: string[];
  tip?: string;
  actionLabel?: string;
  actionTab?: NavigationTab;
  icon: React.ComponentType<{ className?: string }>;
}

const CATEGORY_TABS: { id: GuideCategory; label: string }[] = [
  { id: 'all', label: 'Tout le guide' },
  { id: 'start', label: 'Démarrage' },
  { id: 'pos', label: 'Caisse & Ventes' },
  { id: 'stock', label: 'Stocks & Articles' },
  { id: 'customers', label: 'Clients & Factures' },
  { id: 'sync', label: 'Hors-ligne & Mobile' },
];

const GUIDE_ITEMS: GuideStepItem[] = [
  {
    id: 'start-access',
    stepNumber: '01',
    category: 'start',
    categoryLabel: 'Démarrage & Accès',
    title: 'Connecter votre boutique et votre profil PIN',
    summary: 'Chaque commerce dispose d’un code d’accès unique et chaque employé possède son propre code PIN.',
    steps: [
      'Sur l’écran Accès Entreprise, saisissez le code unique attribué à votre boutique puis validez.',
      'Sélectionnez votre profil (Propriétaire, Gérant, Caissier ou Stock) et entrez votre code PIN à 4 chiffres.',
      'En fin de service ou lors d’un changement d’opérateur, cliquez sur le cadenas en haut ou sur « Changer de Profil ».',
    ],
    tip: 'Les caissiers n’ont accès qu’à la caisse et aux clients ; seuls les propriétaires voient le tableau de bord financier complet.',
    actionLabel: 'Voir Paramètres & Équipe',
    actionTab: 'settings',
    icon: KeyRound,
  },
  {
    id: 'pos-sales',
    stepNumber: '02',
    category: 'pos',
    categoryLabel: 'Caisse & Ventes',
    title: 'Encaisser rapidement en caisse ou en Vente Express',
    summary: 'Ajoutez vos articles au panier, choisissez le mode de paiement et générez un reçu thermique ou numérique.',
    steps: [
      'Touchez un produit ou scannez son code-barres avec la caméra du téléphone ou un lecteur USB.',
      'Pour les articles les plus vendus, utilisez le mode Vente Express afin d’encaisser en un seul geste.',
      'Choisissez le règlement (Espèces, Orange Money, Moov Money, Wave, Crédit ou paiement mixte) puis validez avec ou sans impression de ticket.',
    ],
    tip: 'Vous pouvez régler l’impression automatique dans Paramètres > Imprimante pour économiser du papier thermique.',
    actionLabel: 'Ouvrir Caisse & Vente',
    actionTab: 'pos',
    icon: ShoppingCart,
  },
  {
    id: 'pos-cash-z',
    stepNumber: '03',
    category: 'pos',
    categoryLabel: 'Caisse & Ventes',
    title: 'Ouvrir et clôturer la caisse du jour (Ticket Z)',
    summary: 'Contrôlez le fond de caisse, les entrées/sorties d’espèces et le bilan de fin de journée.',
    steps: [
      'Avant la première vente, ouvrez une session de caisse en indiquant votre fond de caisse initial.',
      'Enregistrez toute sortie ou entrée manuelle d’argent (monnaie, dépôt, petite dépense) depuis Clôture Caisse (Z).',
      'En fin de journée, comptez les espèces réelles et lancez la clôture Z pour détecter tout écart automatiquement.',
    ],
    actionLabel: 'Ouvrir Clôture Caisse',
    actionTab: 'cash_register',
    icon: Vault,
  },
  {
    id: 'stock-management',
    stepNumber: '04',
    category: 'stock',
    categoryLabel: 'Stocks & Articles',
    title: 'Gérer le catalogue, les seuils d’alerte et les péremptions',
    summary: 'Suivez vos quantités en temps réel et recevez une alerte avant qu’un produit phare ne soit en rupture.',
    steps: [
      'Créez vos articles dans Catalogue Articles avec prix d’achat, prix de vente (détail, demi-gros, gros) et seuil d’alerte.',
      'Lors d’un réapprovisionnement ou d’une casse, utilisez Gestion des Stocks (+ Entrée / - Sortie) pour garder l’historique exact.',
      'Renseignez les dates d’expiration sur les produits périssables pour suivre les lots critiques dans DLC & Péremptions.',
    ],
    actionLabel: 'Gérer les Stocks',
    actionTab: 'stock',
    icon: Layers,
  },
  {
    id: 'customers-credits',
    stepNumber: '05',
    category: 'customers',
    categoryLabel: 'Clients, Crédits & Factures',
    title: 'Suivre les crédits clients, devis proformas et avoirs',
    summary: 'Ne perdez plus la trace des créances clients et transformez vos devis en ventes en un clic.',
    steps: [
      'Lors d’une vente à crédit, associez le client : sa dette est immédiatement mise à jour dans Clients & Fidélité.',
      'Lorsqu’un client règle tout ou partie de sa dette, enregistrez son versement depuis sa fiche client.',
      'Créez des Devis & Proformas ou émettez un Bon d’Avoir en cas de retour marchandise au lieu de rembourser en espèces.',
    ],
    actionLabel: 'Voir Clients & Crédits',
    actionTab: 'customers',
    icon: Users,
  },
  {
    id: 'sync-mobile',
    stepNumber: '06',
    category: 'sync',
    categoryLabel: 'Hors-ligne, PWA & Multi-appareils',
    title: 'Travailler hors connexion, installer l’app et synchroniser',
    summary: 'Vos opérations continuent même sans Internet et se synchronisent dès que la connexion revient.',
    steps: [
      'En cas de coupure réseau, continuez à vendre normalement : les opérations restent sauvegardées sur l’appareil.',
      'Installez BizPilot BF sur l’écran d’accueil de votre téléphone via le bouton Installer ou le menu du navigateur.',
      'Si vous gérez plusieurs téléphones, synchronisez via le Cloud Google ou le transfert direct par lien/code BP-SYNC dans la console administrateur.',
    ],
    tip: 'Évitez de vider les données du navigateur tant que des opérations sont encore marquées en attente de synchronisation.',
    actionLabel: 'Ouvrir Accueil DigiSolia',
    actionTab: 'daf_home',
    icon: Cloud,
  },
];

export const HowToUseView: React.FC = () => {
  const { setActiveTab, business, currentUser } = useApp();
  const [selectedCategory, setSelectedCategory] = useState<GuideCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return GUIDE_ITEMS.filter((item) => {
      const matchesCat = selectedCategory === 'all' || item.category === selectedCategory;
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q) ||
        item.steps.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [selectedCategory, searchQuery]);

  const canNavigateTo = (tab?: NavigationTab) => {
    if (!tab) return false;
    if (tab === 'settings' || tab === 'dashboard') {
      return currentUser.role === 'owner' || currentUser.role === 'admin' || currentUser.role === 'manager';
    }
    if (tab === 'stock') {
      return (
        currentUser.role === 'owner' ||
        currentUser.role === 'admin' ||
        currentUser.role === 'manager' ||
        currentUser.role === 'stock_manager'
      );
    }
    return true;
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6 pb-20 animate-in fade-in">
      {/* Header */}
      <header className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-2xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="h-11 w-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shrink-0">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight text-balance">
              Comment utiliser l’application
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
              Guide pratique étape par étape pour maîtriser {business.name} au quotidien, en caisse comme en gestion de stock.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('daf_feedback')}
            className="inline-flex items-center justify-center gap-2 bg-[#163B65] hover:bg-[#102D4F] text-white font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="h-4 w-4" />
            <span>Donner mon avis</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('daf_support')}
            className="inline-flex items-center justify-center gap-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 font-semibold text-xs sm:text-sm px-4 py-2.5 rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Headphones className="h-4 w-4" />
            <span>Assistance</span>
          </button>
        </div>
      </header>

      {/* Filter Tabs + Search Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-2xs flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          {CATEGORY_TABS.map((tab) => {
            const active = selectedCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedCategory(tab.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative md:w-72 shrink-0">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher une étape (caisse, stock, PIN...)"
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Guide Steps Grid */}
      {filteredItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            Aucune fiche ne correspond à « {searchQuery} »
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Réinitialisez le filtre pour afficher toutes les étapes d’utilisation.
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('all');
              setSearchQuery('');
            }}
            className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-4 py-2 rounded-xl transition cursor-pointer"
          >
            Afficher tout le guide
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredItems.map((item) => {
            const Icon = item.icon;
            const showAction = item.actionTab && item.actionLabel && canNavigateTo(item.actionTab);

            return (
              <article
                key={item.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-2xs flex flex-col justify-between gap-4"
              >
                <div className="space-y-4">
                  {/* Metadata + Title */}
                  <div className="flex items-start gap-3.5">
                    <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-bold text-blue-600 dark:text-sky-400 tabular-nums">
                          Étape {item.stepNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.categoryLabel}</span>
                      </div>
                      <h2 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                        {item.title}
                      </h2>
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {item.summary}
                  </p>

                  {/* Numbered checklist */}
                  <ol className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                    {item.steps.map((stepText, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed"
                      >
                        <span className="font-mono font-bold text-slate-400 dark:text-slate-500 tabular-nums shrink-0 mt-0.5">
                          {idx + 1}.
                        </span>
                        <span>{stepText}</span>
                      </li>
                    ))}
                  </ol>

                  {item.tip && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3 leading-relaxed">
                      <strong className="text-slate-900 dark:text-white">Conseil :</strong> {item.tip}
                    </p>
                  )}
                </div>

                {showAction && item.actionTab && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => setActiveTab(item.actionTab!)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-sky-400 hover:text-blue-700 dark:hover:text-sky-300 transition cursor-pointer whitespace-nowrap"
                    >
                      <span>{item.actionLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* PWA Mobile Install & Feedback Callout */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-start gap-3.5 max-w-2xl">
          <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
            <Smartphone className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              Votre avis nous aide à améliorer l’application
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Une fonctionnalité vous manque sur le terrain ou un écran mérite d’être simplifié ? Laissez une note et un commentaire en quelques secondes.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('daf_feedback')}
          className="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm px-5 py-2.5 rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
        >
          <MessageSquarePlus className="h-4 w-4" />
          <span>Donner mon avis maintenant</span>
        </button>
      </section>
    </div>
  );
};
