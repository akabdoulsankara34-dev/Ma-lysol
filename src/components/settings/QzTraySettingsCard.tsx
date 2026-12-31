import React, { useState, useEffect } from 'react';
import { Business } from '../../types';
import { qzTrayService, QzPrintMode, QzTraySettings } from '../../lib/qzTrayService';
import {
  Printer,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Unlock,
  ExternalLink,
  Zap,
  Unplug,
  Laptop,
} from 'lucide-react';

interface QzTraySettingsCardProps {
  business: Business;
}

export const QzTraySettingsCard: React.FC<QzTraySettingsCardProps> = ({ business }) => {
  const [settings, setSettings] = useState<QzTraySettings>(() => qzTrayService.getSettings());
  const [connected, setConnected] = useState<boolean>(() => qzTrayService.isConnected());
  const [printers, setPrinters] = useState<string[]>([]);
  const [loadingPrinters, setLoadingPrinters] = useState(false);
  const [testingPrint, setTestingPrint] = useState(false);
  const [testingDrawer, setTestingDrawer] = useState(false);
  const [testingDiag, setTestingDiag] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    const unsub = qzTrayService.subscribe((isConn) => {
      setConnected(isConn);
    });
    return unsub;
  }, []);

  const updateSetting = (patch: Partial<QzTraySettings>) => {
    const next = qzTrayService.saveSettings(patch);
    setSettings(next);
  };

  const handleConnectAndList = async () => {
    setLoadingPrinters(true);
    setFeedback(null);
    try {
      const list = await qzTrayService.listPrinters();
      setConnected(true);
      setPrinters(list);
      if (!settings.printerName && list.length > 0) {
        const def = (await qzTrayService.findDefaultPrinter()) || list[0];
        updateSetting({ printerName: def });
      }
      setFeedback({
        type: 'success',
        text:
          list.length > 0
            ? `QZ Tray connecté ! ${list.length} imprimante(s) détectée(s).`
            : 'QZ Tray connecté, mais aucune imprimante système détectée.',
      });
    } catch (err: any) {
      setConnected(false);
      setFeedback({
        type: 'error',
        text: err?.message || 'Impossible de se connecter à QZ Tray.',
      });
    } finally {
      setLoadingPrinters(false);
    }
  };

  const handleDisconnect = async () => {
    await qzTrayService.disconnect();
    setConnected(false);
    setFeedback({ type: 'info', text: 'Connexion à QZ Tray fermée.' });
  };

  const handleTestPrint = async () => {
    setTestingPrint(true);
    setFeedback(null);
    try {
      const res = await qzTrayService.printTestPage(business);
      setConnected(qzTrayService.isConnected());
      if (res.success) {
        setFeedback({
          type: 'success',
          text: `Ticket de test envoyé sans dialogue sur « ${res.printerName} » !`,
        });
      } else {
        setFeedback({
          type: 'error',
          text: res.error || 'Échec du test d’impression QZ Tray.',
        });
      }
    } finally {
      setTestingPrint(false);
    }
  };

  const handleTestDrawer = async () => {
    setTestingDrawer(true);
    setFeedback(null);
    try {
      await qzTrayService.kickDrawer();
      setConnected(true);
      setFeedback({
        type: 'success',
        text: `Signal d'ouverture tiroir (RJ11) envoyé via QZ Tray sur « ${settings.printerName || 'imprimante par défaut'} ».`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Échec de l’ouverture du tiroir via QZ Tray.',
      });
    } finally {
      setTestingDrawer(false);
    }
  };

  const handleDiagnose = async () => {
    setTestingDiag(true);
    setFeedback(null);
    try {
      const d = await qzTrayService.runDiagnostics();
      setConnected(d.qzConnected);
      const allOk = d.certOk && d.signOk;
      setFeedback({
        type: allOk ? 'success' : 'error',
        text: `Origine : ${d.origin} | Certificat (${d.certStatus}) : ${d.certMessage} | Signature (${d.signStatus}) : ${d.signMessage} | QZ connecté : ${d.qzConnected ? 'oui' : 'non'}.`,
      });
    } finally {
      setTestingDiag(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50">
        <div className="flex items-center space-x-3">
          <div className="h-10 w-10 rounded-2xl bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-bold text-slate-900 text-sm sm:text-base">
                Impression Silencieuse QZ Tray (PC Windows / Mac / Linux)
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  !settings.enabled
                    ? 'bg-slate-200 text-slate-700'
                    : connected
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    !settings.enabled
                      ? 'bg-slate-400'
                      : connected
                      ? 'bg-emerald-500 animate-pulse'
                      : 'bg-amber-500'
                  }`}
                />
                {!settings.enabled ? 'Désactivé' : connected ? 'Connecté' : 'Activé (non connecté)'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Imprimez vos reçus et bons d'avoir directement sans ouvrir la boîte de dialogue d'impression du navigateur.
            </p>
          </div>
        </div>

        <label className="relative inline-flex items-center cursor-pointer shrink-0 self-start sm:self-center">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => {
              const checked = e.target.checked;
              updateSetting({ enabled: checked });
              if (checked && !connected) {
                handleConnectAndList();
              }
            }}
            className="sr-only peer"
          />
          <div className="w-10 h-5.5 bg-slate-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:bg-emerald-600" />
          <span className="ml-2 text-xs font-bold text-slate-800">
            {settings.enabled ? 'Actif' : 'Inactif'}
          </span>
        </label>
      </div>

      <div className="p-5 space-y-4 text-xs">
        {/* Connection & Printer Selection */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-800 flex items-center gap-1.5">
              <Laptop className="h-4 w-4 text-slate-600" />
              <span>Connexion & Choix de l'Imprimante Thermique</span>
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loadingPrinters}
                onClick={handleConnectAndList}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white font-bold text-xs transition cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingPrinters ? 'animate-spin' : ''}`} />
                <span>{connected ? 'Actualiser la liste' : 'Connecter QZ Tray'}</span>
              </button>

              {connected && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-xs cursor-pointer"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  <span>Déconnecter</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Imprimante détectée
              </label>
              <select
                value={printers.includes(settings.printerName) ? settings.printerName : ''}
                onChange={(e) => {
                  if (e.target.value) updateSetting({ printerName: e.target.value });
                }}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">
                  {printers.length > 0 ? 'Choisir une imprimante...' : 'Cliquez sur « Connecter QZ Tray »'}
                </option>
                {printers.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Nom exact (ou imprimante par défaut si vide)
              </label>
              <input
                type="text"
                value={settings.printerName}
                onChange={(e) => updateSetting({ printerName: e.target.value })}
                placeholder="Ex: POS-80, XP-80C, EPSON TM-T20..."
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* Options grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <label className="block font-bold text-slate-800 text-[11px]">Largeur du papier</label>
            <select
              value={settings.paperWidth}
              onChange={(e) => updateSetting({ paperWidth: e.target.value as '80mm' | '58mm' })}
              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
            >
              <option value="80mm">80 mm (Standard POS-80)</option>
              <option value="58mm">58 mm (Petit rouleau)</option>
            </select>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <label className="block font-bold text-slate-800 text-[11px]">Mode d'impression</label>
            <select
              value={settings.printMode}
              onChange={(e) => updateSetting({ printMode: e.target.value as QzPrintMode })}
              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
            >
              <option value="pixel_html">HTML (avec logo & accents)</option>
              <option value="raw_escpos">RAW ESC/POS (ultra-rapide)</option>
            </select>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <label className="block font-bold text-slate-800 text-[11px]">Nombre d'exemplaires</label>
            <select
              value={settings.copies}
              onChange={(e) => updateSetting({ copies: Number(e.target.value) || 1 })}
              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
            >
              <option value={1}>1 ticket (Client)</option>
              <option value={2}>2 tickets (Client + Caisse)</option>
              <option value={3}>3 tickets</option>
            </select>
          </div>
        </div>

        {/* Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex items-start gap-2.5 p-3 bg-amber-50/60 border border-amber-200 rounded-xl cursor-pointer">
            <input
              type="checkbox"
              checked={settings.kickDrawerOnPrint}
              onChange={(e) => updateSetting({ kickDrawerOnPrint: e.target.checked })}
              className="mt-0.5 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
            />
            <div>
              <span className="font-bold text-amber-950 block">Ouvrir le tiroir-caisse (RJ11) via QZ Tray (optionnel)</span>
              <span className="text-[11px] text-amber-800">
                Laissez décoché pour ouvrir le tiroir sans QZ Tray (via USB, Série COM, Bluetooth ou pilote d'imprimante Windows).
              </span>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 bg-blue-50/60 border border-blue-200 rounded-xl cursor-pointer">
            <input
              type="checkbox"
              checked={settings.fallbackToBrowser}
              onChange={(e) => updateSetting({ fallbackToBrowser: e.target.checked })}
              className="mt-0.5 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
            />
            <div>
              <span className="font-bold text-blue-950 block">Secours automatique si QZ Tray est fermé</span>
              <span className="text-[11px] text-blue-800">
                Bascule automatiquement sur la boîte d'impression du navigateur si le logiciel ne répond pas.
              </span>
            </div>
          </label>
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={testingPrint}
            onClick={handleTestPrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition cursor-pointer disabled:opacity-60"
          >
            <Printer className={`h-4 w-4 ${testingPrint ? 'animate-spin' : ''}`} />
            <span>{testingPrint ? 'Impression en cours...' : 'Test d’impression silencieux'}</span>
          </button>

          <button
            type="button"
            disabled={testingDrawer}
            onClick={handleTestDrawer}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs transition cursor-pointer disabled:opacity-60"
          >
            <Unlock className={`h-4 w-4 ${testingDrawer ? 'animate-bounce' : ''}`} />
            <span>{testingDrawer ? 'Envoi...' : 'Tester le tiroir (QZ Tray)'}</span>
          </button>

          <button
            type="button"
            disabled={testingDiag}
            onClick={handleDiagnose}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-xs transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${testingDiag ? 'animate-spin' : ''}`} />
            <span>{testingDiag ? 'Vérification...' : 'Diagnostiquer signature'}</span>
          </button>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-start gap-2 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : feedback.type === 'error'
                ? 'bg-rose-50 text-rose-900 border-rose-200'
                : 'bg-blue-50 text-blue-900 border-blue-200'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Quick setup instructions */}
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-700 space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-bold text-slate-900">Installation rapide sur le PC de caisse :</span>
            <a
              href="https://qz.io/download/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-blue-700 hover:underline font-bold"
            >
              <span>Télécharger QZ Tray</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <ol className="list-decimal list-inside space-y-0.5 text-slate-600">
            <li>Installez et lancez <strong>QZ Tray</strong> (son icône apparaît près de l'horloge Windows/Mac).</li>
            <li>Activez l'interrupteur ci-dessus, cliquez sur <strong>Connecter QZ Tray</strong> et choisissez votre imprimante.</li>
            <li>Lors de la première demande d'autorisation, cliquez sur <strong>« Allow »</strong> (et cochez <strong>« Remember this decision »</strong> si disponible).</li>
            <li>Si vous voyez <strong>« Request blocked »</strong> ou <strong>« Connection blocked by client »</strong> : clic droit sur QZ Tray → <strong>Advanced</strong> → <strong>Site Manager</strong> → <strong>Blocked</strong> (supprimez l'entrée puis redémarrez QZ Tray), vérifiez la permission <strong>Accès au réseau local</strong> du navigateur (ou désactivez le bloqueur de pub), et ouvrez l'app dans un onglet direct hors aperçu intégré.</li>
          </ol>
        </div>
      </div>
    </div>
  );
};
