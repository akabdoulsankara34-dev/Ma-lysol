import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { Customer, PaymentMethod, Sale } from '../../types';
import { broadcastCustomerDisplay } from '../../lib/customerDisplayService';
import { 
  X, 
  Banknote, 
  Smartphone, 
  CreditCard, 
  Split, 
  AlertCircle, 
  Check, 
  Coins,
  ShieldCheck,
  UserPlus,
  Ticket,
  Printer
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { usbBarcodeScanner } from '../../lib/usbBarcodeScanner';

interface CheckoutModalProps {
  totalAmount: number;
  subtotal: number;
  discount: number;
  selectedCustomerId?: string;
  initialPaymentMethod?: PaymentMethod;
  initialReceivedAmount?: number;
  onSuccess: (sale: Sale, receivedAmount?: number, changeToReturn?: number, shouldPrint?: boolean) => void;
  onClose: () => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  totalAmount,
  subtotal,
  discount,
  selectedCustomerId,
  initialPaymentMethod,
  initialReceivedAmount,
  onSuccess,
  onClose,
}) => {
  const { business, customers, addCustomer, completeSale, avoirs, getAvoirByNumero } = useApp();

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(initialPaymentMethod || 'cash');
  const [customerId, setCustomerId] = useState<string>(selectedCustomerId || '');
  const [receivedAmount, setReceivedAmount] = useState<number>(
    initialReceivedAmount !== undefined && initialReceivedAmount > 0 ? initialReceivedAmount : totalAmount
  );
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Preference for auto printing receipt
  const [autoPrintReceipt, setAutoPrintReceipt] = useState<boolean>(() => {
    return localStorage.getItem('bizpilot_autoprint_receipt') !== 'false';
  });

  // Avoir state
  const [avoirCodeInput, setAvoirCodeInput] = useState<string>('');
  const [convertChangeToAvoir, setConvertChangeToAvoir] = useState<boolean>(false);

  // Split payment state
  const [splitCash, setSplitCash] = useState<number>(Math.floor(totalAmount / 2));
  const [splitMobile, setSplitMobile] = useState<number>(totalAmount - Math.floor(totalAmount / 2));
  const [splitCredit, setSplitCredit] = useState<number>(0);
  const [splitMobileType, setSplitMobileType] = useState<'orangeMoney' | 'moovMoney' | 'waveCoris'>('orangeMoney');

  // New quick customer state
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  const selectedCustomer = customers.find(c => c.id === customerId);

  // Change computation for cash
  const changeToReturn = Math.max(0, receivedAmount - totalAmount);

  // Clear checkoutState on the customer display when modal actually unmounts
  useEffect(() => {
    return () => {
      broadcastCustomerDisplay({
        checkoutState: null
      });
    };
  }, []);

  // Real-time broadcast to secondary customer display on tender or customer updates
  useEffect(() => {
    broadcastCustomerDisplay({
      checkoutState: {
        isCheckingOut: true,
        paymentMethod,
        receivedAmount,
        changeToReturn
      },
      customerName: selectedCustomer?.name,
      customerPhone: selectedCustomer?.phone,
      loyaltyPoints: selectedCustomer?.loyaltyPoints,
      loyaltyTier: selectedCustomer?.loyaltyTier
    });
  }, [paymentMethod, receivedAmount, changeToReturn, selectedCustomer]);

  // USB Scanner Barcode Wedge listener for Avoir vouchers during checkout
  useEffect(() => {
    const unsubscribe = usbBarcodeScanner.subscribe((scannedCode, scanInfo) => {
      const alternatives = scanInfo?.alternatives || [scannedCode];

      // Check if this matches any avoir
      const foundAvoir = avoirs.find(a => {
        const num = a.numero.toUpperCase();
        const numClean = num.replace(/[\s-]/g, '');
        return alternatives.some(alt => {
          const u = alt.toUpperCase().trim();
          return u === num || u.replace(/[\s-]/g, '') === numClean;
        });
      });

      if (foundAvoir || scannedCode.toUpperCase().startsWith('AV')) {
        setPaymentMethod('avoir');
        setAvoirCodeInput(foundAvoir ? foundAvoir.numero : scannedCode.trim().toUpperCase());
        setErrorMessage(null);
        usbBarcodeScanner.playBeep();
      }
    });

    return () => {
      unsubscribe();
    };
  }, [avoirs]);

  // Rapid tender buttons for West African CFA Francs
  const tenderShortcuts = [
    totalAmount,
    Math.ceil(totalAmount / 1000) * 1000,
    Math.ceil(totalAmount / 2000) * 2000,
    Math.ceil(totalAmount / 5000) * 5000,
    Math.ceil(totalAmount / 10000) * 10000,
    20000
  ].filter((v, idx, self) => v >= totalAmount && self.indexOf(v) === idx).slice(0, 4);

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim() || !newCustPhone.trim()) return;
    try {
      const created = await addCustomer({
        name: newCustName.trim(),
        phone: newCustPhone.trim(),
      });
      setCustomerId(created.id);
      setShowAddCustomer(false);
      setNewCustName('');
      setNewCustPhone('');
    } catch (err) {
      console.error(err);
    }
  };

  const handleValidate = async (forcePrint?: boolean) => {
    if (isSubmittingRef.current || isSubmitting) return;
    setErrorMessage(null);

    // Validation for cash sale
    if (paymentMethod === 'cash') {
      if (receivedAmount < totalAmount) {
        setErrorMessage(`Le montant remis (${receivedAmount.toLocaleString()} ${business.currency}) est insuffisant pour régler le total des achats (${totalAmount.toLocaleString()} ${business.currency}).`);
        return;
      }
    }

    // Validation for credit sale
    if (paymentMethod === 'credit') {
      if (!customerId || customerId === 'cust_comptoir') {
        setErrorMessage('Veuillez sélectionner un client identifié avec un numéro de téléphone pour accorder un crédit.');
        return;
      }
    }

    if (paymentMethod === 'split') {
      const splitTotal = splitCash + splitMobile + splitCredit;
      if (splitTotal !== totalAmount) {
        setErrorMessage(`Le total ventilé (${splitTotal.toLocaleString()} ${business.currency}) doit être exactement égal au montant total (${totalAmount.toLocaleString()} ${business.currency}).`);
        return;
      }
      if (splitCredit > 0 && (!customerId || customerId === 'cust_comptoir')) {
        setErrorMessage('Pour inclure une part à crédit dans le paiement mixte, veuillez sélectionner un client identifié.');
        return;
      }
    }

    if (paymentMethod === 'avoir') {
      const foundAvoir = getAvoirByNumero(avoirCodeInput);
      if (!foundAvoir) {
        setErrorMessage("Veuillez saisir un code d'avoir valide (ex: AV-0001).");
        return;
      }
      if (foundAvoir.statut !== 'actif') {
        setErrorMessage(`Cet avoir (${foundAvoir.numero}) n'est plus actif (statut: ${foundAvoir.statut}).`);
        return;
      }
      if (foundAvoir.montant < totalAmount) {
        setErrorMessage(`Le montant de cet avoir (${foundAvoir.montant.toLocaleString()} ${business.currency}) est insuffisant pour régler le total (${totalAmount.toLocaleString()} ${business.currency}).`);
        return;
      }
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const splitDetails = paymentMethod === 'split' ? {
        cash: splitCash,
        [splitMobileType]: splitMobile,
        ...(splitCredit > 0 ? { credit: splitCredit } : {})
      } : undefined;

      let avoirDetails: {
        usedAvoirId?: string;
        usedAvoirNumero?: string;
        usedAvoirAmount?: number;
        generatedAvoirAmount?: number;
        generatedClientNom?: string;
        generatedClientTel?: string;
      } | undefined = undefined;

      if (paymentMethod === 'avoir') {
        const found = getAvoirByNumero(avoirCodeInput);
        if (found) {
          const surplus = found.montant - totalAmount;
          avoirDetails = {
            usedAvoirId: found.id,
            usedAvoirNumero: found.numero,
            usedAvoirAmount: totalAmount,
            ...(surplus > 0 ? {
              generatedAvoirAmount: surplus,
              generatedClientNom: selectedCustomer?.name || found.clientNom,
              generatedClientTel: selectedCustomer?.phone || found.clientTel,
            } : {})
          };
        }
      } else if (paymentMethod === 'cash' && convertChangeToAvoir && changeToReturn > 0) {
        avoirDetails = {
          generatedAvoirAmount: changeToReturn,
          generatedClientNom: selectedCustomer?.name,
          generatedClientTel: selectedCustomer?.phone,
        };
      }

      // Pass calculated tender info:
      // - For cash: received amount and change
      // - For credit: 0 received (unpaid balance remaining)
      // - For split: actual paid amount (total minus credit portion)
      // - For digital payments: total amount
      const paidReceived = paymentMethod === 'credit' 
        ? 0 
        : paymentMethod === 'cash' 
          ? receivedAmount 
          : paymentMethod === 'split'
            ? Math.max(0, totalAmount - splitCredit)
            : totalAmount;
      const changeGiven = paymentMethod === 'cash' ? changeToReturn : 0;

      const sale = await completeSale(
        paymentMethod,
        customerId || undefined,
        selectedCustomer?.name,
        discount,
        splitDetails,
        notes.trim() || undefined,
        0,
        avoirDetails,
        paidReceived,
        changeGiven
      );

      // Trigger celebratory confetti burst
      try {
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.8 },
          colors: ['#2563eb', '#0284c7', '#3b82f6']
        });
      } catch (e) {
        // ignore in non-canvas environments
      }

      const shouldPrint = forcePrint !== undefined ? forcePrint : autoPrintReceipt;

      onSuccess(
        sale, 
        paidReceived, 
        changeGiven,
        shouldPrint
      );
    } catch (err: any) {
      setErrorMessage(err.message || 'Erreur lors de la validation de la vente');
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-slate-200">
        
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div>
            <h3 className="font-bold text-base sm:text-lg">Finaliser l'Encaissement</h3>
            <p className="text-xs text-slate-300">
              Total à payer : <span className="font-extrabold text-blue-400 text-sm">{totalAmount.toLocaleString()} {business.currency}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {errorMessage && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start space-x-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Payment Method Selector Tabs */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
              Mode de Paiement
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {/* Espèces / Cash */}
              <button
                type="button"
                id="pm-cash"
                onClick={() => setPaymentMethod('cash')}
                className={`p-3 rounded-xl border text-left flex flex-col justify-between transition ${
                  paymentMethod === 'cash'
                    ? 'border-blue-600 bg-blue-50 text-blue-950 ring-2 ring-blue-500/20 font-semibold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <Banknote className={`h-5 w-5 ${paymentMethod === 'cash' ? 'text-blue-600' : 'text-slate-500'}`} />
                <span className="text-xs mt-2">Espèces (Cash)</span>
              </button>

              {/* Orange Money */}
              <button
                type="button"
                id="pm-om"
                onClick={() => setPaymentMethod('orange_money')}
                className={`p-3 rounded-xl border text-left flex flex-col justify-between transition ${
                  paymentMethod === 'orange_money'
                    ? 'border-orange-600 bg-orange-50 text-orange-950 ring-2 ring-orange-500/20 font-semibold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="h-5 w-5 rounded-full bg-orange-500 text-white text-[10px] font-black flex items-center justify-center">
                  OM
                </div>
                <span className="text-xs mt-2">Orange Money</span>
              </button>

              {/* Moov Money */}
              <button
                type="button"
                id="pm-moov"
                onClick={() => setPaymentMethod('moov_money')}
                className={`p-3 rounded-xl border text-left flex flex-col justify-between transition ${
                  paymentMethod === 'moov_money'
                    ? 'border-blue-600 bg-blue-50 text-blue-950 ring-2 ring-blue-500/20 font-semibold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="h-5 w-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center">
                  MV
                </div>
                <span className="text-xs mt-2">Moov Money</span>
              </button>

              {/* Wave / Coris */}
              <button
                type="button"
                id="pm-wave"
                onClick={() => setPaymentMethod('wave_coris')}
                className={`p-3 rounded-xl border text-left flex flex-col justify-between transition ${
                  paymentMethod === 'wave_coris'
                    ? 'border-cyan-600 bg-cyan-50 text-cyan-950 ring-2 ring-cyan-500/20 font-semibold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <Smartphone className={`h-5 w-5 ${paymentMethod === 'wave_coris' ? 'text-cyan-600' : 'text-slate-500'}`} />
                <span className="text-xs mt-2">Wave / Coris</span>
              </button>

              {/* Vente à Crédit */}
              <button
                type="button"
                id="pm-credit"
                onClick={() => setPaymentMethod('credit')}
                className={`p-3 rounded-xl border text-left flex flex-col justify-between transition ${
                  paymentMethod === 'credit'
                    ? 'border-red-600 bg-red-50 text-red-950 ring-2 ring-red-500/20 font-semibold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <CreditCard className={`h-5 w-5 ${paymentMethod === 'credit' ? 'text-red-600' : 'text-slate-500'}`} />
                <span className="text-xs mt-2">Vente à Crédit</span>
              </button>

              {/* Paiement Mixte */}
              <button
                type="button"
                id="pm-split"
                onClick={() => setPaymentMethod('split')}
                className={`p-3 rounded-xl border text-left flex flex-col justify-between transition ${
                  paymentMethod === 'split'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-500/20 font-semibold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <Split className={`h-5 w-5 ${paymentMethod === 'split' ? 'text-indigo-600' : 'text-slate-500'}`} />
                <span className="text-xs mt-2">Paiement Mixte</span>
              </button>

              {/* Avoir / Bon d'achat */}
              <button
                type="button"
                id="pm-avoir"
                onClick={() => setPaymentMethod('avoir')}
                className={`p-3 rounded-xl border text-left flex flex-col justify-between transition ${
                  paymentMethod === 'avoir'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20 font-semibold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <Ticket className={`h-5 w-5 ${paymentMethod === 'avoir' ? 'text-emerald-600' : 'text-slate-500'}`} />
                <span className="text-xs mt-2">Avoir / Bon</span>
              </button>
            </div>
          </div>

          {/* Conditional Sub-panel based on chosen Payment Method */}
          {paymentMethod === 'cash' && (
            <div className="p-4 bg-blue-50/50 border border-blue-200 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-blue-950">Montant Reçu en Espèces :</label>
                <span className="text-xs text-blue-700">Calcul du rendu monnaie</span>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  id="input-received-cash"
                  type="number"
                  value={receivedAmount || ''}
                  onChange={(e) => setReceivedAmount(Number(e.target.value))}
                  className="w-full bg-white border border-blue-300 rounded-lg px-3 py-2 text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <span className="font-bold text-xs text-slate-700 shrink-0">{business.currency}</span>
              </div>

              {/* Rapid tender shortcuts */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {tenderShortcuts.map((val, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setReceivedAmount(val)}
                    className="px-2.5 py-1 text-xs font-semibold bg-white hover:bg-blue-50 border border-blue-200 rounded-md text-blue-900 transition shadow-2xs"
                  >
                    {val.toLocaleString()} {business.currency}
                  </button>
                ))}
              </div>

              {/* Rendu Monnaie / Change Breakdown */}
              <div className="pt-2.5 border-t border-blue-200/80 space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-slate-700">
                  <span>Somme d'achat (Total) :</span>
                  <span className="font-bold text-slate-900 font-mono">
                    {totalAmount.toLocaleString()} {business.currency}
                  </span>
                </div>
                <div className="flex items-center justify-between text-blue-950 font-semibold">
                  <span>Montant remis par le client :</span>
                  <span className="font-bold text-blue-900 font-mono">
                    {receivedAmount ? receivedAmount.toLocaleString() : 0} {business.currency}
                  </span>
                </div>
                <div className={`p-2.5 rounded-xl border flex items-center justify-between transition ${
                  receivedAmount < totalAmount
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : changeToReturn > 0
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    : 'bg-slate-100 border-slate-200 text-slate-700'
                }`}>
                  <span className="font-bold">
                    {receivedAmount < totalAmount ? 'Montant insuffisant (manque) :' : 'Monnaie à remettre au client :'}
                  </span>
                  <span className={`text-base font-black font-mono ${
                    receivedAmount < totalAmount
                      ? 'text-rose-600'
                      : changeToReturn > 0
                      ? 'text-emerald-700'
                      : 'text-slate-800'
                  }`}>
                    {receivedAmount < totalAmount
                      ? `${(totalAmount - receivedAmount).toLocaleString()} ${business.currency}`
                      : `${changeToReturn.toLocaleString()} ${business.currency}`
                    }
                  </span>
                </div>
              </div>

              {/* Change converted to Avoir toggle */}
              {changeToReturn > 0 && (
                <label className="flex items-center space-x-2 p-2.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={convertChangeToAvoir}
                    onChange={(e) => setConvertChangeToAvoir(e.target.checked)}
                    className="h-4 w-4 text-emerald-600 rounded"
                  />
                  <span>
                    Convertir le rendu ({changeToReturn.toLocaleString()} {business.currency}) en <strong>Avoir Client</strong> (ex: manque de monnaie pièce)
                  </span>
                </label>
              )}
            </div>
          )}

          {paymentMethod === 'avoir' && (
            <div className="p-4 bg-emerald-50/50 border border-emerald-200 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-emerald-950">Code ou N° du Bon d'Avoir :</label>
                <span className="text-[11px] text-emerald-700 font-bold">Déduction directe</span>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  id="input-avoir-code"
                  type="text"
                  placeholder="ex: AV-0001"
                  value={avoirCodeInput}
                  onChange={(e) => setAvoirCodeInput(e.target.value.toUpperCase())}
                  className="w-full bg-white border border-emerald-300 rounded-lg px-3 py-2 text-sm font-mono font-bold text-slate-900 uppercase focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Check avoir feedback */}
              {(() => {
                if (!avoirCodeInput.trim()) {
                  const activeAvoirs = avoirs.filter(a => a.statut === 'actif');
                  if (activeAvoirs.length > 0) {
                    return (
                      <div className="space-y-1.5 pt-1">
                        <span className="text-[11px] text-slate-500 font-medium">Bons actifs disponibles :</span>
                        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                          {activeAvoirs.map(a => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => setAvoirCodeInput(a.numero)}
                              className="px-2 py-1 bg-white hover:bg-emerald-100 border border-emerald-300 rounded text-[11px] font-mono font-bold text-emerald-900 transition"
                            >
                              {a.numero} ({a.montant.toLocaleString()} F)
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  }
                  return null;
                }

                const found = getAvoirByNumero(avoirCodeInput);
                if (!found) {
                  return (
                    <div className="text-xs text-red-600 flex items-center space-x-1 font-medium">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>Aucun avoir trouvé avec le code "{avoirCodeInput}".</span>
                    </div>
                  );
                }

                if (found.statut !== 'actif') {
                  return (
                    <div className="text-xs text-amber-700 flex items-center space-x-1 font-medium">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>Cet avoir n'est plus actif (statut: {found.statut}).</span>
                    </div>
                  );
                }

                const diff = found.montant - totalAmount;

                return (
                  <div className="p-2.5 rounded-lg bg-emerald-100/70 border border-emerald-300 text-xs space-y-1">
                    <div className="flex items-center justify-between font-bold text-emerald-950">
                      <span>✓ Avoir valide : {found.montant.toLocaleString()} {business.currency}</span>
                      {found.clientNom && <span className="text-slate-700">Client: {found.clientNom}</span>}
                    </div>
                    {diff >= 0 ? (
                      <p className="text-emerald-800">
                        Total panier couvert à 100%. {diff > 0 && `Un nouveau bon d'avoir de ${diff.toLocaleString()} ${business.currency} sera émis pour le reliquat restant.`}
                      </p>
                    ) : (
                      <p className="text-amber-800 font-bold">
                        Avoir inférieur au total. Reste à payer : {Math.abs(diff).toLocaleString()} {business.currency}. (Utilisez le paiement mixte si nécessaire).
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {paymentMethod === 'split' && (
            <div className="p-4 bg-indigo-50/50 border border-indigo-200 rounded-xl space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-indigo-950">Ventilation du paiement :</p>
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                  (splitCash + splitMobile + splitCredit) === totalAmount ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                }`}>
                  Reste : {Math.max(0, totalAmount - (splitCash + splitMobile + splitCredit)).toLocaleString()} {business.currency}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-indigo-900 font-medium mb-1">Espèces (Cash) :</label>
                  <input
                    type="number"
                    value={splitCash}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value));
                      setSplitCash(val);
                    }}
                    className="w-full bg-white border border-indigo-300 rounded-lg px-2.5 py-1.5 font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-indigo-900 font-medium mb-1">Mobile Money :</label>
                  <input
                    type="number"
                    value={splitMobile}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value));
                      setSplitMobile(val);
                    }}
                    className="w-full bg-white border border-indigo-300 rounded-lg px-2.5 py-1.5 font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-red-900 font-medium mb-1">Part à Crédit :</label>
                  <input
                    type="number"
                    value={splitCredit}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value));
                      setSplitCredit(val);
                    }}
                    placeholder="0"
                    className="w-full bg-white border border-red-300 rounded-lg px-2.5 py-1.5 font-bold text-red-700"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center space-x-2">
                  <span className="text-slate-600 text-[11px]">Opérateur Mobile :</span>
                  <select
                    value={splitMobileType}
                    onChange={(e) => setSplitMobileType(e.target.value as any)}
                    className="bg-white border border-indigo-300 rounded px-2 py-1 text-xs font-medium"
                  >
                    <option value="orangeMoney">Orange Money (OM)</option>
                    <option value="moovMoney">Moov Money</option>
                    <option value="waveCoris">Wave / Coris</option>
                  </select>
                </div>
                {splitCredit > 0 && (
                  <span className="text-[11px] text-red-600 font-bold bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                    Crédit déduit : {splitCredit.toLocaleString()} {business.currency}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Customer Selection Box */}
          <div className="border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Client (Facultatif ou Obligatoire pour Crédit)
              </label>
              <button
                type="button"
                onClick={() => setShowAddCustomer(!showAddCustomer)}
                className="text-xs text-blue-600 hover:text-blue-700 font-semibold flex items-center space-x-1"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Nouveau Client</span>
              </button>
            </div>

            {showAddCustomer && (
              <form onSubmit={handleQuickAddCustomer} className="p-3 bg-slate-50 border border-slate-200 rounded-xl mb-3 space-y-2">
                <p className="text-xs font-bold text-slate-800">Ajout rapide de client :</p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Nom du client (ex: M. Kaboré)"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800"
                    required
                  />
                  <input
                    type="tel"
                    placeholder="Tél: +226 70..."
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800"
                    required
                  />
                </div>
                <div className="flex justify-end space-x-2">
                  <button
                    type="button"
                    onClick={() => setShowAddCustomer(false)}
                    className="px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-200 rounded"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1 bg-blue-600 text-white text-xs font-semibold rounded hover:bg-blue-700"
                  >
                    Enregistrer & Sélectionner
                  </button>
                </div>
              </form>
            )}

            <select
              id="select-customer-pos"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Client Comptoir (Anonyme)</option>
              {customers.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.phone}) {c.totalDebt > 0 ? `— Dette en cours : ${c.totalDebt.toLocaleString()} ${business.currency}` : ''}
                </option>
              ))}
            </select>

            {selectedCustomer && selectedCustomer.totalDebt > 0 && (
              <div className="mt-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center justify-between">
                <div>
                  <p className="font-semibold">⚠️ Attention : Client avec dette active</p>
                  <p className="text-[11px] text-amber-700">Solde dû actuel : {selectedCustomer.totalDebt.toLocaleString()} {business.currency}</p>
                </div>
                {selectedCustomer.dueDate && (
                  <span className="text-[10px] bg-amber-200 text-amber-900 px-2 py-0.5 rounded font-mono">
                    Échéance: {selectedCustomer.dueDate}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Notes / Reference */}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Note ou Référence transaction (Facultatif)
            </label>
            <input
              type="text"
              placeholder="Ex: Réf Orange Money #928374..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-800"
            />
          </div>

          {/* Option d'impression du ticket */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <div className="p-1.5 bg-blue-100 text-blue-700 rounded-lg shrink-0">
                <Printer className="h-4 w-4" />
              </div>
              <div>
                <span className="text-xs font-bold text-slate-800 block">Impression automatique du ticket</span>
                <span className="text-[10px] text-slate-500">Imprimer le reçu thermique ou système dès la validation</span>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={autoPrintReceipt}
                onChange={(e) => {
                  setAutoPrintReceipt(e.target.checked);
                  localStorage.setItem('bizpilot_autoprint_receipt', String(e.target.checked));
                }}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
              <span className="ml-2 text-[11px] font-bold text-slate-700">
                {autoPrintReceipt ? 'Oui' : 'Non'}
              </span>
            </label>
          </div>

        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-xl transition text-center cursor-pointer order-3 sm:order-1"
          >
            Retour au panier
          </button>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end order-1 sm:order-2 flex-wrap sm:flex-nowrap">
            {/* Valider Sans Imprimer button */}
            <button
              type="button"
              id="btn-confirm-pos-sale-no-print"
              disabled={isSubmitting}
              onClick={() => handleValidate(false)}
              className="flex-1 sm:flex-initial px-3.5 py-2.5 bg-white hover:bg-emerald-50 active:bg-emerald-100 text-slate-800 border-2 border-emerald-500/60 hover:border-emerald-600 disabled:opacity-50 text-xs sm:text-sm font-black rounded-xl shadow-xs flex items-center justify-center space-x-1.5 transition cursor-pointer"
              title="Enregistrer et décharger le stock immédiatement sans lancer d'impression"
            >
              <Check className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Valider sans imprimer</span>
            </button>

            {/* Encaisser & Imprimer button */}
            <button
              type="button"
              id="btn-confirm-pos-sale"
              disabled={isSubmitting}
              onClick={() => handleValidate(true)}
              className="flex-1 sm:flex-initial px-4 sm:px-5 py-2.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs flex items-center justify-center space-x-2 transition cursor-pointer"
              title="Valider la vente et lancer l'impression du ticket de caisse"
            >
              <Printer className="h-4 w-4 shrink-0" />
              <span>{isSubmitting ? 'Validation...' : 'Encaisser & Imprimer'}</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
