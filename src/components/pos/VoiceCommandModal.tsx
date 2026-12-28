import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  X,
  Trash2,
  Radio,
  ShoppingBag,
  Zap,
  Play,
  Send,
  Copy,
  RefreshCw,
  Lock,
  Search,
  ChevronDown,
  ChevronUp,
  Printer,
  CreditCard,
  Loader2,
  Check,
} from 'lucide-react';
import { CartItem, PaymentMethod, Product } from '../../types';
import {
  parseCompoundVoiceCommands,
  parseVoiceWithGemini,
  isSpeechRecognitionSupported,
  speakFeedback,
  VoiceCommandResult,
} from '../../lib/voiceCommandService';
import { soundEffects } from '../../lib/sound';

export interface VoiceCheckoutOptions {
  paymentMethod?: PaymentMethod;
  receivedAmount?: number;
  shouldPrint?: boolean;
}

interface VoiceCommandModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  cartItems: CartItem[];
  cartTotal: number;
  currency: string;
  hasLastSale: boolean;
  onAddToCart: (product: Product, quantity: number) => void;
  onRemoveFromCart: (productId: string) => void;
  onClearCart: () => void;
  onCheckout: (options?: VoiceCheckoutOptions) => void;
  onDirectValidate: (options: {
    paymentMethod: PaymentMethod;
    receivedAmount?: number;
    shouldPrint: boolean;
  }) => Promise<void>;
  onPrintLastReceipt: () => void;
  voiceTtsEnabled: boolean;
  setVoiceTtsEnabled: (enabled: boolean) => void;
  continuousMode: boolean;
  setContinuousMode: (continuous: boolean) => void;
}

export interface VoiceLogItem {
  id: string;
  timestamp: string;
  transcript: string;
  success: boolean;
  message: string;
  product?: Product | null;
  quantity?: number;
  viaAi?: boolean;
}

export const VoiceCommandModal: React.FC<VoiceCommandModalProps> = ({
  isOpen,
  onClose,
  products,
  cartItems,
  cartTotal,
  currency,
  hasLastSale,
  onAddToCart,
  onRemoveFromCart,
  onClearCart,
  onCheckout,
  onDirectValidate,
  onPrintLastReceipt,
  voiceTtsEnabled,
  setVoiceTtsEnabled,
  continuousMode,
  setContinuousMode,
}) => {
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastResult, setLastResult] = useState<VoiceCommandResult | null>(null);
  const [voiceLogs, setVoiceLogs] = useState<VoiceLogItem[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPermissionDenied, setIsPermissionDenied] = useState<boolean>(false);
  const [manualInput, setManualInput] = useState('');
  const [showExamples, setShowExamples] = useState(false);
  const [showAllSamples, setShowAllSamples] = useState(false);
  const [sampleFilter, setSampleFilter] = useState('');
  const [isSupported, setIsSupported] = useState(true);
  const [aiFallbackEnabled, setAiFallbackEnabled] = useState(true);
  const [isAiParsing, setIsAiParsing] = useState(false);
  const [isValidatingSale, setIsValidatingSale] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const recognitionRef = useRef<any>(null);
  const restartTimerRef = useRef<any>(null);
  const latestTranscriptRef = useRef<string>('');
  const lastSpeechExecRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const isContinuousActiveRef = useRef<boolean>(continuousMode);
  const isValidatingRef = useRef<boolean>(false);
  isContinuousActiveRef.current = continuousMode;

  // Keep fresh snapshot of cart presence inside async speech callbacks
  const hasCartItemsRef = useRef<boolean>(cartItems.length > 0);
  hasCartItemsRef.current = cartItems.length > 0;

  const stopListening = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {}
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  const applyCommandResults = useCallback(
    async (
      results: VoiceCommandResult[],
      originalTranscript: string,
      viaAi: boolean,
      customConfirmation?: string
    ) => {
      if (results.length === 0) return;

      const spokenMessages: string[] = [];
      let addedCountInBatch = 0;

      for (const result of results) {
        if (!result.success) continue;

        if (result.intent === 'add_product' && result.matchedProduct) {
          soundEffects.playBarcodeBeep();
          onAddToCart(result.matchedProduct, result.quantity);
          addedCountInBatch++;
          hasCartItemsRef.current = true;
          spokenMessages.push(`${result.quantity} ${result.matchedProduct.name} ajouté`);
        } else if (result.intent === 'remove_product' && result.matchedProduct) {
          soundEffects.playBarcodeBeep();
          onRemoveFromCart(result.matchedProduct.id);
          spokenMessages.push(`${result.matchedProduct.name} retiré`);
        } else if (result.intent === 'clear_cart') {
          soundEffects.playCashDrawerSound();
          onClearCart();
          hasCartItemsRef.current = false;
          spokenMessages.push('Panier vidé');
        } else if (result.intent === 'checkout') {
          if (!hasCartItemsRef.current && addedCountInBatch === 0) {
            soundEffects.playBarcodeError();
            setLastResult({
              ...result,
              success: false,
              message: "Le panier est vide. Ajoutez d'abord au moins un article.",
            });
            speakFeedback("Le panier est vide.", voiceTtsEnabled);
            return;
          }
          soundEffects.playSaleChime();
          stopListening();
          speakFeedback('Passage au règlement', voiceTtsEnabled);
          onCheckout({
            paymentMethod: result.paymentMethod,
            receivedAmount: result.receivedAmount,
          });
          return;
        } else if (result.intent === 'validate_and_print' || result.intent === 'validate_no_print') {
          if (!hasCartItemsRef.current && addedCountInBatch === 0) {
            if (result.intent === 'validate_and_print' && hasLastSale) {
              stopListening();
              onPrintLastReceipt();
              speakFeedback('Impression du dernier reçu', voiceTtsEnabled);
              return;
            }
            soundEffects.playBarcodeError();
            setLastResult({
              ...result,
              success: false,
              message: "Impossible de valider : le panier est vide.",
            });
            speakFeedback('Le panier est vide', voiceTtsEnabled);
            return;
          }

          if (isValidatingRef.current) return;
          isValidatingRef.current = true;
          setIsValidatingSale(true);
          try {
            stopListening();
            const shouldPrint = result.intent === 'validate_and_print';
            await onDirectValidate({
              paymentMethod: result.paymentMethod || 'cash',
              receivedAmount: result.receivedAmount,
              shouldPrint,
            });
            soundEffects.playSaleChime();
            speakFeedback(
              shouldPrint ? 'Vente validée et impression lancée' : 'Vente validée sans impression',
              voiceTtsEnabled
            );
            return;
          } catch (err: any) {
            soundEffects.playBarcodeError();
            setLastResult({
              ...result,
              success: false,
              message: err?.message || 'Erreur lors de la validation de la vente.',
            });
            speakFeedback(err?.message || 'Erreur de validation', voiceTtsEnabled);
            return;
          } finally {
            isValidatingRef.current = false;
            setIsValidatingSale(false);
          }
        } else if (result.intent === 'print_receipt') {
          if (hasLastSale) {
            stopListening();
            onPrintLastReceipt();
            speakFeedback('Ouverture et impression du ticket', voiceTtsEnabled);
            return;
          }
          if (hasCartItemsRef.current || addedCountInBatch > 0) {
            if (isValidatingRef.current) return;
            isValidatingRef.current = true;
            setIsValidatingSale(true);
            try {
              stopListening();
              await onDirectValidate({
                paymentMethod: result.paymentMethod || 'cash',
                receivedAmount: result.receivedAmount,
                shouldPrint: true,
              });
              soundEffects.playSaleChime();
              speakFeedback('Vente validée et ticket envoyé à l’impression', voiceTtsEnabled);
              return;
            } finally {
              isValidatingRef.current = false;
              setIsValidatingSale(false);
            }
          }
          soundEffects.playBarcodeError();
          setLastResult({
            ...result,
            success: false,
            message: 'Aucun ticket récent ni panier à imprimer.',
          });
          speakFeedback('Aucun ticket à imprimer', voiceTtsEnabled);
          return;
        }
      }

      const succeeded = results.filter((r) => r.success);
      const failed = results.filter((r) => !r.success);

      const summaryMessage =
        succeeded.length > 0
          ? customConfirmation || succeeded.map((r) => r.message).join(' • ')
          : failed[0]?.message || 'Commande non reconnue.';

      const finalSuccess = succeeded.length > 0;
      const summaryResult: VoiceCommandResult = {
        ...(succeeded[succeeded.length - 1] || results[0]),
        rawTranscript: originalTranscript,
        success: finalSuccess,
        message: summaryMessage,
      };
      setLastResult(summaryResult);

      const logItem: VoiceLogItem = {
        id: `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        timestamp: new Date().toLocaleTimeString('fr-FR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        transcript: originalTranscript,
        success: finalSuccess,
        message: summaryMessage,
        product: summaryResult.matchedProduct,
        quantity: summaryResult.quantity,
        viaAi,
      };
      setVoiceLogs((prev) => [logItem, ...prev].slice(0, 15));

      if (finalSuccess) {
        speakFeedback(
          customConfirmation || spokenMessages.join(', ') || summaryMessage,
          voiceTtsEnabled
        );
      } else {
        soundEffects.playBarcodeError();
        speakFeedback(summaryMessage, voiceTtsEnabled);
      }
    },
    [
      hasLastSale,
      onAddToCart,
      onCheckout,
      onClearCart,
      onDirectValidate,
      onPrintLastReceipt,
      onRemoveFromCart,
      stopListening,
      voiceTtsEnabled,
    ]
  );

  const handleExecuteVoiceCommand = useCallback(
    async (transcript: string, source: 'speech' | 'manual' = 'manual') => {
      const trimmed = (transcript || '').trim();
      if (!trimmed) return;

      // Only guard rapid duplicate emissions from the browser speech engine (< 900ms)
      if (source === 'speech') {
        const now = Date.now();
        if (
          trimmed.toLowerCase() === lastSpeechExecRef.current.text.toLowerCase() &&
          now - lastSpeechExecRef.current.at < 900
        ) {
          return;
        }
        lastSpeechExecRef.current = { text: trimmed, at: now };
      }

      setErrorMessage(null);

      // 1. Instant local compound parser (0ms)
      const localResults = parseCompoundVoiceCommands(trimmed, products);
      const hasAtLeastOneSuccess = localResults.some((r) => r.success);
      const hasUnresolvedClause = localResults.some((r) => !r.success);

      // 2. If completely unresolved or partially unresolved and Gemini AI fallback is enabled
      if ((!hasAtLeastOneSuccess || hasUnresolvedClause) && aiFallbackEnabled && navigator.onLine) {
        setIsAiParsing(true);
        try {
          const geminiParsed = await parseVoiceWithGemini(
            trimmed,
            products,
            hasCartItemsRef.current
          );
          if (geminiParsed.results.some((r) => r.success)) {
            await applyCommandResults(
              geminiParsed.results,
              trimmed,
              true,
              geminiParsed.spokenConfirmation
            );
            return;
          }
        } catch (aiErr: any) {
          // If local parser had zero hits, show Gemini error transparently
          if (!hasAtLeastOneSuccess) {
            setErrorMessage(aiErr?.message || 'Erreur lors de l’analyse vocale Gemini.');
          }
        } finally {
          setIsAiParsing(false);
        }
      }

      await applyCommandResults(localResults, trimmed, false);
    },
    [aiFallbackEnabled, applyCommandResults, products]
  );

  const startListening = useCallback(() => {
    setErrorMessage(null);
    setIsPermissionDenied(false);
    setInterimTranscript('');
    latestTranscriptRef.current = '';
    lastSpeechExecRef.current = { text: '', at: 0 };

    if (!isSpeechRecognitionSupported()) {
      setErrorMessage('La reconnaissance vocale nécessite Google Chrome, Microsoft Edge ou Safari.');
      return;
    }

    try {
      const SpeechRecognition =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRecognition) return;

      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
      }

      const recognition = new SpeechRecognition();
      recognition.lang = 'fr-FR';
      recognition.continuous = isContinuousActiveRef.current;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
        setErrorMessage(null);
        setIsPermissionDenied(false);
      };

      recognition.onresult = (event: any) => {
        let currentInterim = '';
        let finalPhrase = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const transcriptChunk = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalPhrase += transcriptChunk;
          } else {
            currentInterim += transcriptChunk;
          }
        }

        const candidate = finalPhrase.trim() || currentInterim.trim();
        if (candidate) {
          latestTranscriptRef.current = candidate;
        }

        if (currentInterim) {
          setInterimTranscript(currentInterim);
        }

        if (finalPhrase.trim()) {
          latestTranscriptRef.current = '';
          setInterimTranscript('');
          void handleExecuteVoiceCommand(finalPhrase.trim(), 'speech');
        }
      };

      recognition.onerror = (event: any) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setIsPermissionDenied(true);
          setErrorMessage("L'accès au microphone est actuellement bloqué par le navigateur.");
          setIsListening(false);
        } else if (event.error === 'no-speech') {
          // Normal silence between sentences
        } else if (event.error !== 'aborted') {
          setErrorMessage(`Signal audio : ${event.error}`);
          setIsListening(false);
        }
      };

      recognition.onend = () => {
        const leftover = latestTranscriptRef.current.trim();
        if (leftover) {
          latestTranscriptRef.current = '';
          setInterimTranscript('');
          void handleExecuteVoiceCommand(leftover, 'speech');
        }

        if (isContinuousActiveRef.current && isOpen) {
          restartTimerRef.current = setTimeout(() => {
            try {
              recognition.start();
            } catch {
              setIsListening(false);
            }
          }, 300);
        } else {
          setIsListening(false);
        }
      };

      recognition.start();
      recognitionRef.current = recognition;
    } catch (err: any) {
      if (err.name === 'NotAllowedError' || err.message?.includes('denied')) {
        setIsPermissionDenied(true);
        setErrorMessage("L'accès au microphone a été refusé.");
      } else {
        setErrorMessage("Cliquez sur le micro pour lancer l'écoute.");
      }
      setIsListening(false);
    }
  }, [handleExecuteVoiceCommand, isOpen]);

  useEffect(() => {
    setIsSupported(isSpeechRecognitionSupported());
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopListening();
    }
  }, [isOpen, stopListening]);

  const handleToggleListening = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href).catch(() => null);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    const phrase = manualInput.trim();
    setManualInput('');
    void handleExecuteVoiceCommand(phrase, 'manual');
  };

  const handleQuickDirectAction = async (shouldPrint: boolean) => {
    if (cartItems.length === 0 || isValidatingRef.current) return;
    isValidatingRef.current = true;
    setIsValidatingSale(true);
    try {
      stopListening();
      await onDirectValidate({
        paymentMethod: 'cash',
        receivedAmount: cartTotal,
        shouldPrint,
      });
      soundEffects.playSaleChime();
      speakFeedback(
        shouldPrint ? 'Vente validée et impression lancée' : 'Vente validée sans impression',
        voiceTtsEnabled
      );
    } catch (err: any) {
      setErrorMessage(err?.message || 'Erreur lors de la validation.');
    } finally {
      isValidatingRef.current = false;
      setIsValidatingSale(false);
    }
  };

  const activeCatalogProducts = useMemo(() => products.filter((p) => !p.archived), [products]);

  const sampleProducts = useMemo(() => {
    let list = activeCatalogProducts;
    if (sampleFilter.trim()) {
      const q = sampleFilter.toLowerCase().trim();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.sku && p.sku.toLowerCase().includes(q)) ||
          (p.category && p.category.toLowerCase().includes(q))
      );
    }
    return showAllSamples ? list : list.slice(0, 8);
  }, [activeCatalogProducts, showAllSamples, sampleFilter]);

  const totalItemsInCart = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
          <div className="flex items-center space-x-3">
            <div
              className={`p-2.5 rounded-2xl transition-all ${
                isListening ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30' : 'bg-slate-800 text-rose-400'
              }`}
            >
              <Mic className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="font-bold text-white text-base sm:text-lg">
                  Vente Vocale, Validation & Impression
                </h3>
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${
                    isListening ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {isListening ? 'Micro actif' : 'En pause'}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Dictez vos articles, le mode de paiement, la validation et l’impression du ticket ({activeCatalogProducts.length} articles)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopListening();
              onClose();
            }}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-full transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Main Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {!isSupported && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                Votre navigateur ne prend pas en charge la dictée vocale directe. Utilisez la saisie rapide ci-dessous ou Google Chrome / Edge.
              </span>
            </div>
          )}

          {/* Permission Denied Recovery Banner */}
          {isPermissionDenied && (
            <div className="p-4 bg-amber-50 border border-amber-300 rounded-2xl space-y-3 text-amber-900 text-xs">
              <div className="flex items-start space-x-2.5">
                <Lock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-sm text-amber-950">
                    Autorisation du microphone requise
                  </p>
                  <p className="mt-1 text-amber-800 leading-relaxed">
                    Autorisez le micro via l'icône de cadenas de votre navigateur ou ouvrez l'application dans un onglet dédié.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="px-3 py-2 bg-amber-700 hover:bg-amber-800 text-white font-bold rounded-xl flex items-center justify-center space-x-1.5 transition cursor-pointer"
                >
                  {copiedUrl ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{copiedUrl ? 'Lien copié !' : 'Copier le lien de la caisse'}</span>
                </button>

                <button
                  type="button"
                  onClick={startListening}
                  className="px-3 py-2 bg-white hover:bg-amber-100 border border-amber-400 text-amber-900 font-bold rounded-xl flex items-center justify-center space-x-1.5 transition cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4 text-amber-700" />
                  <span>Réessayer le micro</span>
                </button>
              </div>
            </div>
          )}

          {/* Live Cart Summary & Direct Validation/Print Controls */}
          <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShoppingBag className="h-4 w-4 text-blue-600 shrink-0" />
                <span className="text-xs font-bold text-slate-900">
                  Panier caisse ({totalItemsInCart} article{totalItemsInCart > 1 ? 's' : ''})
                </span>
              </div>
              <span className="font-mono font-extrabold text-sm text-blue-700 tabular-nums">
                {cartTotal.toLocaleString('fr-FR')} {currency}
              </span>
            </div>

            {cartItems.length > 0 ? (
              <>
                <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                  {cartItems.map((item) => (
                    <span
                      key={item.product.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-800"
                    >
                      <span className="font-mono font-bold text-blue-700">{item.quantity}×</span>
                      <span className="truncate max-w-[140px]">{item.product.name}</span>
                      <span className="font-mono text-slate-500">
                        {(item.unitPrice * item.quantity).toLocaleString('fr-FR')}
                      </span>
                    </span>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isValidatingSale}
                    onClick={() => handleQuickDirectAction(true)}
                    className="px-3 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    {isValidatingSale ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
                    <span>Valider & Imprimer</span>
                  </button>

                  <button
                    type="button"
                    disabled={isValidatingSale}
                    onClick={() => handleQuickDirectAction(false)}
                    className="px-3 py-2 bg-white hover:bg-emerald-50 border border-emerald-500 text-emerald-800 disabled:opacity-50 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Valider sans ticket</span>
                  </button>

                  <button
                    type="button"
                    disabled={isValidatingSale}
                    onClick={() => {
                      stopListening();
                      onCheckout();
                    }}
                    className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>Mode de paiement...</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>Dictez vos premiers articles ou testez en 1 clic ci-dessous.</span>
                {hasLastSale && (
                  <button
                    type="button"
                    onClick={() => {
                      stopListening();
                      onPrintLastReceipt();
                    }}
                    className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Printer className="h-3 w-3" />
                    <span>Réimprimer dernier reçu</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Interactive Microphone Center */}
          <div className="flex flex-col items-center justify-center pt-1 pb-1">
            <div className="relative flex items-center justify-center">
              {isListening && (
                <div className="absolute w-32 h-32 rounded-full bg-rose-500/20 animate-ping pointer-events-none" />
              )}

              <button
                type="button"
                onClick={handleToggleListening}
                className={`relative z-10 w-22 h-22 rounded-full flex flex-col items-center justify-center shadow-lg transition-all duration-200 active:scale-95 cursor-pointer ${
                  isListening
                    ? 'bg-rose-600 text-white ring-4 ring-rose-200 hover:bg-rose-700'
                    : 'bg-slate-900 text-white hover:bg-slate-800 ring-4 ring-slate-100'
                }`}
              >
                {isListening ? (
                  <>
                    <Mic className="h-8 w-8" />
                    <span className="text-[10px] font-bold mt-1 tracking-wider uppercase">Écoute...</span>
                  </>
                ) : (
                  <>
                    <MicOff className="h-8 w-8 text-slate-300" />
                    <span className="text-[10px] font-bold mt-1 tracking-wider uppercase text-slate-300">Activer</span>
                  </>
                )}
              </button>
            </div>

            {/* Live Interim Transcript / AI Status / Result Display */}
            <div className="w-full mt-3 min-h-[54px] bg-slate-50 border border-slate-200 rounded-2xl p-3 flex items-center justify-center text-center">
              {isAiParsing ? (
                <div className="flex items-center space-x-2 text-blue-700 text-xs font-semibold">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span>Analyse intelligente Gemini en cours...</span>
                </div>
              ) : errorMessage && !isPermissionDenied ? (
                <div className="flex items-center space-x-2 text-rose-600 text-xs font-semibold">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              ) : interimTranscript ? (
                <div className="flex items-center space-x-2 text-slate-900 text-sm font-bold">
                  <span className="text-rose-600">●</span>
                  <span>« {interimTranscript} »</span>
                </div>
              ) : lastResult ? (
                <div
                  className={`text-xs font-semibold flex items-center space-x-2 ${
                    lastResult.success ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {lastResult.success ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                  )}
                  <span>{lastResult.message}</span>
                </div>
              ) : (
                <span className="text-xs text-slate-500">
                  Ex : « 2 savons curcuma et 1 parfum sahel puis valider et imprimer »
                </span>
              )}
            </div>
          </div>

          {/* Instant 1-Click Test Shortcuts from Real Inventory */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-bold text-slate-800 flex items-center space-x-1.5">
                <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                <span>Actions & Articles rapides ({activeCatalogProducts.length}) :</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAllSamples(!showAllSamples)}
                className="text-[10px] font-bold text-blue-700 hover:text-blue-900 flex items-center space-x-0.5 cursor-pointer"
              >
                <span>{showAllSamples ? 'Réduire' : `Voir tout (${activeCatalogProducts.length})`}</span>
                {showAllSamples ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            </div>

            {showAllSamples && (
              <div className="relative">
                <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filtrer parmi tous les articles..."
                  value={sampleFilter}
                  onChange={(e) => setSampleFilter(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
              {sampleProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void handleExecuteVoiceCommand(`ajoute 1 ${p.name}`, 'manual')}
                  className="px-2.5 py-1 bg-white hover:bg-blue-50 text-slate-800 border border-slate-200 rounded-lg text-xs font-semibold transition flex items-center space-x-1 cursor-pointer"
                >
                  <Play className="h-2.5 w-2.5 text-blue-600 fill-current" />
                  <span className="truncate max-w-[140px]">+1 {p.name}</span>
                </button>
              ))}

              <button
                type="button"
                onClick={() => void handleExecuteVoiceCommand('vider le panier', 'manual')}
                className="px-2.5 py-1 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold transition flex items-center space-x-1 cursor-pointer"
              >
                <Trash2 className="h-2.5 w-2.5 text-rose-600" />
                <span>Vider panier</span>
              </button>

              <button
                type="button"
                onClick={() => void handleExecuteVoiceCommand('valider et imprimer', 'manual')}
                className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold transition flex items-center space-x-1 cursor-pointer"
              >
                <Printer className="h-2.5 w-2.5 text-emerald-600" />
                <span>Valider & Imprimer</span>
              </button>
            </div>
          </div>

          {/* Manual Command Input */}
          <form onSubmit={handleManualSubmit} className="relative">
            <input
              type="text"
              placeholder="Saisir ou tester une phrase complète (ex: 2 savons puis orange money)..."
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-xl pl-3 pr-24 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
            />
            <button
              type="submit"
              disabled={!manualInput.trim() || isAiParsing}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded-lg text-xs font-bold transition flex items-center space-x-1 cursor-pointer"
            >
              <span>Exécuter</span>
              <Send className="h-3 w-3" />
            </button>
          </form>

          {/* Options Bar: Continuous, TTS, Gemini Fast Assist */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 bg-slate-50 rounded-2xl border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => {
                const nextVal = !continuousMode;
                setContinuousMode(nextVal);
                if (isListening) {
                  stopListening();
                  setTimeout(() => startListening(), 200);
                }
              }}
              className={`flex items-center justify-between p-2 rounded-xl border transition cursor-pointer ${
                continuousMode
                  ? 'bg-rose-50 border-rose-300 text-rose-900 font-bold'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center space-x-2 text-left min-w-0">
                <Radio className={`h-4 w-4 shrink-0 ${continuousMode ? 'text-rose-600' : 'text-slate-400'}`} />
                <div className="min-w-0">
                  <div className="font-bold leading-tight truncate">Mains-libres</div>
                  <div className="text-[10px] text-slate-500 font-normal truncate">Écoute continue</div>
                </div>
              </div>
              <span
                className={`w-3 h-3 rounded-full border shrink-0 ${
                  continuousMode ? 'bg-rose-500 border-rose-600' : 'bg-slate-200 border-slate-300'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => setVoiceTtsEnabled(!voiceTtsEnabled)}
              className={`flex items-center justify-between p-2 rounded-xl border transition cursor-pointer ${
                voiceTtsEnabled
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-900 font-bold'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center space-x-2 text-left min-w-0">
                {voiceTtsEnabled ? (
                  <Volume2 className="h-4 w-4 text-indigo-600 shrink-0" />
                ) : (
                  <VolumeX className="h-4 w-4 text-slate-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-bold leading-tight truncate">Voix retour</div>
                  <div className="text-[10px] text-slate-500 font-normal truncate">Confirmation audio</div>
                </div>
              </div>
              <span
                className={`w-3 h-3 rounded-full border shrink-0 ${
                  voiceTtsEnabled ? 'bg-indigo-500 border-indigo-600' : 'bg-slate-200 border-slate-300'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => setAiFallbackEnabled(!aiFallbackEnabled)}
              className={`flex items-center justify-between p-2 rounded-xl border transition cursor-pointer ${
                aiFallbackEnabled
                  ? 'bg-blue-50 border-blue-300 text-blue-900 font-bold'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center space-x-2 text-left min-w-0">
                <Sparkles className={`h-4 w-4 shrink-0 ${aiFallbackEnabled ? 'text-blue-600' : 'text-slate-400'}`} />
                <div className="min-w-0">
                  <div className="font-bold leading-tight truncate">Relais Gemini</div>
                  <div className="text-[10px] text-slate-500 font-normal truncate">Phrases complexes</div>
                </div>
              </div>
              <span
                className={`w-3 h-3 rounded-full border shrink-0 ${
                  aiFallbackEnabled ? 'bg-blue-600 border-blue-700' : 'bg-slate-200 border-slate-300'
                }`}
              />
            </button>
          </div>

          {/* Guide & Examples Accordion */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowExamples(!showExamples)}
              className="w-full px-4 py-2 bg-white hover:bg-slate-50 flex items-center justify-between text-xs font-bold text-slate-700 transition cursor-pointer"
            >
              <div className="flex items-center space-x-2">
                <HelpCircle className="h-4 w-4 text-blue-600" />
                <span>Exemples : dictée, paiement, validation & impression</span>
              </div>
              <span className="text-[10px] bg-slate-100 px-2 py-0.5 rounded-md text-slate-500">
                {showExamples ? 'Masquer' : 'Afficher'}
              </span>
            </button>

            {showExamples && (
              <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-2 text-xs">
                <div>
                  <div className="font-semibold text-slate-800 mb-1">Vente multi-articles & validation :</div>
                  <div className="flex flex-wrap gap-1">
                    {[
                      'Ajoute 2 robes koko dunda',
                      '3 savons curcuma et 1 parfum sahel',
                      'Encaisser par Orange Money',
                      'Payer en espèces avec 5000 et imprimer',
                      'Valider sans imprimer',
                      'Imprimer le ticket',
                      'Vider le panier',
                    ].map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => void handleExecuteVoiceCommand(ex, 'manual')}
                        className="px-2 py-0.5 bg-white hover:bg-blue-50 hover:text-blue-700 border border-slate-200 rounded-lg text-slate-600 font-medium transition cursor-pointer text-left"
                      >
                        « {ex} »
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Real-time Voice Activity Log */}
          {voiceLogs.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <h4 className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Journal vocal ({voiceLogs.length})
                </h4>
                <button
                  type="button"
                  onClick={() => setVoiceLogs([])}
                  className="text-[10px] text-slate-400 hover:text-slate-600 flex items-center space-x-1 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Effacer</span>
                </button>
              </div>

              <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                {voiceLogs.map((log) => (
                  <div
                    key={log.id}
                    className={`p-2 rounded-xl border flex items-center justify-between text-xs ${
                      log.success
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                        : 'bg-rose-50/70 border-rose-200 text-rose-950'
                    }`}
                  >
                    <div className="flex items-center space-x-2 min-w-0">
                      <div
                        className={`p-1 rounded-lg shrink-0 ${
                          log.success ? 'bg-emerald-200 text-emerald-800' : 'bg-rose-200 text-rose-800'
                        }`}
                      >
                        {log.success ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold truncate">
                          « {log.transcript} » {log.viaAi ? '• IA' : ''}
                        </div>
                        <div className="text-[10px] opacity-80 truncate">{log.message}</div>
                      </div>
                    </div>
                    <span className="text-[10px] opacity-60 font-mono shrink-0 ml-2">{log.timestamp}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <div className="text-[11px] text-slate-500 flex items-center space-x-1.5">
            <Zap className="h-3.5 w-3.5 text-amber-500 shrink-0" />
            <span>
              Raccourci : <strong>Alt + V</strong> ou <strong>Ctrl + M</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              stopListening();
              onClose();
            }}
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};
