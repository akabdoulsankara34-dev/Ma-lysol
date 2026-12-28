import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { Product, Sale, PaymentMethod } from '../../types';
import { CheckoutModal } from './CheckoutModal';
import { ReceiptModal } from './ReceiptModal';
import { BarcodeScanner } from '../BarcodeScanner';
import { 
  broadcastCustomerDisplay, 
  registerCustomerWindow,
  CustomerDisplayItem 
} from '../../lib/customerDisplayService';
import { 
  Search, 
  Plus, 
  Minus, 
  Trash2, 
  ShoppingBag, 
  CreditCard, 
  Tag, 
  Percent, 
  AlertTriangle,
  Receipt,
  Ticket,
  Package,
  Layers,
  History,
  ScanBarcode,
  Zap,
  Banknote,
  Monitor,
  ExternalLink,
  Copy,
  Check,
  Sparkles,
  Tv,
  Unlock,
  RotateCcw,
  ArrowLeft,
  Keyboard,
  CheckCircle2,
  Barcode,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Radio,
  Star,
  X,
  Printer
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { cashDrawerService } from '../../lib/cashDrawerService';
import { CashDrawerModal } from './CashDrawerModal';
import { CancelSaleModal } from './CancelSaleModal';
import { UsbScannerModal } from './UsbScannerModal';
import { VoiceCommandModal } from './VoiceCommandModal';
import { ExpressSaleModal } from './ExpressSaleModal';
import { BatchBarcodeModal } from '../products/BatchBarcodeModal';
import { usbBarcodeScanner, normalizeBarcode, LastScanInfo, isProductBarcodeMatch, stripAimAndControlChars } from '../../lib/usbBarcodeScanner';

export const PosView: React.FC = () => {
  const { 
    products, 
    cart, 
    addToCart, 
    updateCartQuantity, 
    updateCartItemDiscount, 
    updateCartItemPriceType, 
    removeFromCart, 
    clearCart,
    business,
    sales,
    currentUser,
    completeSale,
    completeDirectSale,
    cancelSale,
    setActiveTab,
    summary,
    avoirs,
    updateProduct,
    batchUpdateProducts
  } = useApp();

  const [mobilePosTab, setMobilePosTab] = useState<'catalog' | 'cart'>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Tous');
  const [overallDiscount, setOverallDiscount] = useState<number>(0);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [showExpressSaleModal, setShowExpressSaleModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showUsbScannerModal, setShowUsbScannerModal] = useState(false);
  const [showBatchBarcodeModalPos, setShowBatchBarcodeModalPos] = useState(false);
  const [isWindowFocused, setIsWindowFocused] = useState<boolean>(true);
  const [lastScanPulse, setLastScanPulse] = useState<number>(0);
  const [unassignedBarcodeModal, setUnassignedBarcodeModal] = useState<{ code: string; info: LastScanInfo } | null>(null);
  const [assignSearchTerm, setAssignSearchTerm] = useState<string>('');
  const [scanToast, setScanToast] = useState<{
    type: 'success' | 'warning' | 'error' | 'avoir';
    title: string;
    subtitle?: string;
    timestamp: number;
    saleToView?: Sale;
  } | null>(null);
  const scanToastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showScanFeedback = useCallback(
    (
      toast: {
        type: 'success' | 'warning' | 'error' | 'avoir';
        title: string;
        subtitle?: string;
        saleToView?: Sale;
      },
      durationMs = 4000
    ) => {
      if (scanToastTimeoutRef.current) clearTimeout(scanToastTimeoutRef.current);
      setScanToast({ ...toast, timestamp: Date.now() });
      scanToastTimeoutRef.current = setTimeout(() => setScanToast(null), durationMs);
    },
    []
  );
  const [lastCompletedSale, setLastCompletedSale] = useState<Sale | null>(null);
  const [lastPrintableSale, setLastPrintableSale] = useState<Sale | null>(null);
  const [checkoutInitialOptions, setCheckoutInitialOptions] = useState<{
    paymentMethod?: PaymentMethod;
    receivedAmount?: number;
  } | null>(null);
  const [showRecentSalesModal, setShowRecentSalesModal] = useState(false);
  const [showDisplayGuideModal, setShowDisplayGuideModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [viewReceiptFromHistory, setViewReceiptFromHistory] = useState<Sale | null>(null);
  const [saleToCancel, setSaleToCancel] = useState<Sale | null>(null);
  const [isQuickCheckingOut, setIsQuickCheckingOut] = useState(false);
  const isQuickCheckingOutRef = useRef(false);
  const [showCashDrawerModal, setShowCashDrawerModal] = useState(false);
  const [drawerToast, setDrawerToast] = useState<{ reason: string; timestamp: number; hardwareKicked: boolean } | null>(null);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [voiceTtsEnabled, setVoiceTtsEnabled] = useState(true);
  const [voiceContinuousMode, setVoiceContinuousMode] = useState(false);
  const customerDisplayWindowRef = useRef<Window | null>(null);

  // Keyboard shortcut listener (Alt+V or Ctrl+M triggers Voice Command modal)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if ((e.altKey && (e.key === 'v' || e.key === 'V')) || (e.ctrlKey && (e.key === 'm' || e.key === 'M'))) {
        e.preventDefault();
        setShowVoiceModal(prev => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close customer display window when leaving the POS view or closing browser tab
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (customerDisplayWindowRef.current && !customerDisplayWindowRef.current.closed) {
        try {
          customerDisplayWindowRef.current.close();
        } catch {}
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      // When leaving the POS component/tab, close the secondary customer window
      if (customerDisplayWindowRef.current && !customerDisplayWindowRef.current.closed) {
        try {
          customerDisplayWindowRef.current.close();
        } catch {}
        customerDisplayWindowRef.current = null;
      }
    };
  }, []);

  // Listen for Cash Drawer Opening events (auto or manual)
  useEffect(() => {
    const handleDrawerOpen = (e: any) => {
      if (e.detail) {
        setDrawerToast({
          reason: e.detail.reason || 'Tiroir-caisse ouvert',
          timestamp: e.detail.timestamp || Date.now(),
          hardwareKicked: Boolean(e.detail.hardwareKicked)
        });
        setTimeout(() => setDrawerToast(null), 4000);
      }
    };

    window.addEventListener('bizpilot:cash-drawer-opened', handleDrawerOpen);
    return () => {
      window.removeEventListener('bizpilot:cash-drawer-opened', handleDrawerOpen);
    };
  }, []);

  // Extract unique categories
  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      if (!p.archived && p.category) set.add(p.category);
    });
    return ['Tous', ...Array.from(set)];
  }, [products]);

  // Filtered products list (Searches across all categories with accent & typo tolerance when query is active)
  const filteredProducts = useMemo(() => {
    const rawSearch = searchQuery.trim();
    if (!rawSearch) {
      return products.filter(p => !p.archived && (selectedCategory === 'Tous' || p.category === selectedCategory));
    }

    const normSearch = rawSearch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    return products.filter(p => {
      if (p.archived) return false;

      const normName = p.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const normSku = p.sku.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const normBar = p.barcode ? p.barcode.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() : '';
      const normCat = p.category ? p.category.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() : '';

      return (
        normName.includes(normSearch) ||
        normSku.includes(normSearch) ||
        normBar.includes(normSearch) ||
        normCat.includes(normSearch)
      );
    });
  }, [products, selectedCategory, searchQuery]);

  // Cart calculations
  const subtotal = useMemo(() => {
    return cart.reduce((acc, item) => {
      return acc + (item.unitPrice * item.quantity) - (item.discount || 0);
    }, 0);
  }, [cart]);

  const totalAmount = Math.max(0, subtotal - overallDiscount);
  const totalItemCount = cart.reduce((acc, item) => acc + item.quantity, 0);

  // Real-Time Broadcast to 2nd Screen (Customer Display)
  useEffect(() => {
    const displayItems: CustomerDisplayItem[] = cart.map(item => ({
      id: `${item.product.id}_${item.priceType || 'retail'}`,
      productId: item.product.id,
      name: item.product.name,
      sku: item.product.sku,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discount: item.discount || 0,
      total: (item.unitPrice * item.quantity) - (item.discount || 0),
      unit: item.product.unit,
      priceType: item.priceType
    }));

    const lastItem = cart.length > 0 ? cart[cart.length - 1] : null;

    broadcastCustomerDisplay({
      businessName: business.name,
      currency: business.currency,
      phone: business.phone,
      address: `${business.city}, ${business.sector}`,
      slogan: business.receiptFooter || 'Gestion Commerciale & Point de Vente',
      cashierName: currentUser.name,
      items: displayItems,
      itemCount: totalItemCount,
      subtotal: subtotal,
      discount: overallDiscount,
      totalAmount: totalAmount,
      // If user adds items into a new cart, clear previous completed sale so client sees current cart
      ...(displayItems.length > 0 ? { lastCompletedSale: null } : {}),
      lastScannedItem: lastItem ? {
        name: lastItem.product.name,
        quantity: lastItem.quantity,
        unitPrice: lastItem.unitPrice,
        total: (lastItem.unitPrice * lastItem.quantity) - (lastItem.discount || 0),
        timestamp: Date.now()
      } : null
    });
  }, [cart, overallDiscount, subtotal, totalAmount, totalItemCount, business, currentUser]);

  const handleSaleSuccess = (sale: Sale, tenderReceived?: number, tenderChange?: number, shouldPrint: boolean = true) => {
    setShowCheckoutModal(false);
    setCheckoutInitialOptions(null);
    setOverallDiscount(0);
    const enrichedSale: Sale = {
      ...sale,
      amountTendered: sale.amountTendered !== undefined ? sale.amountTendered : tenderReceived,
      changeReturned: sale.changeReturned !== undefined ? sale.changeReturned : tenderChange,
    };

    setLastPrintableSale(enrichedSale);

    if (shouldPrint) {
      setLastCompletedSale(enrichedSale);
    } else {
      setLastCompletedSale(null);
      showScanFeedback(
        {
          type: 'success',
          title: `Vente validée sans impression • N° ${sale.receiptNumber}`,
          subtitle: `${sale.total.toLocaleString('fr-FR')} ${business.currency} encaissé (${sale.paymentMethod === 'cash' ? 'Espèces' : sale.paymentMethod}) • Stock déchargé`,
          saleToView: enrichedSale,
        },
        6000
      );
    }

    setMobilePosTab('catalog');

    // Compute credit due if sale was credit or split credit
    const creditDue = sale.paymentMethod === 'credit' 
      ? sale.total 
      : sale.paymentBreakdown?.credit || 0;

    // Broadcast completed sale for 2nd screen celebratory display & change confirmation
    broadcastCustomerDisplay({
      items: [],
      itemCount: 0,
      subtotal: 0,
      discount: 0,
      totalAmount: 0,
      lastScannedItem: null,
      checkoutState: null,
      lastCompletedSale: {
        receiptNumber: sale.receiptNumber,
        totalAmount: sale.total,
        receivedAmount: tenderReceived,
        changeToReturn: tenderChange,
        creditDue: creditDue,
        paymentBreakdown: sale.paymentBreakdown,
        paymentMethod: sale.paymentMethod,
        itemCount: sale.items.reduce((acc, it) => acc + it.quantity, 0),
        customerName: sale.customerName,
        date: sale.createdAt,
        timestamp: Date.now()
      }
    });

    // Automatically trigger Cash Drawer Opening upon receipt validation
    cashDrawerService.triggerDrawer({
      reason: shouldPrint ? `Validation Reçu N° ${sale.receiptNumber}` : `Validation Sans Impression N° ${sale.receiptNumber}`,
      paymentMethod: sale.paymentMethod,
      saleId: sale.id,
      operatorName: currentUser?.name || 'Caissier'
    }).catch(err => {
      console.warn('Auto cash drawer trigger error:', err);
    });
  };

  const handleQuickCashSale = async () => {
    if (cart.length === 0 || isQuickCheckingOutRef.current || isQuickCheckingOut) return;
    isQuickCheckingOutRef.current = true;
    setIsQuickCheckingOut(true);
    try {
      const sale = await completeSale(
        'cash',
        undefined,
        'Client Comptoir',
        overallDiscount,
        undefined,
        undefined,
        0,
        undefined,
        totalAmount,
        0
      );
      try {
        confetti({
          particleCount: 40,
          spread: 50,
          origin: { y: 0.8 },
          colors: ['#16a34a', '#22c55e', '#10b981']
        });
      } catch (e) {
        // ignore
      }
      const shouldPrint = localStorage.getItem('bizpilot_autoprint_receipt') !== 'false';
      handleSaleSuccess(sale, totalAmount, 0, shouldPrint);
    } catch (err: any) {
      console.error('Quick cash sale error:', err);
    } finally {
      isQuickCheckingOutRef.current = false;
      setIsQuickCheckingOut(false);
    }
  };

  const handleVoiceDirectValidate = async (options: {
    paymentMethod: PaymentMethod;
    receivedAmount?: number;
    shouldPrint: boolean;
  }) => {
    // Credit or avoir requires identifying customer or entering voucher code in CheckoutModal
    if (options.paymentMethod === 'credit' || options.paymentMethod === 'avoir') {
      setShowVoiceModal(false);
      setCheckoutInitialOptions({
        paymentMethod: options.paymentMethod,
        receivedAmount: options.receivedAmount,
      });
      setShowCheckoutModal(true);
      return;
    }

    const tender = options.paymentMethod === 'cash' ? options.receivedAmount : undefined;
    const sale = await completeSale(
      options.paymentMethod,
      undefined,
      'Client Comptoir',
      overallDiscount,
      undefined,
      'Vente vocale',
      0,
      undefined,
      tender,
      undefined
    );

    try {
      confetti({
        particleCount: 45,
        spread: 55,
        origin: { y: 0.8 },
        colors: ['#2563eb', '#16a34a', '#0ea5e9']
      });
    } catch {}

    setShowVoiceModal(false);
    handleSaleSuccess(
      sale,
      sale.amountTendered,
      sale.changeReturned,
      options.shouldPrint
    );
  };

  const handleExecuteExpressSale = async (
    product: Product,
    quantity = 1,
    paymentMethod: PaymentMethod = 'cash',
    customerName = 'Client Comptoir',
    shouldPrint: boolean = true
  ): Promise<Sale> => {
    const sale = await completeDirectSale(product, quantity, paymentMethod, customerName);
    try {
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.7 },
        colors: ['#f59e0b', '#d97706', '#10b981']
      });
    } catch {}

    handleSaleSuccess(sale, sale.total, 0, shouldPrint);

    showScanFeedback(
      {
        type: 'success',
        title: shouldPrint
          ? `⚡ Vente Express : ${product.name}`
          : `⚡ Vente Express sans impression : ${product.name}`,
        subtitle: `${quantity} ${product.unit} validé(s) (${sale.total.toLocaleString('fr-FR')} ${business.currency}) • Reçu N° ${sale.receiptNumber}`,
        saleToView: !shouldPrint ? sale : undefined,
      },
      5500
    );

    return sale;
  };

  const openCustomerDisplayWindow = () => {
    const customerUrl = `${window.location.origin}${window.location.pathname}?display=customer`;
    const win = window.open(
      customerUrl,
      'BizPilotCustomerDisplay',
      'width=1024,height=768,menubar=no,toolbar=no,location=no,status=no,resizable=yes'
    );
    if (!win) {
      setShowDisplayGuideModal(true);
    } else {
      customerDisplayWindowRef.current = win;
      registerCustomerWindow(win);
    }
  };

  const copyDisplayUrl = () => {
    const customerUrl = `${window.location.origin}${window.location.pathname}?display=customer`;
    navigator.clipboard.writeText(customerUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  // --------------------------------------------------------
  // UNIFIED BARCODE HANDLER (USB, Camera & Manual Enter)
  // --------------------------------------------------------
  const handleDetectedBarcode = useCallback(
    (rawCode: string, scanInfo?: LastScanInfo, source: 'usb' | 'camera' | 'manual' = 'usb') => {
      const cleanCode = stripAimAndControlChars(scanInfo?.decoded || rawCode).trim();
      if (!cleanCode) return;

      const info: LastScanInfo = scanInfo || {
        raw: rawCode,
        decoded: cleanCode,
        charCount: cleanCode.length,
        durationMs: 0,
        avgIntervalMs: 0,
        timestamp: Date.now(),
        isKeyboardWedge: false,
        terminator: 'manual',
        azertyFixed: false,
        alternatives: [cleanCode],
      };

      const match = products.find((p) => !p.archived && isProductBarcodeMatch(p, cleanCode, info));

      if (match) {
        if (match.currentStock > 0) {
          addToCart(match, 1);
          usbBarcodeScanner.playBeep();
          showScanFeedback(
            {
              type: 'success',
              title: match.name,
              subtitle: `+1 ajouté (Prix : ${match.salePrice.toLocaleString('fr-FR')} ${business.currency}) • Réf : ${match.barcode || match.sku}`,
            },
            4000
          );
        } else {
          usbBarcodeScanner.playError();
          showScanFeedback(
            {
              type: 'warning',
              title: `Stock épuisé : ${match.name}`,
              subtitle: `Stock actuel : 0 ${match.unit}. Veuillez réapprovisionner ou ajuster l'inventaire.`,
            },
            5000
          );
        }
        return;
      }

      // Check if the scanned barcode corresponds to a Bon d'Avoir
      const foundAvoir = avoirs.find((a) => {
        const num = a.numero.toLowerCase().trim();
        const numClean = num.replace(/[-\s._]/g, '');
        return info.alternatives.some((alt) => {
          const clean = alt.toLowerCase().trim().replace(/[-\s._]/g, '');
          return alt.toLowerCase().trim() === num || clean === numClean;
        });
      });

      if (foundAvoir) {
        usbBarcodeScanner.playBeep();
        showScanFeedback(
          {
            type: 'avoir',
            title: `Bon d'Avoir N° ${foundAvoir.numero} Détecté`,
            subtitle: `Valeur : ${foundAvoir.montant.toLocaleString('fr-FR')} ${business.currency} • Bénéficiaire : ${foundAvoir.clientNom || 'Client'} • Statut : ${foundAvoir.statut.toUpperCase()}`,
          },
          6000
        );
        return;
      }

      // Unrecognized barcode — open modal so cashier can immediately link or create product
      usbBarcodeScanner.playBeep();
      const sourceLabel = source === 'camera' ? 'la caméra' : source === 'manual' ? 'saisie' : 'le lecteur';
      showScanFeedback(
        {
          type: 'warning',
          title: `Code non attribué : "${cleanCode}"`,
          subtitle: `Lu par ${sourceLabel}. Associez-le à un article ou créez un nouveau produit.`,
        },
        6500
      );

      setUnassignedBarcodeModal({ code: cleanCode, info });
      setAssignSearchTerm('');
    },
    [products, addToCart, avoirs, business.currency, showScanFeedback]
  );

  // --------------------------------------------------------
  // USB BARCODE SCANNER LISTENER & FOCUS MONITOR
  // --------------------------------------------------------
  useEffect(() => {
    const unsubscribeFocus = usbBarcodeScanner.onFocusChange((focused) => {
      setIsWindowFocused(focused);
    });

    const unsubscribeRaw = usbBarcodeScanner.subscribeRawKeys(() => {
      setLastScanPulse(Date.now());
    });

    const unsubscribeScan = usbBarcodeScanner.subscribe((scannedCode, scanInfo) => {
      setLastScanPulse(Date.now());

      // Do not trigger background POS cart actions when another scanning modal is active
      if (
        showUsbScannerModal ||
        showCheckoutModal ||
        showBatchBarcodeModalPos ||
        showScanner ||
        unassignedBarcodeModal
      ) {
        return;
      }

      handleDetectedBarcode(scannedCode, scanInfo, 'usb');
    });

    return () => {
      unsubscribeFocus();
      unsubscribeRaw();
      unsubscribeScan();
      if (scanToastTimeoutRef.current) clearTimeout(scanToastTimeoutRef.current);
    };
  }, [
    handleDetectedBarcode,
    showUsbScannerModal,
    showCheckoutModal,
    showBatchBarcodeModalPos,
    showScanner,
    unassignedBarcodeModal,
  ]);

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col lg:flex-row overflow-hidden bg-slate-50 relative">
      
      {/* Mobile Top Segmented Tab Switcher (Articles vs Panier) */}
      <div className="lg:hidden bg-white border-b border-slate-200 px-3 py-2 shrink-0 z-10">
        <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl gap-1">
          <button
            id="btn-pos-mobile-tab-catalog"
            type="button"
            onClick={() => setMobilePosTab('catalog')}
            className={`py-2 px-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center space-x-1.5 cursor-pointer ${
              mobilePosTab === 'catalog'
                ? 'bg-white text-blue-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            <span>Articles ({filteredProducts.length})</span>
          </button>

          <button
            id="btn-pos-mobile-tab-cart"
            type="button"
            onClick={() => setMobilePosTab('cart')}
            className={`py-2 px-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center space-x-1.5 cursor-pointer relative ${
              mobilePosTab === 'cart'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            <span>Panier ({totalItemCount})</span>
            {totalAmount > 0 && (
              <span className={`text-[10px] ml-1 font-mono font-bold ${mobilePosTab === 'cart' ? 'text-blue-100' : 'text-blue-600'}`}>
                • {totalAmount > 999 ? `${(totalAmount / 1000).toFixed(0)}k` : totalAmount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* LEFT COLUMN: Product Catalog & Search */}
      <div className={`flex-1 flex-col h-full overflow-hidden p-3 sm:p-5 border-r border-slate-200 ${
        mobilePosTab === 'cart' ? 'hidden lg:flex' : 'flex'
      }`}>
        
        {/* Top Controls: Wide Search Bar, Customer Display & Recent Sales Button */}
        <div className="flex items-center space-x-2 sm:space-x-3 mb-3 shrink-0">
          <div className="relative flex-1">
            <Search className="h-4 w-4 sm:h-5 sm:w-5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              id="input-search-product"
              type="text"
              placeholder="Rechercher un article ou code (ex: Riz, Sucre, W572, EAN-13, SKU...)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchQuery.trim() !== '') {
                  const exactSkuMatch = products.find(
                    p => !p.archived && isProductBarcodeMatch(p, searchQuery)
                  );
                  
                  if (exactSkuMatch) {
                    if (exactSkuMatch.currentStock > 0) {
                      addToCart(exactSkuMatch, 1);
                      usbBarcodeScanner.playBeep();
                      setSearchQuery('');
                      showScanFeedback(
                        {
                          type: 'success',
                          title: exactSkuMatch.name,
                          subtitle: `+1 ajouté au panier (${exactSkuMatch.salePrice.toLocaleString('fr-FR')} ${business.currency})`,
                        },
                        3500
                      );
                    } else {
                      usbBarcodeScanner.playError();
                      showScanFeedback(
                        {
                          type: 'warning',
                          title: `Stock épuisé : ${exactSkuMatch.name}`,
                          subtitle: `Stock actuel : 0 ${exactSkuMatch.unit}`,
                        },
                        4500
                      );
                    }
                  } else if (filteredProducts.length === 1 && filteredProducts[0].currentStock > 0) {
                    addToCart(filteredProducts[0], 1);
                    usbBarcodeScanner.playBeep();
                    setSearchQuery('');
                    showScanFeedback(
                      {
                        type: 'success',
                        title: filteredProducts[0].name,
                        subtitle: `+1 ajouté au panier (${filteredProducts[0].salePrice.toLocaleString('fr-FR')} ${business.currency})`,
                      },
                      3500
                    );
                  }
                }
              }}
              className="w-full bg-white border border-slate-200 rounded-2xl pl-10 sm:pl-11 pr-32 sm:pr-36 py-2.5 sm:py-3 text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 shadow-xs font-medium transition"
            />

            {/* In-bar Controls (Clear text, Camera Scan & Quick Mic voice button) */}
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center space-x-1">
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="px-2 py-1 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                >
                  Effacer
                </button>
              )}
              <button
                id="btn-pos-camera-scan"
                type="button"
                onClick={() => {
                  if (scanToastTimeoutRef.current) clearTimeout(scanToastTimeoutRef.current);
                  setScanToast(null);
                  setShowScanner(true);
                }}
                className="p-1.5 sm:p-2 rounded-xl text-blue-600 hover:text-white hover:bg-blue-600 bg-blue-50 transition cursor-pointer flex items-center"
                title="Scanner un code-barres avec la caméra pour vendre"
              >
                <ScanBarcode className="h-4 w-4" />
              </button>
              <button
                id="btn-voice-command-trigger"
                type="button"
                onClick={() => setShowVoiceModal(true)}
                className="p-1.5 sm:p-2 rounded-xl text-rose-500 hover:text-white hover:bg-rose-500 bg-rose-50 transition cursor-pointer flex items-center space-x-1"
                title="Commande vocale (Micro) : Ajoutez des articles ou encaissez au son de la voix (Alt+V ou Ctrl+M)"
              >
                <Mic className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* USB Barcode Scanner Diagnostics Button */}
          <button
            id="btn-pos-usb-scanner"
            type="button"
            onClick={() => setShowUsbScannerModal(true)}
            className={`hidden sm:flex items-center space-x-1.5 border px-3 py-2 rounded-xl text-xs font-bold shadow-xs transition shrink-0 cursor-pointer ${
              isWindowFocused
                ? 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100 text-emerald-800'
                : 'bg-amber-50 border-amber-200 hover:bg-amber-100 text-amber-800'
            }`}
            title="Paramètres et diagnostic de la douchette code-barres USB"
          >
            <Barcode className={`h-4 w-4 ${isWindowFocused ? 'text-emerald-600' : 'text-amber-600'}`} />
            <span className="hidden xl:inline">Scanner USB</span>
          </button>

          {/* Cash Drawer Quick Control Button */}
          <button
            id="btn-pos-cash-drawer"
            type="button"
            onClick={() => setShowCashDrawerModal(true)}
            className="flex items-center space-x-1.5 bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 px-2.5 sm:px-3 py-2 rounded-xl text-xs font-bold shadow-xs transition shrink-0 cursor-pointer"
            title="Ouvrir ou configurer le tiroir-caisse (RJ11 / USB / Bluetooth / Pin 2 ou Pin 5)"
          >
            <Unlock className="h-4 w-4 text-amber-600" />
            <span className="hidden md:inline">Tiroir</span>
          </button>

          {/* 2nd Screen / Customer Display Quick Button */}
          <button
            id="btn-customer-display-trigger"
            onClick={openCustomerDisplayWindow}
            className="flex items-center space-x-1.5 bg-blue-50 border border-blue-200 hover:bg-blue-100 text-blue-700 px-3 py-2 rounded-xl text-xs font-bold shadow-xs transition shrink-0 cursor-pointer"
            title="Ouvrir l’écran client (2ème écran / moniteur de bureau étendu)"
          >
            <Tv className="h-4 w-4 text-blue-600 animate-pulse" />
            <span className="hidden sm:inline">Ouvrir l’écran client</span>
          </button>

          <button
            id="btn-recent-sales"
            onClick={() => setShowRecentSalesModal(true)}
            className="flex items-center space-x-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 px-3 py-2 rounded-xl text-xs font-semibold shadow-xs transition shrink-0 cursor-pointer"
            title="Historique des ventes du jour"
          >
            <History className="h-4 w-4 text-slate-500" />
            <span className="hidden sm:inline">Dernières Ventes</span>
          </button>

          {/* Quick Avoirs Trigger */}
          <button
            id="btn-pos-avoirs-trigger"
            onClick={() => setActiveTab('avoirs')}
            className="flex items-center space-x-1.5 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 text-emerald-900 px-2.5 sm:px-3 py-2 rounded-xl text-xs font-bold shadow-xs transition shrink-0 cursor-pointer"
            title="Consulter et émettre des avoirs / bons d'achat"
          >
            <Ticket className="h-4 w-4 text-emerald-600" />
            <span className="inline font-bold">Avoirs</span>
            {summary.countAvoirsActifs && summary.countAvoirsActifs > 0 ? (
              <span className="ml-0.5 px-1.5 py-0.5 bg-emerald-600 text-white rounded-full text-[10px] font-black leading-none">
                {summary.countAvoirsActifs}
              </span>
            ) : null}
          </button>

          {/* VENTE EXPRESS TRIGGER BUTTON */}
          <button
            id="btn-pos-express-sale"
            type="button"
            onClick={() => setShowExpressSaleModal(true)}
            className="flex items-center space-x-1.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white px-3 sm:px-3.5 py-2 rounded-xl text-xs font-black shadow-sm transition shrink-0 cursor-pointer animate-in fade-in"
            title="Vente Express en 1 Clic : Vendre immédiatement un article populaire sans manipuler le panier complexe"
          >
            <Zap className="h-4 w-4 fill-white text-white animate-bounce" />
            <span>Vente Express</span>
          </button>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center space-x-1.5 overflow-x-auto pb-2 mb-2 shrink-0 scrollbar-none">
          {categories.map(cat => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Products Grid */}
        <div className="flex-1 overflow-y-auto pr-1">
          {filteredProducts.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-slate-400 text-center">
              <Package className="h-10 w-10 mb-2 opacity-50 text-slate-400" />
              <p className="text-sm font-medium text-slate-600">Aucun produit trouvé</p>
              <p className="text-xs text-slate-400 mt-1">Essayez un autre mot-clé ou modifiez la catégorie.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2.5 sm:gap-3 pb-20 lg:pb-6">
              {filteredProducts.map(product => {
                const inCart = cart.find(item => item.product.id === product.id);
                const isOutOfStock = product.currentStock <= 0;
                const isLowStock = product.currentStock > 0 && product.currentStock <= product.alertThreshold;

                return (
                  <div
                    key={product.id}
                    id={`pos-product-${product.id}`}
                    onClick={() => {
                      if (!isOutOfStock) addToCart(product, 1);
                    }}
                    className={`bg-white rounded-xl border p-3 flex flex-col justify-between cursor-pointer transition select-none relative group hover:shadow-md ${
                      inCart 
                        ? 'border-blue-500 ring-2 ring-blue-500/20' 
                        : 'border-slate-200 hover:border-slate-300'
                    } ${isOutOfStock ? 'opacity-55 cursor-not-allowed bg-slate-50' : ''}`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-1 mb-1">
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] font-mono font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                            {product.sku || product.unit}
                          </span>
                          {product.isPopular && (
                            <span 
                              title="Produit Phare Populaire (Éligible Vente Express 1 Clic)"
                              className="inline-flex items-center gap-0.5 bg-amber-100 text-amber-800 text-[9px] font-black px-1.5 py-0.5 rounded-md"
                            >
                              <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" />
                              <span className="hidden sm:inline">Top</span>
                            </span>
                          )}
                        </div>
                        {isOutOfStock ? (
                          <span className="text-[10px] font-bold text-red-700 bg-red-100 px-1.5 py-0.5 rounded">
                            Rupture
                          </span>
                        ) : isLowStock ? (
                          <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                            Faible ({product.currentStock})
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-500">
                            Stock: {product.currentStock}
                          </span>
                        )}
                      </div>

                      <h4 className="font-bold text-slate-900 text-xs sm:text-sm line-clamp-2 leading-tight">
                        {product.name}
                      </h4>
                      <p className="text-[10px] text-slate-400 mt-0.5">{product.category}</p>
                    </div>

                    <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between gap-1">
                      <span className="font-extrabold text-slate-900 text-xs sm:text-sm truncate">
                        {product.salePrice.toLocaleString()} <span className="text-[10px] font-medium text-slate-500">{business.currency}</span>
                      </span>

                      <div className="flex items-center space-x-1 shrink-0">
                        {/* Quick 1-Click Express Sale Button for popular items */}
                        {product.isPopular && !isOutOfStock && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleExecuteExpressSale(product, 1, 'cash', 'Client Comptoir');
                            }}
                            className="h-7 px-1.5 rounded-lg bg-amber-100 hover:bg-amber-500 text-amber-800 hover:text-white transition flex items-center space-x-0.5 text-[10px] font-black cursor-pointer shadow-2xs"
                            title="⚡ Vente Express 1 Clic : Vendre immédiatement 1 unité en espèces sans toucher au panier"
                          >
                            <Zap className="h-3 w-3 fill-amber-500 group-hover:fill-white shrink-0" />
                            <span className="hidden xl:inline">Express</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isOutOfStock}
                          className={`h-7 w-7 rounded-lg flex items-center justify-center transition ${
                            inCart 
                              ? 'bg-blue-600 text-white font-bold text-xs' 
                              : 'bg-slate-100 text-slate-700 group-hover:bg-blue-600 group-hover:text-white'
                          }`}
                        >
                          {inCart ? inCart.quantity : <Plus className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Floating Cart Action Bar (When on catalog tab and cart has items) */}
      {mobilePosTab === 'catalog' && cart.length > 0 && (
        <div className="lg:hidden absolute bottom-3 left-3 right-3 z-30 bg-slate-900 text-white p-3 rounded-2xl shadow-2xl border border-slate-800 flex items-center justify-between gap-2 animate-in slide-up duration-200">
          <div className="min-w-0 cursor-pointer" onClick={() => setMobilePosTab('cart')}>
            <div className="flex items-center space-x-1.5 text-xs text-slate-300">
              <ShoppingBag className="h-3.5 w-3.5 text-blue-400" />
              <span>{totalItemCount} article(s)</span>
            </div>
            <p className="font-extrabold text-sm sm:text-base text-white truncate">
              {totalAmount.toLocaleString()} {business.currency}
            </p>
          </div>

          <div className="flex items-center space-x-1.5 shrink-0">
            <button
              type="button"
              onClick={handleQuickCashSale}
              disabled={isQuickCheckingOut}
              className="bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50 text-white px-3 py-2 rounded-xl text-xs font-bold flex items-center space-x-1 shadow-xs transition cursor-pointer"
              title="Valider en espèces en 1 clic"
            >
              <Zap className="h-3.5 w-3.5 fill-amber-300 text-amber-300" />
              <span>Cash</span>
            </button>

            <button
              type="button"
              onClick={() => setMobilePosTab('cart')}
              className="bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white px-3 py-2 rounded-xl text-xs font-bold flex items-center space-x-1 shadow-xs transition cursor-pointer"
            >
              <span>Panier →</span>
            </button>
          </div>
        </div>
      )}

      {/* RIGHT COLUMN: Interactive Cart & Checkout Panel */}
      <div className={`w-full lg:w-64 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex-col shrink-0 h-full shadow-lg lg:shadow-none ${
        mobilePosTab === 'catalog' ? 'hidden lg:flex' : 'flex'
      }`}>
        
        {/* Cart Header */}
        <div className="p-3 sm:p-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div className="flex items-center space-x-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobilePosTab('catalog')}
              className="lg:hidden p-1 -ml-1 text-slate-600 hover:text-blue-600 rounded-lg hover:bg-slate-200 transition cursor-pointer shrink-0"
              title="Retourner au catalogue d'articles"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <ShoppingBag className="h-4 w-4 text-blue-600 shrink-0" />
            <h3 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
              Panier en cours
            </h3>
            {totalItemCount > 0 && (
              <span className="bg-blue-100 text-blue-800 text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0">
                {totalItemCount}
              </span>
            )}
          </div>
          {cart.length > 0 && (
            <button
              onClick={() => {
                clearCart();
                setOverallDiscount(0);
                broadcastCustomerDisplay({
                  items: [],
                  itemCount: 0,
                  subtotal: 0,
                  discount: 0,
                  totalAmount: 0,
                  lastScannedItem: null,
                  checkoutState: null,
                  lastCompletedSale: null
                });
              }}
              className="text-xs text-red-600 hover:text-red-700 font-semibold transition shrink-0 ml-1 cursor-pointer"
            >
              Vider
            </button>
          )}
        </div>

        {/* Cart Items List */}
        <div className="flex-1 overflow-y-auto p-2 sm:p-2.5 space-y-2">
          {cart.length === 0 ? (
            <div className="h-48 lg:h-64 flex flex-col items-center justify-center text-slate-400 text-center p-3">
              <ShoppingBag className="h-8 w-8 mb-2 opacity-30 text-slate-400" />
              <p className="text-xs font-bold text-slate-700">Le panier est vide</p>
              <p className="text-[11px] text-slate-400 mt-1 max-w-[200px]">
                Sélectionnez un article, scannez avec la douchette ou parlez au micro.
              </p>
              <div className="flex flex-col gap-2 mt-3 w-full max-w-[210px]">
                <button
                  id="btn-empty-cart-express-sale"
                  type="button"
                  onClick={() => setShowExpressSaleModal(true)}
                  className="w-full flex items-center justify-center space-x-1.5 px-3 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 active:from-amber-700 text-white rounded-xl text-xs font-black transition shadow-xs cursor-pointer"
                  title="Vente Express en 1 clic pour un article populaire"
                >
                  <Zap className="h-3.5 w-3.5 fill-white text-white" />
                  <span>⚡ Vente Express (1 Clic)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowVoiceModal(true)}
                  className="w-full flex items-center justify-center space-x-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer"
                >
                  <Mic className="h-3.5 w-3.5 text-rose-500" />
                  <span>Commande vocale</span>
                </button>
              </div>
            </div>
          ) : (
            cart.map(item => {
              const itemTotal = (item.unitPrice * item.quantity) - (item.discount || 0);
              return (
                <div
                  key={item.product.id}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-2 flex flex-col space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-1">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-xs text-slate-900 leading-tight truncate" title={item.product.name}>
                        {item.product.name}
                      </p>
                      <div className="flex items-center space-x-1.5 mt-1 flex-wrap gap-y-1">
                        <select
                          value={item.priceType || 'retail'}
                          onChange={(e) => updateCartItemPriceType(item.product.id, e.target.value as any)}
                          className="text-[9px] font-medium bg-white border border-slate-300 rounded px-1 py-0.5 text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        >
                          <option value="retail">Détail</option>
                          <option value="semi-wholesale">Demi-Gros</option>
                          <option value="wholesale">Gros</option>
                        </select>
                        <p className="text-[10px] text-slate-500 truncate">
                          {item.unitPrice.toLocaleString()} {business.currency}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => removeFromCart(item.product.id)}
                      className="text-slate-400 hover:text-red-600 p-0.5 transition shrink-0"
                      title="Supprimer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-slate-200/60">
                    {/* Quantity controls */}
                    <div className="flex items-center space-x-1 bg-white border border-slate-200 rounded-lg p-0.5">
                      <button
                        onClick={() => updateCartQuantity(item.product.id, item.quantity - 1)}
                        className="h-5 w-5 rounded flex items-center justify-center text-slate-600 hover:bg-slate-100 transition"
                      >
                        <Minus className="h-2.5 w-2.5" />
                      </button>
                      <span className="w-6 text-center text-xs font-bold text-slate-900">
                        {item.quantity}
                      </span>
                      <button
                        onClick={() => updateCartQuantity(item.product.id, item.quantity + 1)}
                        className="h-5 w-5 rounded flex items-center justify-center text-slate-600 hover:bg-slate-100 transition"
                      >
                        <Plus className="h-2.5 w-2.5" />
                      </button>
                    </div>

                    {/* Subtotal */}
                    <span className="font-extrabold text-xs text-slate-900">
                      {itemTotal.toLocaleString()} <span className="text-[10px] font-medium text-slate-500">{business.currency}</span>
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Cart Calculation & Checkout Trigger */}
        {cart.length > 0 && (
          <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-2.5">
            
            {/* Global Discount input */}
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600 font-medium text-[11px]">Remise :</span>
              <div className="flex items-center space-x-1">
                <input
                  type="number"
                  min="0"
                  value={overallDiscount || ''}
                  onChange={(e) => setOverallDiscount(Math.max(0, Number(e.target.value)))}
                  placeholder="0"
                  className="w-16 sm:w-20 bg-white border border-slate-300 rounded px-1.5 py-0.5 text-right text-xs font-bold text-blue-700"
                />
                <span className="text-[10px] text-slate-400 font-semibold">{business.currency}</span>
              </div>
            </div>

            {/* Subtotal & Total */}
            <div className="space-y-1 pt-1 border-t border-slate-200 text-xs">
              <div className="flex justify-between text-slate-600 text-[11px]">
                <span>Sous-total :</span>
                <span>{subtotal.toLocaleString()} {business.currency}</span>
              </div>
              {overallDiscount > 0 && (
                <div className="flex justify-between text-blue-700 font-semibold text-[11px]">
                  <span>Remise :</span>
                  <span>-{overallDiscount.toLocaleString()} {business.currency}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline font-black text-slate-950 pt-1">
                <span className="text-[11px] uppercase tracking-wider">Total :</span>
                <span className="text-blue-700 text-sm sm:text-base font-black">
                  {totalAmount.toLocaleString()} <span className="text-[10px] font-semibold">{business.currency}</span>
                </span>
              </div>
            </div>

            {/* Fast Action Buttons - Stacked on desktop to fit 256px width nicely */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5 pt-1">
              <button
                id="btn-quick-cash-checkout"
                type="button"
                disabled={isQuickCheckingOut}
                onClick={handleQuickCashSale}
                className="w-full bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50 text-white py-2.5 px-2.5 rounded-xl font-bold text-xs shadow-xs flex items-center justify-center space-x-1.5 transition cursor-pointer"
                title="Valider la vente immédiatement en espèces pour Client Comptoir"
              >
                <Zap className="h-3.5 w-3.5 fill-amber-300 text-amber-300 shrink-0" />
                <span className="truncate">{isQuickCheckingOut ? 'Validation...' : '⚡ Espèces Direct (1 Clic)'}</span>
              </button>

              <button
                id="btn-open-pos-checkout"
                type="button"
                onClick={() => setShowCheckoutModal(true)}
                className="w-full bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white py-2.5 px-2.5 rounded-xl font-bold text-xs shadow-xs flex items-center justify-center space-x-1.5 transition cursor-pointer"
                title="Choisir Orange Money, Moov, Wave, Crédit ou Client"
              >
                <CreditCard className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Paiements & Options</span>
              </button>
            </div>
          </div>
        )}

      </div>

      {/* Checkout Payment Modal */}
      {showCheckoutModal && (
        <CheckoutModal
          totalAmount={totalAmount}
          subtotal={subtotal}
          discount={overallDiscount}
          initialPaymentMethod={checkoutInitialOptions?.paymentMethod}
          initialReceivedAmount={checkoutInitialOptions?.receivedAmount}
          onSuccess={handleSaleSuccess}
          onClose={() => {
            setShowCheckoutModal(false);
            setCheckoutInitialOptions(null);
          }}
        />
      )}

      {/* Receipt Modal */}
      {lastCompletedSale && (
        <ReceiptModal
          sale={lastCompletedSale}
          business={business}
          onClose={() => setLastCompletedSale(null)}
          onCancelSale={cancelSale}
          autoPrint={true}
        />
      )}

      {/* Receipt from History Modal */}
      {viewReceiptFromHistory && (
        <ReceiptModal
          sale={viewReceiptFromHistory}
          business={business}
          onClose={() => setViewReceiptFromHistory(null)}
          onCancelSale={cancelSale}
          autoPrint={false}
        />
      )}

      {/* Recent Sales History Modal */}
      {showRecentSalesModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-slate-200">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm sm:text-base">Historique des Ventes Récentes</h3>
                <p className="text-xs text-slate-400">Tickets enregistrés dans le système</p>
              </div>
              <button
                onClick={() => setShowRecentSalesModal(false)}
                className="text-slate-400 hover:text-white p-1"
              >
                ✕
              </button>
            </div>
            <div className="p-4 max-h-96 overflow-y-auto divide-y divide-slate-100">
              {sales.length === 0 ? (
                <p className="text-center text-slate-400 text-xs py-8">Aucune vente enregistrée.</p>
              ) : (
                sales.slice(0, 20).map(sale => (
                  <div key={sale.id} className="py-3 flex items-center justify-between text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center space-x-2">
                        <span className={`font-bold ${sale.status === 'cancelled' ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                          {sale.receiptNumber}
                        </span>
                        <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded uppercase">
                          {sale.paymentMethod}
                        </span>
                        {sale.status === 'cancelled' && (
                          <span className="text-[10px] bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-bold">
                            Annulée
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {new Date(sale.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} • Par {sale.sellerName}
                        {sale.customerName && ` • Client: ${sale.customerName}`}
                      </p>
                      {sale.status === 'cancelled' && sale.cancellationReason && (
                        <p className="text-[10px] text-red-600 italic font-medium">
                          Motif : {sale.cancellationReason}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center space-x-2">
                      <span className={`font-extrabold ${sale.status === 'cancelled' ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                        {sale.total.toLocaleString()} {business.currency}
                      </span>
                      <button
                        onClick={() => {
                          setViewReceiptFromHistory(sale);
                        }}
                        className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold flex items-center space-x-1 cursor-pointer"
                        title="Voir / Imprimer le reçu"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        <span>Reçu</span>
                      </button>

                      {sale.status !== 'cancelled' && (
                        <button
                          onClick={() => setSaleToCancel(sale)}
                          className="p-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 text-xs font-semibold flex items-center space-x-1 cursor-pointer"
                          title="Annuler cette vente avec motif"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Annuler</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sale Cancellation Modal */}
      {saleToCancel && (
        <CancelSaleModal
          sale={saleToCancel}
          business={business}
          onClose={() => setSaleToCancel(null)}
          onConfirmCancel={async (saleId, reason) => {
            await cancelSale(saleId, reason);
            setSaleToCancel(null);
          }}
        />
      )}

      {/* BARCODE SCANNER MODAL */}
      {showScanner && (
        <BarcodeScanner
          title="Scanner pour vendre"
          subtitle="Placez le code-barres de l'article face à la caméra."
          onScan={(decodedText) => {
            setShowScanner(false);
            handleDetectedBarcode(decodedText, undefined, 'camera');
          }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* CUSTOMER DISPLAY / 2ND SCREEN GUIDE MODAL */}
      {showDisplayGuideModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-slate-200">
            <div className="p-5 bg-gradient-to-r from-slate-900 to-blue-950 text-white flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="h-10 w-10 rounded-xl bg-blue-600/30 border border-blue-400/40 flex items-center justify-center text-blue-300">
                  <Tv className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base">Afficheur Client (2ème Écran)</h3>
                  <p className="text-xs text-blue-200">Affichage en temps réel pour caisse double écran</p>
                </div>
              </div>
              <button
                onClick={() => setShowDisplayGuideModal(false)}
                className="text-slate-400 hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs sm:text-sm text-slate-600">
              <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl text-blue-900">
                <p className="font-semibold mb-1 flex items-center gap-1.5 text-blue-800">
                  <Sparkles className="h-4 w-4 text-blue-600" />
                  Synchronisation Instantanée (0ms)
                </p>
                <p className="text-xs text-blue-700">
                  Dès que vous ajoutez, modifiez ou supprimez un article dans le catalogue, le 2ème écran affiche automatiquement les articles, le montant total, et la monnaie à rendre au client.
                </p>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2">
                <button
                  onClick={() => {
                    const customerUrl = `${window.location.origin}${window.location.pathname}?display=customer`;
                    window.open(customerUrl, 'BizPilotCustomerDisplay', 'width=1024,height=768');
                    setShowDisplayGuideModal(false);
                  }}
                  className="w-full bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white py-3 px-4 rounded-xl font-bold flex items-center justify-center space-x-2 transition shadow-md cursor-pointer"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>Ouvrir la Fenêtre de l'Écran Client</span>
                </button>

                <button
                  onClick={copyDisplayUrl}
                  className="w-full bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 py-2.5 px-4 rounded-xl font-semibold flex items-center justify-center space-x-2 transition cursor-pointer"
                >
                  {copiedLink ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4 text-slate-500" />}
                  <span>{copiedLink ? 'Lien de l\'écran client copié !' : 'Copier le lien pour une tablette ou autre écran'}</span>
                </button>

                <button
                  onClick={() => {
                    setShowDisplayGuideModal(false);
                    setActiveTab('customer_display');
                  }}
                  className="w-full bg-slate-100 hover:bg-slate-200 text-slate-800 py-2.5 px-4 rounded-xl font-semibold flex items-center justify-center space-x-2 transition cursor-pointer"
                >
                  <Tv className="h-4 w-4 text-indigo-600" />
                  <span>Tester & Prévisualiser dans BizPilot</span>
                </button>
              </div>

              {/* Guide steps */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">Configuration Windows & Double Écran :</h4>
                <ol className="list-decimal pl-4 space-y-1.5 text-xs text-slate-600">
                  <li><strong>Configurer Windows</strong> pour étendre le bureau sur les deux écrans (Touche Windows + P &rarr; <em>Étendre</em>).</li>
                  <li>Dans la caisse, cliquer sur <strong>« Ouvrir l’écran client »</strong>. Autoriser les fenêtres contextuelles (pop-ups) si le navigateur les bloque.</li>
                  <li>Déplacer cette fenêtre sur le deuxième écran, puis cliquer sur <strong>« Plein écran »</strong> (ou la touche <strong>F11</strong>).</li>
                  <li>Le panier et son total sont transmis instantanément à la fenêtre cliente. Après validation, elle conserve le total payé jusqu’au prochain panier.</li>
                  <li>La fenêtre se ferme automatiquement lorsque l’on quitte la vue caisse.</li>
                </ol>
                <div className="p-2.5 bg-slate-100 rounded-xl text-[11px] text-slate-500 font-medium">
                  💡 <em>Note : Ce mode concerne un moniteur de bureau standard (HDMI/VGA/DisplayPort), pas un afficheur série/USB à 2 lignes.</em>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating Cash Drawer Notification Banner */}
      {drawerToast && !showCashDrawerModal && (
        <div
          className={`fixed top-18 right-4 z-40 max-w-sm px-4 py-3 rounded-2xl shadow-2xl flex items-start space-x-3 border ${
            drawerToast.hardwareKicked
              ? 'bg-gradient-to-r from-emerald-700 to-emerald-600 text-white border-emerald-300'
              : 'bg-gradient-to-r from-amber-700 to-amber-600 text-white border-amber-300'
          }`}
        >
          <div className="h-9 w-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            <Unlock className="h-5 w-5 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-black text-xs sm:text-sm leading-tight">
              {drawerToast.hardwareKicked
                ? 'Signal envoyé au tiroir-caisse'
                : 'Tiroir non relié (son uniquement)'}
            </p>
            <p className="text-[11px] text-white/90 font-medium mt-0.5 leading-snug">
              {drawerToast.hardwareKicked
                ? drawerToast.reason
                : 'Aucune imprimante USB/Série/BLE connectée. Touchez ici pour configurer.'}
            </p>
            {!drawerToast.hardwareKicked && (
              <button
                type="button"
                onClick={() => {
                  setDrawerToast(null);
                  setShowCashDrawerModal(true);
                }}
                className="mt-1.5 text-[11px] font-bold underline text-white cursor-pointer"
              >
                Configurer le tiroir
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setDrawerToast(null)}
            className="text-white/75 hover:text-white p-0.5 cursor-pointer shrink-0"
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Cash Drawer Control & Configuration Modal */}
      {showCashDrawerModal && (
        <CashDrawerModal 
          onClose={() => setShowCashDrawerModal(false)} 
          operatorName={currentUser?.name}
        />
      )}

      {/* Floating Barcode Scanner / POS Feedback Toast */}
      {scanToast && !showScanner && (
        <div className="fixed top-18 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-6 z-40 max-w-sm sm:max-w-md w-[calc(100%-2rem)] animate-in slide-in-from-top-3 fade-in duration-150">
          <div className={`p-3.5 rounded-2xl shadow-2xl border flex items-start space-x-3 backdrop-blur-md ${
            scanToast.type === 'success'
              ? 'bg-emerald-900/95 text-white border-emerald-500/50 shadow-emerald-950/20'
              : scanToast.type === 'warning'
                ? 'bg-amber-900/95 text-white border-amber-500/50 shadow-amber-950/20'
                : scanToast.type === 'avoir'
                  ? 'bg-blue-900/95 text-white border-blue-500/50 shadow-blue-950/20'
                  : 'bg-rose-900/95 text-white border-rose-500/50 shadow-rose-950/20'
          }`}>
            <div className={`p-2 rounded-xl shrink-0 ${
              scanToast.type === 'success'
                ? 'bg-emerald-700/80 text-emerald-200'
                : scanToast.type === 'warning'
                  ? 'bg-amber-700/80 text-amber-200'
                  : scanToast.type === 'avoir'
                    ? 'bg-blue-700/80 text-blue-200'
                    : 'bg-rose-700/80 text-rose-200'
            }`}>
              {scanToast.type === 'success' && <CheckCircle2 className="h-5 w-5" />}
              {scanToast.type === 'warning' && <AlertTriangle className="h-5 w-5" />}
              {scanToast.type === 'avoir' && <Ticket className="h-5 w-5" />}
              {scanToast.type === 'error' && <AlertTriangle className="h-5 w-5" />}
            </div>
            <div className="flex-1 min-w-0 pr-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-extrabold text-xs sm:text-sm truncate">
                  {scanToast.title}
                </p>
                <div className="flex items-center space-x-1.5 shrink-0">
                  <span className="text-[10px] font-mono opacity-70">
                    {scanToast.saleToView ? 'Vente Caisse' : 'Scanner'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (scanToastTimeoutRef.current) clearTimeout(scanToastTimeoutRef.current);
                      setScanToast(null);
                    }}
                    className="p-0.5 rounded-lg text-white/70 hover:text-white hover:bg-white/15 transition cursor-pointer"
                    aria-label="Fermer la notification"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              {scanToast.subtitle && (
                <p className="text-[11px] leading-snug mt-0.5 opacity-90 text-slate-100">
                  {scanToast.subtitle}
                </p>
              )}
              {scanToast.saleToView && (
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setViewReceiptFromHistory(scanToast.saleToView!);
                      setScanToast(null);
                    }}
                    className="px-2.5 py-1 bg-white/20 hover:bg-white/30 active:bg-white/40 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Voir / Imprimer le ticket</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScanToast(null)}
                    className="px-2 py-1 text-white/70 hover:text-white text-xs cursor-pointer font-medium"
                  >
                    Fermer
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* UNASSIGNED BARCODE ATTRIBUTION MODAL */}
      {unassignedBarcodeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-2xs flex items-center justify-center p-3 animate-in fade-in duration-100">
          <div className="bg-white rounded-2xl max-w-lg w-full p-4 sm:p-5 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] flex flex-col">
            
            {/* Header */}
            <div className="flex items-start justify-between shrink-0">
              <div className="flex items-center space-x-2.5">
                <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-xl">
                  <Barcode className="h-6 w-6" />
                </div>
                <div>
                  <div className="flex items-center space-x-1.5">
                    <h4 className="font-extrabold text-sm sm:text-base text-slate-900">
                      Code-barres détecté
                    </h4>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                      Non attribué
                    </span>
                  </div>
                  <p className="text-xs font-mono font-black text-emerald-700 mt-0.5">
                    Code scanné : {unassignedBarcodeModal.code}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUnassignedBarcodeModal(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Explanation */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 shrink-0">
              💡 <strong>Code-barres bien détecté !</strong> Ce code n'est pas encore associé à un article de votre boutique. Choisissez ci-dessous à quel modèle ou article l'attribuer :
            </div>

            {/* Search Input */}
            <div className="relative shrink-0">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Rechercher l'article ou le modèle (ex: W572, M255, Robe...)"
                value={assignSearchTerm}
                onChange={(e) => setAssignSearchTerm(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
                autoFocus
              />
            </div>

            {/* Products List */}
            <div className="flex-1 overflow-y-auto space-y-1.5 divide-y divide-slate-100 min-h-[160px]">
              {products
                .filter(p => !p.archived)
                .filter(p => {
                  if (!assignSearchTerm.trim()) return true;
                  const term = assignSearchTerm.toLowerCase().trim();
                  return (
                    p.name.toLowerCase().includes(term) ||
                    p.sku.toLowerCase().includes(term) ||
                    (p.category && p.category.toLowerCase().includes(term))
                  );
                })
                .slice(0, 15)
                .map((p) => (
                  <div
                    key={p.id}
                    className="pt-2 flex items-center justify-between hover:bg-slate-50 p-2.5 rounded-xl transition"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="font-bold text-slate-900 text-xs sm:text-sm truncate">{p.name}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        Réf: {p.sku} • Prix: {p.salePrice.toLocaleString('fr-FR')} {business.currency} • Stock: {p.currentStock} {p.unit}
                        {p.barcode && <span className="ml-1 text-amber-600 font-sans">(Code actuel: {p.barcode})</span>}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const rawCode = unassignedBarcodeModal.info?.decoded || unassignedBarcodeModal.code;
                          const cleanBarcode = stripAimAndControlChars(rawCode).trim();
                          await updateProduct(p.id, { barcode: cleanBarcode });
                          if (p.currentStock > 0) {
                            addToCart(p, 1);
                          }
                          usbBarcodeScanner.playBeep();
                          showScanFeedback(
                            {
                              type: 'success',
                              title: `Code attribué à ${p.name}`,
                              subtitle: `Le code "${cleanBarcode}" est maintenant lié avec succès ! ${p.currentStock > 0 ? '+1 ajouté au panier !' : ''}`,
                            },
                            3500
                          );
                          setUnassignedBarcodeModal(null);
                        } catch (err) {
                          console.error('Erreur attribution code-barres:', err);
                        }
                      }}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs flex items-center space-x-1 shrink-0 cursor-pointer"
                    >
                      <span>Lier & Ajouter</span>
                    </button>
                  </div>
                ))}
            </div>

            {/* Footer */}
            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUnassignedBarcodeModal(null);
                    setShowBatchBarcodeModalPos(true);
                  }}
                  className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-lg flex items-center space-x-1 cursor-pointer transition"
                >
                  <Zap className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Lier tous les articles en 1 Clic ⚡</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cleanCode = stripAimAndControlChars(
                      unassignedBarcodeModal.info?.decoded || unassignedBarcodeModal.code
                    ).trim();
                    try {
                      if (cleanCode) {
                        sessionStorage.setItem('bizpilot_pending_new_barcode', cleanCode);
                      }
                    } catch {
                      // Ignore storage errors
                    }
                    setUnassignedBarcodeModal(null);
                    setActiveTab('products');
                  }}
                  className="text-blue-600 hover:text-blue-800 font-bold flex items-center space-x-1 cursor-pointer"
                >
                  <span>+ Créer un nouvel article</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setUnassignedBarcodeModal(null)}
                className="px-4 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl cursor-pointer"
              >
                Fermer
              </button>
            </div>

          </div>
        </div>
      )}

      {/* USB Barcode Scanner Diagnostics & Options Modal */}
      <UsbScannerModal
        isOpen={showUsbScannerModal}
        onClose={() => setShowUsbScannerModal(false)}
      />

      {/* Voice Command POS Assistant Modal */}
      <VoiceCommandModal
        isOpen={showVoiceModal}
        onClose={() => setShowVoiceModal(false)}
        products={products}
        cartItems={cart}
        cartTotal={totalAmount}
        currency={business.currency}
        hasLastSale={Boolean(lastPrintableSale || sales[0])}
        onAddToCart={(product, quantity) => {
          const isZeroStock = product.currentStock <= 0;
          addToCart(product, quantity);
          try {
            confetti({
              particleCount: 25,
              spread: 40,
              origin: { y: 0.85 }
            });
          } catch {}

          if (isZeroStock) {
            showScanFeedback(
              {
                type: 'warning',
                title: `Commande Vocale : ${product.name} (+${quantity})`,
                subtitle: `Stock informatique actuellement à 0 ${product.unit}. Vente autorisée en caisse.`,
              },
              5000
            );
          } else {
            showScanFeedback(
              {
                type: 'success',
                title: `Commande Vocale : ${product.name}`,
                subtitle: `+${quantity} ajouté(s) au panier (${(product.salePrice * quantity).toLocaleString('fr-FR')} ${business.currency})`,
              },
              4000
            );
          }
        }}
        onRemoveFromCart={(productId) => {
          removeFromCart(productId);
          showScanFeedback(
            {
              type: 'warning',
              title: 'Article retiré',
              subtitle: 'Le produit a été retiré du panier.',
            },
            3500
          );
        }}
        onClearCart={() => {
          clearCart();
          setOverallDiscount(0);
          showScanFeedback(
            {
              type: 'warning',
              title: 'Panier vidé',
              subtitle: 'Le panier est réinitialisé.',
            },
            3000
          );
        }}
        onCheckout={(options) => {
          setShowVoiceModal(false);
          setCheckoutInitialOptions(
            options ? { paymentMethod: options.paymentMethod, receivedAmount: options.receivedAmount } : null
          );
          setShowCheckoutModal(true);
        }}
        onDirectValidate={handleVoiceDirectValidate}
        onPrintLastReceipt={() => {
          const targetSale = lastPrintableSale || sales[0] || null;
          setShowVoiceModal(false);
          if (targetSale) {
            setLastCompletedSale(targetSale);
          }
        }}
        voiceTtsEnabled={voiceTtsEnabled}
        setVoiceTtsEnabled={setVoiceTtsEnabled}
        continuousMode={voiceContinuousMode}
        setContinuousMode={setVoiceContinuousMode}
      />

      {/* 1-CLICK BATCH BARCODE LINKING MODAL AT POS */}
      <BatchBarcodeModal
        isOpen={showBatchBarcodeModalPos}
        onClose={() => setShowBatchBarcodeModalPos(false)}
        products={products}
        businessCurrency={business.currency}
        businessName={business.name}
        onBatchUpdate={batchUpdateProducts}
      />

      {/* 1-CLICK VENTE EXPRESS MODAL FOR POPULAR PRODUCTS */}
      <ExpressSaleModal
        isOpen={showExpressSaleModal}
        onClose={() => setShowExpressSaleModal(false)}
        products={products}
        business={business}
        onExecuteSale={handleExecuteExpressSale}
      />
    </div>
  );
};
