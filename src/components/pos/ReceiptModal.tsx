import React, { useState, useEffect } from 'react';
import { Sale, Business } from '../../types';
import { 
  X, 
  Printer, 
  Share2, 
  CheckCircle, 
  MessageCircle, 
  Download,
  Calendar,
  User,
  CreditCard,
  Phone,
  Bluetooth,
  Wifi,
  AlertCircle,
  Check,
  Unlock,
  RotateCcw,
  ExternalLink,
  FileText,
  Usb,
  Ticket
} from 'lucide-react';
import { blePrinter, EscPosEncoder } from '../../lib/blePrinter';
import { cashDrawerService } from '../../lib/cashDrawerService';
import { qzTrayService } from '../../lib/qzTrayService';
import { CancelSaleModal } from './CancelSaleModal';
import { 
  printReceipt, 
  downloadReceipt, 
  openReceiptInNewTab, 
  generateReceiptHtml,
  printAvoirEscPos,
  printAvoir
} from '../../lib/receiptPrinter';
import { Avoir } from '../../types';

interface ReceiptModalProps {
  sale: Sale;
  business: Business;
  onClose: () => void;
  onCancelSale?: (saleId: string, reason: string) => Promise<void>;
  autoPrint?: boolean;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ sale, business, onClose, onCancelSale, autoPrint = false }) => {
  const [isBlePrinting, setIsBlePrinting] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isDrawerOpening, setIsDrawerOpening] = useState(false);
  const [bleStatus, setBleStatus] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [printFallback, setPrintFallback] = useState<{ blobUrl?: string; message?: string } | null>(null);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [bleDeviceName, setBleDeviceName] = useState<string | null>(blePrinter.getActiveConnectedDeviceName());
  const [autoOpenDrawerOnPrint, setAutoOpenDrawerOnPrint] = useState(
    cashDrawerService.getSettings().autoOpenOnPrint
  );
  const [usbConnected, setUsbConnected] = useState(
    cashDrawerService.isUsbConnected() || cashDrawerService.isSerialConnected()
  );
  const [isAvoirPrinting, setIsAvoirPrinting] = useState(false);

  const hasAutoPrintedRef = React.useRef(false);
  const isPrintingRef = React.useRef(false);
  const isAvoirPrintingRef = React.useRef(false);

  // Fast Pre-warm: Silently prepare Bluetooth connection in background while receipt is viewed
  useEffect(() => {
    let isMounted = true;
    blePrinter.ensureConnected().then(() => {
      if (isMounted) {
        setBleDeviceName(blePrinter.getActiveConnectedDeviceName());
      }
    });
    return () => {
      isMounted = false;
    };
  }, []);

  const handleOpenDrawer = async () => {
    setIsDrawerOpening(true);
    try {
      // 1. Priorité au déclenchement matériel direct SANS QZ Tray (USB / Série COM / Bluetooth)
      const res = await cashDrawerService.triggerDrawer({
        reason: `Reçu ${sale.receiptNumber} (Action Rapide Tiroir)`,
        paymentMethod: sale.paymentMethod,
        saleId: sale.id,
        isManual: true,
        force: true
      });

      // 2. Recours optionnel à QZ Tray uniquement si aucun port direct n'a répondu et que l'option QZ tiroir est active
      let qzKicked = false;
      let qzError: string | undefined;
      const qzSettings = qzTrayService.getSettings();
      if (!res.hardwareKicked && qzSettings.enabled && qzSettings.kickDrawerOnPrint) {
        try {
          await qzTrayService.kickDrawer();
          qzKicked = true;
        } catch (qzErr: any) {
          qzError = qzErr?.message || String(qzErr);
          console.warn('QZ Tray drawer kick error:', qzErr);
        }
      }

      if (res.hardwareKicked || qzKicked) {
        const ports: string[] = [];
        if (res.hardwareDetails.bluetooth) ports.push('Bluetooth');
        if (res.hardwareDetails.usb) ports.push('USB');
        if (res.hardwareDetails.serial) ports.push('COM');
        if (qzKicked) ports.push('QZ Tray');
        setBleStatus({
          type: 'success',
          message: `Signal d'ouverture envoyé au tiroir (${ports.join(' + ')}) !`,
        });
      } else {
        const errDetail =
          res.hardwareErrors.usb || res.hardwareErrors.serial || res.hardwareErrors.bluetooth || qzError;
        setBleStatus({
          type: 'info',
          message: errDetail
            ? `Échec d'envoi matériel : ${errDetail}`
            : 'Aucune imprimante USB/Série/Bluetooth connectée : connectez-la dans Paramètres → Matériel Caisse (fonctionne sans QZ Tray).',
        });
      }
      setTimeout(() => setBleStatus(null), res.hardwareKicked || qzKicked ? 3500 : 6000);
    } catch (err: any) {
      setBleStatus({ type: 'error', message: err.message || 'Erreur tiroir-caisse' });
    } finally {
      setIsDrawerOpening(false);
    }
  };

  const getPaymentLabel = (method: string) => {
    switch (method) {
      case 'cash': return 'Espèces (Cash)';
      case 'orange_money': return 'Orange Money (OM)';
      case 'moov_money': return 'Moov Money';
      case 'wave_coris': return 'Wave / Coris Money';
      case 'credit': return 'Vente à Crédit';
      case 'split': return 'Paiement Mixte';
      default: return method;
    }
  };

  // Robust universal print handler (Thermal POS-80 / POS-58 / Standard / PDF / Pilote USB)
  const handlePrint = async () => {
    if (isPrintingRef.current) return;
    isPrintingRef.current = true;
    setIsPrinting(true);
    setPrintFallback(null);
    try {
      const qzSettings = qzTrayService.getSettings();
      const drawerSettings = cashDrawerService.getSettings();
      const isCashOrSplit = sale.paymentMethod === 'cash' || sale.paymentMethod === 'split';
      const allowDrawerByPayment = !drawerSettings.openOnlyOnCashOrSplit || isCashOrSplit;

      // 0. Priority: Silent Desktop Printing via QZ Tray (no browser print dialog)
      let qzFallbackNotice: string | null = null;
      if (qzSettings.enabled) {
        setBleStatus({ type: 'info', message: 'Envoi du ticket vers QZ Tray...' });
        const shouldQzKick =
          autoOpenDrawerOnPrint && qzSettings.kickDrawerOnPrint && allowDrawerByPayment;
        const qzRes = await qzTrayService.printReceipt(sale, business, {
          kickDrawer: shouldQzKick,
        });
        if (qzRes.success) {
          let directDrawerKicked = false;
          // Même si QZ Tray imprime le reçu, on ouvre le tiroir directement (USB / Série / BLE) sans passer par QZ Tray
          if (autoOpenDrawerOnPrint && allowDrawerByPayment && !qzRes.drawerKicked) {
            try {
              const directRes = await Promise.race([
                cashDrawerService.triggerDrawerOnPrintValidation({
                  receiptNumber: sale.receiptNumber,
                  paymentMethod: sale.paymentMethod,
                  saleId: sale.id,
                  operatorName: sale.sellerName,
                }),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
              ]);
              directDrawerKicked = Boolean(directRes?.hardwareKicked);
            } catch (drawerErr) {
              console.warn('Direct drawer kick error after QZ print:', drawerErr);
            }
          }

          setBleStatus({
            type: 'success',
            message: qzRes.drawerKicked
              ? `Ticket imprimé sans dialogue (${qzRes.printerName}) & tiroir ouvert !`
              : directDrawerKicked
                ? `Ticket imprimé (${qzRes.printerName}) & tiroir ouvert directement (sans QZ Tray) !`
                : qzRes.drawerError
                  ? `Ticket imprimé (${qzRes.printerName}), mais tiroir non ouvert : ${qzRes.drawerError}`
                  : `Ticket imprimé sans dialogue sur « ${qzRes.printerName} » !`,
          });
          setTimeout(() => setBleStatus(null), qzRes.drawerError && !directDrawerKicked ? 6000 : 3500);
          return;
        }
        if (!qzSettings.fallbackToBrowser) {
          setBleStatus({
            type: 'error',
            message: qzRes.error || 'QZ Tray indisponible. Vérifiez que le logiciel est lancé.',
          });
          return;
        }
        qzFallbackNotice = qzRes.error || 'QZ Tray indisponible';
        console.warn('QZ Tray unavailable, falling back to browser print:', qzRes.error);
      }

      // 1. Actionner l'ouverture du tiroir UNE SEULE FOIS si activée (timeout 2.5s pour ne jamais bloquer l'impression)
      let drawerKicked = false;
      if (autoOpenDrawerOnPrint) {
        try {
          const drawerRes = await Promise.race([
            cashDrawerService.triggerDrawerOnPrintValidation({
              receiptNumber: sale.receiptNumber,
              paymentMethod: sale.paymentMethod,
              saleId: sale.id,
              operatorName: sale.sellerName,
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
          ]);
          drawerKicked = Boolean(drawerRes?.hardwareKicked);
        } catch (drawerErr) {
          console.warn('Erreur ouverture caisse à l\'impression:', drawerErr);
        }
      }

      // 2. Lancer l'impression sans re-déclencher un deuxième kick (kickDrawer: false)
      const result = await printReceipt(sale, business, { paperWidth: '80mm', kickDrawer: false });
      if (result.success) {
        setBleStatus({
          type: qzFallbackNotice ? 'info' : 'success',
          message: qzFallbackNotice
            ? `${qzFallbackNotice} — Bascule vers la boîte d'impression du navigateur.`
            : drawerKicked
              ? 'Impression lancée & impulsion envoyée au tiroir-caisse (RJ11) !'
              : "Boîte d'impression ouverte (pilote système).",
        });
        setTimeout(() => setBleStatus(null), qzFallbackNotice ? 6500 : 3500);
      } else {
        setPrintFallback({
          blobUrl: result.blobUrl,
          message: result.message || "L'environnement d'affichage restreint l'ouverture directe de l'impression."
        });
        setBleStatus({
          type: 'info',
          message: drawerKicked
            ? 'Impulsion tiroir envoyée ! Cliquez ci-dessous pour ouvrir le ticket :'
            : 'Cliquez ci-dessous pour ouvrir le ticket dans un nouvel onglet ou le télécharger.'
        });
      }
    } catch (err: any) {
      console.error('Erreur lors de l\'impression du reçu:', err);
      const html = generateReceiptHtml(sale, business);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      setPrintFallback({
        blobUrl,
        message: "L'impression directe a été bloquée par le navigateur. Ouvrez le ticket dans un nouvel onglet :"
      });
      setBleStatus({ type: 'error', message: "Impression bloquée par les sécurités du navigateur." });
    } finally {
      isPrintingRef.current = false;
      setIsPrinting(false);
    }
  };

  // Direct Bluetooth Thermal Printing for POS80 / POS58 BLE Printers
  const handleBlePrint = async () => {
    setIsBlePrinting(true);
    setBleStatus({ type: 'info', message: 'Connexion à l\'imprimante POS-80 BLE...' });

    const drawerSettings = cashDrawerService.getSettings();
    const isCashOrSplit = sale.paymentMethod === 'cash' || sale.paymentMethod === 'split';
    const shouldEmbedDrawerKick =
      autoOpenDrawerOnPrint && (!drawerSettings.openOnlyOnCashOrSplit || isCashOrSplit);

    try {
      // Build ESC/POS Byte Stream
      const encoder = new EscPosEncoder();

      // Store Header
      encoder.initialize();
      if (shouldEmbedDrawerKick) {
        // Embed a single configured RJ11 kick pulse directly in the receipt stream (avoids double kick)
        encoder.openDrawer(
          drawerSettings.pinNumber,
          cashDrawerService.getPulseTicks(),
          drawerSettings.pulseMode
        );
      }
      encoder
        .doubleStrike(true)
        .align('center')
        .bold(true)
        .textSize(2, 2)
        .textLine(business.name.toUpperCase())
        .textSize(1, 1)
        .bold(true)
        .textLine(business.city || '')
        .textLine(`Tel : ${business.phone || ''}`);
      
      if (business.ifu) {
        encoder.textLine(`IFU : ${business.ifu}`);
      }

      if (sale.status === 'cancelled') {
        encoder.divider('=', 42)
          .align('center')
          .bold(true)
          .textLine('*** TICKET ANNULE ***')
          .textLine(`Motif : ${(sale.cancellationReason || '').slice(0, 34)}`)
          .textLine(`Par : ${(sale.cancelledByName || 'Caissier').slice(0, 34)}`)
          .divider('=', 42);
      }

      encoder.divider('-', 42)
        .align('left')
        .bold(true)
        .textLine(`Ticket N : ${sale.receiptNumber}`)
        .textLine(`Date : ${new Date(sale.createdAt).toLocaleDateString('fr-FR')} ${new Date(sale.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`)
        .textLine(`Caissier : ${sale.sellerName}`);
      
      if (sale.customerName && sale.customerName !== 'Client Comptoir') {
        encoder.textLine(`Client : ${sale.customerName}`);
      }

      encoder.divider('=', 42)
        .bold(true)
        .row('ARTICLE', 'TOTAL (FCFA)', 42)
        .divider('-', 42);

      sale.items.forEach(item => {
        const itemLine = `${item.quantity}x ${item.productName}`;
        const itemTotal = `${item.subtotal.toLocaleString()} ${business.currency}`;
        encoder.bold(true).row(itemLine.slice(0, 24), itemTotal, 42);
      });

      encoder.divider('-', 42);

      if (sale.discount > 0) {
        encoder.bold(true)
          .row('Sous-total :', `${sale.subtotal.toLocaleString()} ${business.currency}`, 42)
          .row('Remise :', `-${sale.discount.toLocaleString()} ${business.currency}`, 42)
          .divider('-', 42);
      }

      encoder.bold(true)
        .textSize(2, 2)
        .row('TOTAL ACHATS :', `${sale.total.toLocaleString()} ${business.currency}`, 21)
        .textSize(1, 1)
        .bold(true)
        .row('Reglement :', getPaymentLabel(sale.paymentMethod), 42);

      if ((sale.amountTendered !== undefined && sale.amountTendered > 0) || sale.paymentMethod === 'cash') {
        const tender = (sale.amountTendered !== undefined && sale.amountTendered > 0) ? sale.amountTendered : sale.total;
        const change = sale.changeReturned !== undefined ? sale.changeReturned : 0;
        encoder.divider('-', 42)
          .bold(true)
          .row('Montant Remis :', `${tender.toLocaleString()} ${business.currency}`, 42)
          .row('Monnaie a Rendre :', `${change.toLocaleString()} ${business.currency}`, 42);
      }

      if (sale.avoirGeneratedNumero) {
        encoder.bold(true)
          .row('Avoir emis :', `#${sale.avoirGeneratedNumero} (${(sale.avoirGeneratedAmount || 0).toLocaleString()} ${business.currency})`, 42);
      }

      encoder.divider('=', 42)
        .align('center')
        .textLine(business.receiptFooter || 'Merci pour votre achat !')
        .cut();

      const rawBytes = encoder.encode();
      await blePrinter.printData(rawBytes);

      setBleStatus({ type: 'success', message: 'Ticket imprimé sur POS-80 BLE avec succès !' });
      setTimeout(() => setBleStatus(null), 4000);
    } catch (err: any) {
      setBleStatus({ 
        type: 'error', 
        message: err.message || 'Échec de transmission Bluetooth vers la POS80.' 
      });
      setTimeout(() => setBleStatus(null), 6000);
    } finally {
      setIsBlePrinting(false);
    }
  };

  // Automatic print on newly validated sale (not when reviewing old sales from history)
  useEffect(() => {
    hasAutoPrintedRef.current = false;
  }, [sale.id]);

  useEffect(() => {
    if (!autoPrint || hasAutoPrintedRef.current) return;
    hasAutoPrintedRef.current = true;

    const timer = setTimeout(() => {
      if (qzTrayService.getSettings().enabled) {
        handlePrint();
      } else if (blePrinter.isConnected()) {
        handleBlePrint();
      } else {
        handlePrint();
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [autoPrint, sale.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showCancelModal) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (qzTrayService.getSettings().enabled) {
          handlePrint();
        } else if (blePrinter.isConnected()) {
          handleBlePrint();
        } else {
          handlePrint();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCancelModal, sale.id]);

  // Generate WhatsApp preformatted receipt message
  const handleShareWhatsApp = () => {
    const dateFormatted = new Date(sale.createdAt).toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    let itemsText = sale.items
      .map(item => `• ${item.quantity}x ${item.productName} = ${item.subtotal.toLocaleString()} ${business.currency}`)
      .join('\n');

    let text = `🧾 *REÇU DE VENTE - ${business.name.toUpperCase()}*\n`;
    text += `N° Ticket : *${sale.receiptNumber}*\n`;
    text += `Date : ${dateFormatted}\n`;
    text += `Caissier : ${sale.sellerName}\n`;
    if (sale.customerName && sale.customerName !== 'Client Comptoir') {
      text += `Client : ${sale.customerName}\n`;
    }
    text += `--------------------------------\n`;
    text += `*DÉTAILS DES ACHATS :*\n${itemsText}\n`;
    text += `--------------------------------\n`;
    if (sale.discount > 0) {
      text += `Sous-total : ${sale.subtotal.toLocaleString()} ${business.currency}\n`;
      text += `Remise accordée : -${sale.discount.toLocaleString()} ${business.currency}\n`;
    }
    text += `*TOTAL PAYÉ : ${sale.total.toLocaleString()} ${business.currency}*\n`;
    text += `Mode de règlement : ${getPaymentLabel(sale.paymentMethod)}\n`;
    if ((sale.amountTendered !== undefined && sale.amountTendered > 0) || sale.paymentMethod === 'cash') {
      const tender = (sale.amountTendered !== undefined && sale.amountTendered > 0) ? sale.amountTendered : sale.total;
      const change = sale.changeReturned !== undefined ? sale.changeReturned : 0;
      text += `Montant remis : ${tender.toLocaleString()} ${business.currency}\n`;
      text += `Monnaie rendue : ${change.toLocaleString()} ${business.currency}\n`;
    }
    if (sale.avoirGeneratedNumero) {
      text += `Bon d'Avoir émis : ${sale.avoirGeneratedNumero} (${(sale.avoirGeneratedAmount || 0).toLocaleString()} ${business.currency})\n`;
    }
    text += `--------------------------------\n`;
    text += `${business.receiptFooter || 'Merci pour votre confiance !'}\n`;
    text += `📞 Contact : ${business.phone}\n`;
    if (business.ifu) text += `N° IFU : ${business.ifu}`;

    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  const handlePrintGeneratedAvoir = async () => {
    if ((!sale.avoirGeneratedNumero && !sale.avoirGeneratedAmount) || isAvoirPrintingRef.current) return;
    isAvoirPrintingRef.current = true;
    setIsAvoirPrinting(true);

    const generatedAvoirData: Avoir = {
      id: sale.avoirGeneratedId || `av_${sale.id}`,
      numero: sale.avoirGeneratedNumero || 'AV-0001',
      commerceId: business.id,
      businessId: business.id,
      venteId: sale.id,
      venteReceiptNumber: sale.receiptNumber,
      clientNom: sale.customerName && sale.customerName !== 'Client Comptoir' ? sale.customerName : undefined,
      montant: sale.avoirGeneratedAmount || 0,
      dateCreation: sale.createdAt,
      statut: 'actif',
      caissierId: sale.sellerId,
      caissierNom: sale.sellerName,
      notes: `Avoir généré lors de la vente #${sale.receiptNumber}`,
    };

    try {
      const qzSettings = qzTrayService.getSettings();
      if (qzSettings.enabled) {
        const qzRes = await qzTrayService.printAvoir(generatedAvoirData, business);
        if (qzRes.success) {
          setBleStatus({
            type: 'success',
            message: `Ticket d'Avoir N° ${generatedAvoirData.numero} imprimé sans dialogue (${qzRes.printerName}) !`,
          });
          setTimeout(() => setBleStatus(null), 4000);
          return;
        }
        if (!qzSettings.fallbackToBrowser) {
          setBleStatus({
            type: 'error',
            message: qzRes.error || "QZ Tray n'a pas pu imprimer l'avoir.",
          });
          return;
        }
      }
      if (blePrinter.isConnected()) {
        const res = await printAvoirEscPos(generatedAvoirData, business);
        if (res.success) {
          setBleStatus({
            type: 'success',
            message: `Ticket d'Avoir N° ${generatedAvoirData.numero} imprimé sur ${res.deviceName || 'l\'imprimante POS-80'} !`,
          });
          setTimeout(() => setBleStatus(null), 4000);
          return;
        }
      }
      await printAvoir(generatedAvoirData, business);
    } catch (err: any) {
      setBleStatus({
        type: 'error',
        message: err.message || "Erreur lors de l'impression du ticket d'avoir",
      });
    } finally {
      isAvoirPrintingRef.current = false;
      setIsAvoirPrinting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-slate-200">
        
        {/* Header Bar */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <CheckCircle className="h-6 w-6 text-emerald-400" />
            <div>
              <h3 className="font-bold text-base">Vente Validée avec Succès</h3>
              <p className="text-xs text-slate-300">Ticket N° {sale.receiptNumber}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Printable Thermal Receipt Box */}
        <div className="p-5 bg-slate-100 border-b border-slate-200 max-h-[55vh] overflow-y-auto print:max-h-none">
          <div 
            id="thermal-receipt" 
            className="bg-white p-6 rounded-xl border-2 border-slate-300 shadow-sm font-sans text-xs text-black space-y-3 max-w-sm mx-auto"
          >
            {/* Store Header */}
            <div className="text-center space-y-1 pb-3 border-b-2 border-dashed border-slate-900">
              {business.logoUrl && (
                <img
                  src={business.logoUrl}
                  alt={business.name}
                  className="h-14 max-w-[160px] w-auto object-contain mx-auto mb-1.5"
                />
              )}
              <p className="font-black text-base tracking-wide text-black">{business.name.toUpperCase()}</p>
              {business.city && <p className="text-xs font-bold text-black">{business.city}</p>}
              {business.phone && <p className="text-xs font-bold text-black">Tél : {business.phone}</p>}
              {business.ifu && <p className="text-[11px] font-bold text-black">N° IFU : {business.ifu}</p>}
            </div>

            {/* Cancelled Banner if applicable */}
            {sale.status === 'cancelled' && (
              <div className="bg-red-50 border-2 border-red-600 rounded-lg p-2.5 text-center text-red-900 space-y-1">
                <div className="flex items-center justify-center space-x-1.5 font-black text-xs uppercase tracking-wide text-red-700">
                  <RotateCcw className="h-4 w-4 text-red-600" />
                  <span>*** TICKET ANNULÉ ***</span>
                </div>
                <p className="text-xs font-bold text-black">
                  Motif : <span className="italic">{sale.cancellationReason || 'Non spécifié'}</span>
                </p>
                {sale.cancelledAt && (
                  <p className="text-[11px] font-bold text-slate-800">
                    Annulé le {new Date(sale.cancelledAt).toLocaleDateString('fr-FR')} par {sale.cancelledByName || 'Caissier'}
                  </p>
                )}
              </div>
            )}

            {/* Meta Info */}
            <div className="space-y-1.5 text-xs text-black pb-2.5 border-b-2 border-dashed border-slate-900 font-semibold">
              <div className="flex justify-between">
                <span>N° Ticket :</span>
                <span className="font-black text-black">{sale.receiptNumber}</span>
              </div>
              <div className="flex justify-between">
                <span>Date :</span>
                <span className="font-bold text-black">{new Date(sale.createdAt).toLocaleDateString('fr-FR')} à {new Date(sale.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <div className="flex justify-between">
                <span>Caissier :</span>
                <span className="font-bold text-black">{sale.sellerName}</span>
              </div>
              {sale.customerName && (
                <div className="flex justify-between">
                  <span>Client :</span>
                  <span className="font-black text-black">{sale.customerName}</span>
                </div>
              )}
            </div>

            {/* Items Table */}
            <div className="space-y-2 pb-3 border-b-2 border-dashed border-slate-900">
              <div className="flex justify-between font-black text-xs text-black pb-1 uppercase tracking-wider border-b border-slate-900">
                <span>Article</span>
                <span>Total</span>
              </div>
              {sale.items.map((item, idx) => (
                <div key={idx} className="flex justify-between text-xs py-0.5">
                  <div className="pr-2">
                    <p className="font-extrabold text-black">{item.productName}</p>
                    <p className="text-[11px] font-bold text-slate-900">
                      {item.quantity} {item.unit ? `(${item.unit}) ` : ''}x {item.unitPrice.toLocaleString('fr-FR')} {business.currency}
                    </p>
                  </div>
                  <span className="font-black text-black whitespace-nowrap text-right">
                    {item.subtotal.toLocaleString('fr-FR')} {business.currency}
                  </span>
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="space-y-1.5 text-xs pb-3 border-b-2 border-dashed border-slate-900">
              {sale.discount > 0 && (
                <>
                  <div className="flex justify-between text-black font-semibold">
                    <span>Sous-total :</span>
                    <span className="font-bold text-black">{sale.subtotal.toLocaleString('fr-FR')} {business.currency}</span>
                  </div>
                  <div className="flex justify-between text-black font-bold">
                    <span>Remise accordée :</span>
                    <span className="font-extrabold text-black">-{sale.discount.toLocaleString('fr-FR')} {business.currency}</span>
                  </div>
                  <div className="border-b border-dashed border-slate-400 my-1"></div>
                </>
              )}
              <div className="flex justify-between text-base font-black text-black pt-1">
                <span>TOTAL DES ACHATS :</span>
                <span className="tracking-tight">{sale.total.toLocaleString('fr-FR')} {business.currency}</span>
              </div>
              <div className="flex justify-between text-xs text-black pt-1">
                <span className="font-semibold">Mode de Règlement :</span>
                <span className="font-black text-black uppercase">{getPaymentLabel(sale.paymentMethod)}</span>
              </div>

              {/* Breakdown if split payment */}
              {sale.paymentBreakdown && (
                <div className="text-[11px] text-slate-800 space-y-0.5 pl-2 pt-1 border-l-2 border-slate-300">
                  {sale.paymentBreakdown.cash ? <div>• Espèces : {sale.paymentBreakdown.cash.toLocaleString('fr-FR')} {business.currency}</div> : null}
                  {sale.paymentBreakdown.orangeMoney ? <div>• Orange Money : {sale.paymentBreakdown.orangeMoney.toLocaleString('fr-FR')} {business.currency}</div> : null}
                  {sale.paymentBreakdown.moovMoney ? <div>• Moov Money : {sale.paymentBreakdown.moovMoney.toLocaleString('fr-FR')} {business.currency}</div> : null}
                  {sale.paymentBreakdown.waveCoris ? <div>• Wave / Coris : {sale.paymentBreakdown.waveCoris.toLocaleString('fr-FR')} {business.currency}</div> : null}
                  {sale.paymentBreakdown.credit ? <div>• Crédit : {sale.paymentBreakdown.credit.toLocaleString('fr-FR')} {business.currency}</div> : null}
                  {sale.paymentBreakdown.avoir ? <div>• Avoir déduit : {sale.paymentBreakdown.avoir.toLocaleString('fr-FR')} {business.currency}</div> : null}
                </div>
              )}

              {/* Montant Remis & Monnaie à Remettre */}
              {((sale.amountTendered !== undefined && sale.amountTendered > 0) || sale.paymentMethod === 'cash') && (
                <div className="mt-2 pt-2 border-t border-dashed border-slate-400 space-y-1">
                  <div className="flex justify-between text-xs font-bold text-black">
                    <span>Montant Remis :</span>
                    <span className="font-mono font-bold">
                      {((sale.amountTendered !== undefined && sale.amountTendered > 0) ? sale.amountTendered : sale.total).toLocaleString('fr-FR')} {business.currency}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs font-black text-black bg-slate-100 p-1.5 rounded-lg border border-slate-300">
                    <span className="text-slate-900">Monnaie à Remettre :</span>
                    <span className="font-mono text-emerald-800 text-sm">
                      {((sale.changeReturned !== undefined) ? sale.changeReturned : 0).toLocaleString('fr-FR')} {business.currency}
                    </span>
                  </div>
                </div>
              )}

              {/* Mention Avoir généré si applicable */}
              {sale.avoirGeneratedNumero && (
                <div className="mt-2 pt-1.5 border-t border-dashed border-slate-400 text-black">
                  <div className="flex justify-between font-bold text-[11px]">
                    <span>Bon d'Avoir émis :</span>
                    <span className="font-black">{sale.avoirGeneratedNumero}</span>
                  </div>
                  <div className="flex justify-between font-bold text-[11px]">
                    <span>Montant Avoir :</span>
                    <span className="font-black">
                      {sale.avoirGeneratedAmount?.toLocaleString('fr-FR')} {business.currency}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="text-center pt-1 text-xs text-black leading-snug font-bold">
              <p>{business.receiptFooter || 'Merci pour votre achat et à très bientôt !'}</p>
            </div>
          </div>
        </div>

        {/* Banner if Avoir was generated during this checkout */}
        {sale.avoirGeneratedNumero && (
          <div className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-2">
            <div className="flex items-center space-x-2 text-xs">
              <Ticket className="h-4 w-4 text-emerald-700 shrink-0" />
              <div>
                <span className="font-extrabold text-emerald-950 block text-[11.5px]">
                  Avoir Émis : {sale.avoirGeneratedNumero}
                </span>
                <span className="text-[10.5px] font-bold text-emerald-800">
                  {sale.avoirGeneratedAmount?.toLocaleString('fr-FR')} {business.currency} (Reliquat / Monnaie)
                </span>
              </div>
            </div>
            <button
              type="button"
              disabled={isAvoirPrinting}
              onClick={handlePrintGeneratedAvoir}
              className="flex items-center space-x-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer disabled:opacity-50 shrink-0"
              title="Imprimer le ticket d'avoir thermique dédié"
            >
              <Printer className={`h-3.5 w-3.5 ${isAvoirPrinting ? 'animate-spin' : ''}`} />
              <span>{isAvoirPrinting ? 'Impression...' : "Imprimer l'Avoir"}</span>
            </button>
          </div>
        )}

        {/* BLE Status Alert */}
        {bleStatus && (
          <div className={`px-4 py-2 text-xs flex items-center gap-2 ${
            bleStatus.type === 'success' 
              ? 'bg-emerald-50 text-emerald-800 border-b border-emerald-200' 
              : bleStatus.type === 'error'
              ? 'bg-red-50 text-red-800 border-b border-red-200'
              : 'bg-blue-50 text-blue-800 border-b border-blue-200'
          }`}>
            {bleStatus.type === 'success' ? <Check className="h-4 w-4 shrink-0 text-emerald-600" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
            <span className="font-medium">{bleStatus.message}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="p-4 bg-white space-y-2.5">
          {/* Hardware Automation Status & Quick Toggle */}
          <div className="flex items-center justify-between px-3 py-2 bg-amber-50/70 border border-amber-200/80 rounded-xl text-xs">
            <div className="flex items-center space-x-2 text-slate-800">
              <Unlock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              <div>
                <span className="font-bold text-[11px] text-amber-950">Tiroir-caisse (RJ11) : </span>
                <span className="text-[10px] text-slate-600">
                  {autoOpenDrawerOnPrint ? "Signal RJ11 émis à la sortie du reçu (USB / Pilote)" : "Ouverture désactivée"}
                </span>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={autoOpenDrawerOnPrint}
                onChange={(e) => {
                  setAutoOpenDrawerOnPrint(e.target.checked);
                  cashDrawerService.saveSettings({ autoOpenOnPrint: e.target.checked });
                }}
                className="sr-only peer"
              />
              <div className="w-8 h-4.5 bg-slate-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-amber-600"></div>
            </label>
          </div>

          <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
            <button
              id="btn-open-drawer-receipt"
              type="button"
              disabled={isDrawerOpening}
              onClick={handleOpenDrawer}
              className="flex items-center justify-center space-x-1 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white py-2.5 px-1.5 rounded-xl font-bold text-xs shadow-xs transition disabled:opacity-50 cursor-pointer"
              title="Actionner le tiroir-caisse via câble RJ11"
            >
              <Unlock className={`h-4 w-4 ${isDrawerOpening ? 'animate-bounce' : ''}`} />
              <span className="truncate">Tiroir RJ11</span>
            </button>

            <button
              id="btn-ble-print"
              type="button"
              disabled={isBlePrinting}
              onClick={handleBlePrint}
              className={`flex items-center justify-center space-x-1 py-2.5 px-1.5 rounded-xl font-bold text-xs shadow-xs transition disabled:opacity-50 cursor-pointer ${
                blePrinter.isConnected()
                  ? 'bg-blue-600 hover:bg-blue-700 text-white ring-2 ring-blue-300'
                  : 'bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white'
              }`}
              title={bleDeviceName ? `Imprimer sur ${bleDeviceName}` : "Impression sans fil directe sur Imprimante POS-80 Bluetooth"}
            >
              <Bluetooth className={`h-4 w-4 ${isBlePrinting ? 'animate-spin' : ''}`} />
              <span className="truncate">POS80</span>
            </button>

            <button
              id="btn-share-whatsapp"
              type="button"
              onClick={handleShareWhatsApp}
              className="flex items-center justify-center space-x-1 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white py-2.5 px-1.5 rounded-xl font-bold text-xs shadow-xs transition cursor-pointer"
              title="Partager le ticket sur WhatsApp"
            >
              <MessageCircle className="h-4 w-4 text-emerald-100" />
              <span className="truncate">WhatsApp</span>
            </button>

            <button
              id="btn-print-receipt"
              type="button"
              disabled={isPrinting}
              onClick={handlePrint}
              className="flex items-center justify-center space-x-1 bg-slate-900 hover:bg-black active:bg-slate-950 text-white py-2.5 px-1.5 rounded-xl font-bold text-xs shadow-xs transition cursor-pointer disabled:opacity-50"
              title="Valider l'impression (Pilote USB) et ouvrir la caisse à monnaie"
            >
              <Printer className={`h-4 w-4 text-slate-200 ${isPrinting ? 'animate-spin' : ''}`} />
              <span className="truncate">{isPrinting ? 'Envoi...' : 'Imprimer'}</span>
            </button>
          </div>

          {/* Sandbox / Browser Print Restriction Fallback Banner */}
          {printFallback && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-2 animate-in fade-in">
              <div className="flex items-start space-x-2 text-amber-900 text-xs">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="leading-snug">
                  <p className="font-bold">Impression directe restreinte</p>
                  <p className="text-[11px] text-amber-800">
                    Votre navigateur bloque la boîte d'impression directe dans cet affichage. Utilisez les boutons ci-dessous :
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openReceiptInNewTab(sale, business)}
                  className="flex items-center justify-center space-x-1.5 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white py-2 px-2 rounded-lg font-bold text-[11px] transition shadow-2xs cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Ouvrir & Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadReceipt(sale, business)}
                  className="flex items-center justify-center space-x-1.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 py-2 px-2 rounded-lg font-bold text-[11px] transition shadow-2xs cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-slate-600" />
                  <span>Télécharger Reçu</span>
                </button>
              </div>
            </div>
          )}

          {/* Additional Quick Utility Actions (Download & Direct Tab) */}
          <div className="flex items-center justify-end space-x-3 px-1 text-[11px] text-slate-500 pt-0.5">
            <button
              type="button"
              onClick={() => openReceiptInNewTab(sale, business)}
              className="inline-flex items-center space-x-1 text-slate-600 hover:text-slate-900 transition cursor-pointer"
              title="Ouvrir le reçu seul dans un nouvel onglet"
            >
              <ExternalLink className="h-3 w-3 text-slate-400" />
              <span>Ouvrir l'onglet</span>
            </button>
            <span className="text-slate-300">•</span>
            <button
              type="button"
              onClick={() => downloadReceipt(sale, business)}
              className="inline-flex items-center space-x-1 text-slate-600 hover:text-slate-900 transition cursor-pointer"
              title="Télécharger une copie du reçu sur votre appareil"
            >
              <Download className="h-3 w-3 text-slate-400" />
              <span>Télécharger</span>
            </button>
          </div>

          {/* Bluetooth Printer Indicator & Instant Coupling Action */}
          <div className="flex items-center justify-between px-1 text-[11px] text-slate-500 pt-0.5">
            <div className="flex items-center space-x-1.5 truncate">
              <span className={`h-2 w-2 rounded-full shrink-0 ${
                blePrinter.isConnected() 
                  ? 'bg-emerald-500 animate-pulse' 
                  : blePrinter.hasPairedPrinter() 
                    ? 'bg-blue-500' 
                    : 'bg-slate-300'
              }`} />
              <span className="truncate">
                {blePrinter.isConnected() 
                  ? `Connectée : ${blePrinter.getConnectedDeviceName()}`
                  : blePrinter.hasPairedPrinter()
                    ? `Prête : ${blePrinter.getLastPairedDeviceName()} (Reconnexion < 0.5s)`
                    : 'Imprimante POS-80 non couplée'}
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  const dev = await blePrinter.connect(true);
                  setBleDeviceName(dev.name);
                  setBleStatus({ type: 'success', message: `Imprimante couplée : ${dev.name}` });
                  setTimeout(() => setBleStatus(null), 3000);
                } catch (e: any) {
                  setBleStatus({ type: 'error', message: e.message || 'Erreur couplage' });
                }
              }}
              className="text-blue-600 hover:text-blue-800 font-medium shrink-0 cursor-pointer underline text-[10px] ml-2"
            >
              {blePrinter.hasPairedPrinter() ? 'Changer' : 'Coupler'}
            </button>
          </div>

          {/* Cancel Sale Action if eligible */}
          {sale.status !== 'cancelled' && onCancelSale && (
            <button
              id="btn-cancel-sale-from-receipt"
              type="button"
              onClick={() => setShowCancelModal(true)}
              className="w-full py-2 bg-red-50 hover:bg-red-100 active:bg-red-200 text-red-700 border border-red-200 rounded-xl font-bold text-xs flex items-center justify-center space-x-1.5 transition cursor-pointer"
              title="Annuler cette vente et réintégrer les articles en stock avec justification"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Annuler cette vente (Justification caisse)</span>
            </button>
          )}

          <button
            id="btn-close-receipt"
            type="button"
            onClick={onClose}
            className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-800 rounded-xl font-bold text-xs transition"
          >
            Nouvelle Vente
          </button>
        </div>

      </div>

      {/* Cancel Sale Modal with justification */}
      {showCancelModal && onCancelSale && (
        <CancelSaleModal
          sale={sale}
          business={business}
          onClose={() => setShowCancelModal(false)}
          onConfirmCancel={async (saleId, reason) => {
            await onCancelSale(saleId, reason);
            setShowCancelModal(false);
            onClose();
          }}
        />
      )}
    </div>
  );
};

