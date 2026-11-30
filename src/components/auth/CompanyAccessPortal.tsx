import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { 
  Store, 
  KeyRound, 
  ArrowRight, 
  AlertCircle,
  RefreshCw,
  Cloud,
  BookOpen,
  X
} from 'lucide-react';
import { PWAInstallButton } from '../common/PWAInstallButton';

export const CompanyAccessPortal: React.FC = () => {
  const { 
    authenticateBusiness, 
    setShowAdminPinModal,
    isOnline,
    hasFirebaseSession,
    connectGoogleAdminSync,
    forceSyncCloudData,
  } = useApp();

  const [accessCode, setAccessCode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isConnectingCloud, setIsConnectingCloud] = useState(false);
  const [logoClickCount, setLogoClickCount] = useState(0);
  const [showGuideModal, setShowGuideModal] = useState(false);

  // Discreet admin trigger: 3 clicks on logo opens Admin PIN prompt
  const handleLogoClick = () => {
    const newCount = logoClickCount + 1;
    if (newCount >= 3) {
      setShowAdminPinModal(true);
      setLogoClickCount(0);
    } else {
      setLogoClickCount(newCount);
      setTimeout(() => setLogoClickCount(0), 3000);
    }
  };

  const handleLogin = (codeToTest?: string) => {
    const code = (codeToTest || accessCode).trim().toUpperCase();
    if (!code) {
      setErrorMsg("Veuillez saisir le code d'accès de votre entreprise.");
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    setTimeout(async () => {
      const result = await authenticateBusiness(code);
      setIsLoading(false);
      if (!result.success) {
        setErrorMsg(result.message || "Code d'accès entreprise invalide.");
      }
    }, 300);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleLogin();
    }
  };

  return (
    <div className="min-h-screen bg-linear-to-b from-slate-900 via-slate-900 to-slate-950 text-slate-100 flex flex-col justify-between p-4 sm:p-6 lg:p-8 selection:bg-blue-600 selection:text-white">
      {/* Top Header Bar */}
      <div className="max-w-6xl w-full mx-auto flex items-center justify-between">
        <div 
          onClick={handleLogoClick}
          className="flex items-center space-x-3 cursor-pointer select-none"
          title="BizPilot BF"
        >
          <div className="h-11 w-11 rounded-2xl bg-blue-600 flex items-center justify-center text-white shadow-lg shadow-blue-500/25">
            <Store className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-extrabold text-white text-lg tracking-tight">
                BizPilot <span className="text-blue-500 font-black">BF</span>
              </span>
              <span className="text-[10px] uppercase font-bold bg-blue-500/20 text-blue-300 border border-blue-400/30 px-2 py-0.5 rounded-full">
                SaaS Multi-Entreprises
              </span>
            </div>
            <p className="text-xs text-slate-400">Système de Caisse & Gestion Commerciale au Faso</p>
          </div>
        </div>

        {/* PWA Install & Connectivity status */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowGuideModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <BookOpen className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden sm:inline">Comment utiliser l'app</span>
            <span className="sm:hidden">Guide</span>
          </button>
          <PWAInstallButton variant="dark-portal" />
          <div className="flex items-center space-x-2 px-3 py-1.5 rounded-full bg-slate-800/80 border border-slate-700/80 text-xs text-slate-300">
            <span className={`w-2 h-2 rounded-full ${!isOnline ? 'bg-amber-400' : hasFirebaseSession ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <span className="hidden sm:inline font-medium">
              {!isOnline
                ? 'Mode Hors-ligne'
                : hasFirebaseSession
                ? 'Cloud Firestore Actif'
                : 'Cloud en attente'}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="max-w-xl w-full mx-auto my-8">
        <div className="bg-slate-900/90 backdrop-blur-xl border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative overflow-hidden">
          {/* Subtle background glow */}
          <div className="absolute top-0 right-0 w-64 h-64 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

          {/* Heading */}
          <div className="text-center mb-8 relative z-10">
            <div className="inline-flex items-center justify-center h-14 w-14 rounded-2xl bg-linear-to-tr from-blue-600 to-indigo-600 text-white mb-4 shadow-xl shadow-blue-600/30">
              <KeyRound className="h-7 w-7" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Accès Entreprise
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-2 max-w-md mx-auto">
              Chaque boutique accède à son espace sécurisé et isolé grâce à son code d'accès unique.
            </p>
          </div>

          {/* Saisie directe du code d'accès entreprise */}
          <div className="space-y-5 relative z-10">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                Code d'Accès Entreprise
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={accessCode}
                  onChange={(e) => {
                    setAccessCode(e.target.value.toUpperCase());
                    if (errorMsg) setErrorMsg(null);
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder="Saisissez votre code d'accès"
                  className="w-full bg-slate-950/80 border border-slate-700 text-white text-base sm:text-lg font-mono font-bold px-4 py-3.5 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent uppercase tracking-wider placeholder:text-slate-600"
                  autoFocus
                />
                <div className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs font-mono">
                  CODE UNIQUE
                </div>
              </div>
              <p className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-1">
                <span>💡</span> Entrez le code attribué à votre boutique pour charger votre catalogue et vos données.
              </p>
            </div>

            {/* Error feedback */}
            {errorMsg && (
              <div className="p-3.5 rounded-2xl bg-red-950/60 border border-red-800/80 text-red-200 text-xs flex items-start gap-2.5 animate-in fade-in">
                <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold">Code non reconnu</p>
                  <p className="text-red-300 mt-0.5">{errorMsg}</p>
                </div>
              </div>
            )}

            {/* Submit Button */}
            <button
              onClick={() => handleLogin()}
              disabled={isLoading || !accessCode.trim()}
              className="w-full py-3.5 px-4 rounded-2xl bg-blue-600 hover:bg-blue-500 active:bg-blue-700 disabled:opacity-50 disabled:hover:bg-blue-600 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30 transition cursor-pointer"
            >
              {isLoading ? (
                <>
                  <RefreshCw className="h-5 w-5 animate-spin" />
                  <span>Vérification de l'accès...</span>
                </>
              ) : (
                <>
                  <span>Accéder à ma Boutique</span>
                  <ArrowRight className="h-5 w-5" />
                </>
              )}
            </button>
          </div>

          {/* Clean Footer Notice */}
          <div className="mt-6 pt-5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${!isOnline ? 'bg-amber-400' : hasFirebaseSession ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              <span>
                {!isOnline
                  ? 'Mode local hors-ligne'
                  : hasFirebaseSession
                  ? 'Synchronisation Firestore Cloud active'
                  : 'Connexion Cloud requise pour charger une nouvelle boutique'}
              </span>
            </div>
            {isOnline && !hasFirebaseSession ? (
              <button
                type="button"
                disabled={isConnectingCloud}
                onClick={async () => {
                  setIsConnectingCloud(true);
                  try {
                    const res = await connectGoogleAdminSync();
                    if (res.success) {
                      await forceSyncCloudData();
                      setErrorMsg(null);
                    } else {
                      setErrorMsg(res.message);
                    }
                  } finally {
                    setIsConnectingCloud(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <Cloud className="h-3.5 w-3.5" />
                <span>{isConnectingCloud ? 'Connexion...' : 'Connexion Cloud Google'}</span>
              </button>
            ) : (
              <span className="text-slate-400">BizPilot BF v2.5</span>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Info */}
      <div className="max-w-xl w-full mx-auto text-center text-xs text-slate-400">
        <p>BizPilot BF • Système de gestion commerciale optimisé pour le Burkina Faso</p>
        <p className="text-[11px] mt-0.5 text-slate-400">Ouagadougou • Bobo-Dioulasso • Koudougou • Partout au Faso</p>
      </div>

      {/* Quick Start Modal before login */}
      {showGuideModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-blue-600/20 text-sky-400 flex items-center justify-center shrink-0">
                  <BookOpen className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-white">
                    Comment utiliser l’application
                  </h2>
                  <p className="text-xs text-slate-400">
                    Prise en main rapide en 4 étapes
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                aria-label="Fermer le guide"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ol className="space-y-3 text-xs text-slate-300">
              <li className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1">
                <p className="font-bold text-white">1. Entrer le code de votre boutique</p>
                <p className="text-slate-400 leading-relaxed">
                  Saisissez le code d’accès attribué à votre commerce puis cliquez sur « Accéder à ma Boutique ».
                </p>
              </li>
              <li className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1">
                <p className="font-bold text-white">2. Choisir votre profil & code PIN</p>
                <p className="text-slate-400 leading-relaxed">
                  Chaque utilisateur (Propriétaire, Gérant, Caissier, Stock) se connecte avec son code PIN personnel à 4 chiffres.
                </p>
              </li>
              <li className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1">
                <p className="font-bold text-white">3. Vendre, gérer le stock et imprimer</p>
                <p className="text-slate-400 leading-relaxed">
                  Encaissez en caisse (Espèces, Orange Money, Moov, Wave ou Crédit), suivez vos alertes de rupture et clôturez la caisse (Z) chaque soir.
                </p>
              </li>
              <li className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1">
                <p className="font-bold text-white">4. Guide complet & Donner votre avis</p>
                <p className="text-slate-400 leading-relaxed">
                  Une fois connecté, ouvrez le menu « Aide & Avis » pour consulter tout le guide ou noter l’application dans « Donner mon avis ».
                </p>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-bold transition cursor-pointer"
            >
              Compris, fermer le guide
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
