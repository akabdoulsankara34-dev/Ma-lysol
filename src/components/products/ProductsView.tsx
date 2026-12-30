import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { Product } from '../../types';
import { BarcodeScanner } from '../BarcodeScanner';
import { usbBarcodeScanner, isProductBarcodeMatch, stripAimAndControlChars } from '../../lib/usbBarcodeScanner';
import { 
  Search, 
  Plus, 
  Edit, 
  Archive, 
  AlertTriangle, 
  CheckCircle2, 
  Package, 
  Filter, 
  Download, 
  Upload, 
  X, 
  Save, 
  ArrowUpDown,
  DollarSign,
  ScanBarcode,
  Barcode,
  Zap,
  Sparkles
} from 'lucide-react';
import { BatchBarcodeModal } from './BatchBarcodeModal';

export const PRESET_UNITS = [
  'Pièce',
  'Sac',
  'Carton',
  'Bidon',
  'Bouteille',
  'Paquet',
  'Sachet',
  'Kg',
  'Litre',
  'Flacon',
  'Boîte',
  'Plaquette',
  'Tube',
  'Paire',
  'Rouleau',
  'Mètre',
  'Lot',
];

export const CUSTOM_UNIT_SUGGESTIONS = [
  'Gélule',
  'Ampoule',
  'Dose',
  'Barre',
  'Fagot',
  'Ramette',
  'Botte',
  'Liasse',
  'Demi-carton',
  'Boîte de 10',
  'Centimètre',
  'Gramme',
];

export const ProductsView: React.FC = () => {
  const { products, addProduct, updateProduct, batchUpdateProducts, archiveProduct, business, currentUser, recordStockMovement } = useApp();

  const isOwner = currentUser.role === 'owner' || currentUser.role === 'admin';
  const isStockManager =
    currentUser.role === 'stock_manager' ||
    currentUser.role === 'manager' ||
    isOwner ||
    !!currentUser.permissions?.canAccessStock;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Tous');
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_stock' | 'low_stock' | 'out_of_stock' | 'archived' | 'without_barcode'>('all');

  // Modal State for Add / Edit / Batch Barcode
  const [showModal, setShowModal] = useState(false);
  const [showBatchBarcodeModal, setShowBatchBarcodeModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Form State
  const [formName, setFormName] = useState('');
  const [formSku, setFormSku] = useState('');
  const [formBarcode, setFormBarcode] = useState('');
  const [formCategory, setFormCategory] = useState('Épicerie');
  const [formUnitSelect, setFormUnitSelect] = useState('Pièce');
  const [formCustomUnit, setFormCustomUnit] = useState('');
  const [formPurchasePrice, setFormPurchasePrice] = useState<number>(0);
  const [formSalePrice, setFormSalePrice] = useState<number>(0);
  const [formWholesalePrice, setFormWholesalePrice] = useState<number>(0);
  const [formSemiWholesalePrice, setFormSemiWholesalePrice] = useState<number>(0);
  const [formCurrentStock, setFormCurrentStock] = useState<number>(0);
  const [formAlertThreshold, setFormAlertThreshold] = useState<string>('5');
  const [formIsPopular, setFormIsPopular] = useState<boolean>(false);
  const [formSupplier, setFormSupplier] = useState('');

  // Scanner State
  const [showScanner, setShowScanner] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<'search' | 'form' | 'quick_assign'>('search');
  const [quickScanProduct, setQuickScanProduct] = useState<Product | null>(null);
  const [scanNotice, setScanNotice] = useState<{ type: 'success' | 'info' | 'warning'; text: string } | null>(null);
  const scanNoticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showProductScanNotice = (text: string, type: 'success' | 'info' | 'warning' = 'success') => {
    if (scanNoticeTimeoutRef.current) clearTimeout(scanNoticeTimeoutRef.current);
    setScanNotice({ type, text });
    scanNoticeTimeoutRef.current = setTimeout(() => setScanNotice(null), 4500);
  };

  useEffect(() => {
    return () => {
      if (scanNoticeTimeoutRef.current) clearTimeout(scanNoticeTimeoutRef.current);
    };
  }, []);

  // Pre-fill Add Product modal if redirected from POS with an unassigned scanned barcode
  useEffect(() => {
    try {
      const pendingBarcode = sessionStorage.getItem('bizpilot_pending_new_barcode');
      if (pendingBarcode && isStockManager) {
        sessionStorage.removeItem('bizpilot_pending_new_barcode');
        const cleanCode = stripAimAndControlChars(pendingBarcode).trim();
        if (cleanCode) {
          isSubmittingProductRef.current = false;
          setIsSubmittingProduct(false);
          setEditingProduct(null);
          setFormName('');
          setFormSku(cleanCode);
          setFormBarcode(cleanCode);
          setFormCategory('Épicerie');
          setFormUnitSelect('Pièce');
          setFormCustomUnit('');
          setFormPurchasePrice(500);
          setFormSalePrice(700);
          setFormWholesalePrice(600);
          setFormSemiWholesalePrice(650);
          setFormCurrentStock(10);
          setFormAlertThreshold('5');
          setFormIsPopular(false);
          setFormSupplier('');
          setShowModal(true);
          showProductScanNotice(`Code-barres "${cleanCode}" prêt à être enregistré sur le nouvel article.`, 'info');
        }
      }
    } catch {
      // Ignore storage errors
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // USB Barcode Scanner listener on Products / Catalog page
  useEffect(() => {
    const unsubscribe = usbBarcodeScanner.subscribe((scannedCode, scanInfo) => {
      // Do not interfere with BatchBarcodeModal (Chrono-Scan) or camera scanner modal
      if (showBatchBarcodeModal || showScanner) return;

      const cleanCode = stripAimAndControlChars(scanInfo?.decoded || scannedCode).trim();
      if (!cleanCode) return;

      usbBarcodeScanner.playBeep();
      if (quickScanProduct) {
        updateProduct(quickScanProduct.id, { barcode: cleanCode });
        showProductScanNotice(`Code "${cleanCode}" attribué à ${quickScanProduct.name}.`, 'success');
        setQuickScanProduct(null);
      } else if (showModal) {
        setFormBarcode(cleanCode);
        setFormSku((prev) => (!prev || prev.startsWith('ART-') ? cleanCode : prev));
        showProductScanNotice(`Code-barres "${cleanCode}" capturé dans le formulaire.`, 'success');
      } else {
        const match = products.find((p) => !p.archived && isProductBarcodeMatch(p, cleanCode, scanInfo));
        if (match) {
          setSearchQuery(match.barcode || match.sku || match.name);
          showProductScanNotice(`Produit trouvé : ${match.name}`, 'success');
        } else {
          setSearchQuery(cleanCode);
          showProductScanNotice(`Aucun produit pour le code "${cleanCode}". Vous pouvez le créer.`, 'warning');
        }
      }
    });

    return () => {
      unsubscribe();
    };
  }, [showModal, showBatchBarcodeModal, showScanner, quickScanProduct, updateProduct, products]);

  // Quick Restock Modal
  const [restockProduct, setRestockProduct] = useState<Product | null>(null);
  const [restockQty, setRestockQty] = useState<string>('10');
  const [restockReason, setRestockReason] = useState<string>('Livraison fournisseur');
  const [isSubmittingRestock, setIsSubmittingRestock] = useState<boolean>(false);
  const isSubmittingRestockRef = useRef<boolean>(false);
  const [isSubmittingProduct, setIsSubmittingProduct] = useState<boolean>(false);
  const isSubmittingProductRef = useRef<boolean>(false);

  // Extract categories
  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      if (p.category) set.add(p.category);
    });
    return ['Tous', ...Array.from(set)];
  }, [products]);

  // Extract existing custom units already used in store
  const existingCustomUnits = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      if (p.unit && !PRESET_UNITS.includes(p.unit) && p.unit.toLowerCase() !== 'autre') {
        set.add(p.unit);
      }
    });
    return Array.from(set);
  }, [products]);

  // Open modal for new (optionally pre-filling a scanned barcode)
  const handleOpenAdd = (prefillBarcode?: string) => {
    const cleanBarcode = prefillBarcode ? stripAimAndControlChars(prefillBarcode).trim() : '';
    isSubmittingProductRef.current = false;
    setIsSubmittingProduct(false);
    setEditingProduct(null);
    setFormName('');
    setFormSku(cleanBarcode || `ART-${Math.floor(1000 + Math.random() * 9000)}`);
    setFormBarcode(cleanBarcode);
    setFormCategory('Épicerie');
    setFormUnitSelect('Pièce');
    setFormCustomUnit('');
    setFormPurchasePrice(500);
    setFormSalePrice(700);
    setFormWholesalePrice(600);
    setFormSemiWholesalePrice(650);
    setFormCurrentStock(10);
    setFormAlertThreshold('5');
    setFormIsPopular(false);
    setFormSupplier('');
    setShowModal(true);
  };

  // Open modal for edit
  const handleOpenEdit = (p: Product) => {
    isSubmittingProductRef.current = false;
    setIsSubmittingProduct(false);
    setEditingProduct(p);
    setFormName(p.name);
    setFormSku(p.sku);
    setFormBarcode(p.barcode || '');
    setFormCategory(p.category);
    
    // Check if unit is in standard preset or existing catalog units
    const currentUnit = p.unit || 'Pièce';
    if (PRESET_UNITS.includes(currentUnit) || existingCustomUnits.includes(currentUnit)) {
      setFormUnitSelect(currentUnit);
      setFormCustomUnit('');
    } else {
      setFormUnitSelect('Autre');
      setFormCustomUnit(currentUnit === 'Autre' ? '' : currentUnit);
    }

    setFormPurchasePrice(p.purchasePrice);
    setFormSalePrice(p.salePrice);
    setFormWholesalePrice(p.wholesalePrice || p.salePrice);
    setFormSemiWholesalePrice(p.semiWholesalePrice || p.salePrice);
    setFormCurrentStock(p.currentStock);
    setFormAlertThreshold(String(p.alertThreshold ?? 0));
    setFormIsPopular(!!p.isPopular);
    setFormSupplier(p.supplier || '');
    setShowModal(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingProductRef.current) return;
    if (!formName.trim() || formSalePrice <= 0) return;

    isSubmittingProductRef.current = true;
    setIsSubmittingProduct(true);

    // Resolve final unit (preset, existing custom, or user-defined custom unit)
    const finalUnit = formUnitSelect === 'Autre'
      ? (formCustomUnit.trim() || 'Autre')
      : formUnitSelect;

    const rawThreshold = formAlertThreshold.trim() === '' ? 0 : Number(formAlertThreshold);
    const parsedThreshold = Number.isFinite(rawThreshold) ? Math.max(0, Math.floor(rawThreshold)) : 0;

    const savePromise = editingProduct
      ? updateProduct(editingProduct.id, {
          name: formName.trim(),
          sku: formSku.trim(),
          barcode: formBarcode.trim() || undefined,
          category: formCategory,
          unit: finalUnit,
          purchasePrice: Number(formPurchasePrice),
          salePrice: Number(formSalePrice),
          wholesalePrice: Number(formWholesalePrice) || undefined,
          semiWholesalePrice: Number(formSemiWholesalePrice) || undefined,
          alertThreshold: parsedThreshold,
          isPopular: formIsPopular,
          supplier: formSupplier.trim() || undefined,
        })
      : addProduct({
          name: formName.trim(),
          sku: formSku.trim(),
          barcode: formBarcode.trim() || undefined,
          category: formCategory,
          unit: finalUnit,
          purchasePrice: Number(formPurchasePrice),
          salePrice: Number(formSalePrice),
          wholesalePrice: Number(formWholesalePrice) || undefined,
          semiWholesalePrice: Number(formSemiWholesalePrice) || undefined,
          currentStock: Number(formCurrentStock),
          alertThreshold: parsedThreshold,
          isPopular: formIsPopular,
          supplier: formSupplier.trim() || undefined,
          archived: false,
        });

    setShowModal(false);

    try {
      await savePromise;
    } catch (err) {
      console.warn('Product save sync notice:', err);
    } finally {
      isSubmittingProductRef.current = false;
      setIsSubmittingProduct(false);
    }
  };

  const handleExecuteRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRestockRef.current) return;
    const parsedQty = Math.floor(Number(restockQty.trim()));
    if (!restockProduct || !Number.isFinite(parsedQty) || parsedQty <= 0) return;

    isSubmittingRestockRef.current = true;
    setIsSubmittingRestock(true);
    const targetId = restockProduct.id;
    const targetReason = restockReason.trim() || 'Approvisionnement';

    const restockPromise = recordStockMovement(
      targetId,
      'in_purchase',
      parsedQty,
      targetReason
    );

    setRestockProduct(null);

    try {
      await restockPromise;
    } catch (err) {
      console.warn('Quick restock sync notice:', err);
    } finally {
      isSubmittingRestockRef.current = false;
      setIsSubmittingRestock(false);
    }
  };

  // Products without barcodes count
  const countWithoutBarcode = useMemo(() => {
    return products.filter(p => !p.archived && (!p.barcode || p.barcode.trim() === '')).length;
  }, [products]);

  // Filtered Products
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      // Archived filter
      if (statusFilter === 'archived') {
        if (!p.archived) return false;
      } else {
        if (p.archived) return false;
        if (statusFilter === 'in_stock' && p.currentStock <= 0) return false;
        if (statusFilter === 'low_stock' && (p.currentStock <= 0 || p.currentStock > p.alertThreshold)) return false;
        if (statusFilter === 'out_of_stock' && p.currentStock > 0) return false;
        if (statusFilter === 'without_barcode' && p.barcode && p.barcode.trim() !== '') return false;
      }

      // Category filter
      if (selectedCategory !== 'Tous' && p.category !== selectedCategory) return false;

      // Search
      const search = searchQuery.toLowerCase().trim();
      return (
        p.name.toLowerCase().includes(search) ||
        p.sku.toLowerCase().includes(search) ||
        (p.barcode && p.barcode.toLowerCase().includes(search)) ||
        p.category.toLowerCase().includes(search) ||
        (p.supplier && p.supplier.toLowerCase().includes(search))
      );
    });
  }, [products, statusFilter, selectedCategory, searchQuery]);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Catalogue & Produits
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Gérez vos articles, prix d'achat, prix de vente et seuils d'alerte en {business.currency}.
          </p>
        </div>

        <div className="flex items-center space-x-2">
          {isStockManager && (
            <>
              <button
                id="btn-batch-barcodes"
                type="button"
                onClick={() => setShowBatchBarcodeModal(true)}
                className="flex items-center space-x-2 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 active:scale-98 text-white px-3.5 sm:px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-xs transition cursor-pointer"
                title="Lier tous les articles existants à leur code-barres en un clic"
              >
                <Barcode className="h-4 w-4" />
                <span className="hidden sm:inline">Lier les Codes-Barres</span>
                <span className="sm:hidden">Codes-Barres</span>
                {countWithoutBarcode > 0 && (
                  <span className="px-1.5 py-0.5 bg-amber-400 text-slate-900 rounded-full text-[10px] font-black leading-none ml-0.5">
                    {countWithoutBarcode} à lier
                  </span>
                )}
              </button>

              <button
                id="btn-add-product"
                onClick={() => handleOpenAdd()}
                className="flex items-center space-x-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-xs transition cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Ajouter un Produit</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* 1-Click Barcode Linking Alert Banner */}
      {countWithoutBarcode > 0 && (
        <div className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 p-3 sm:p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-amber-100 text-amber-800 rounded-xl shrink-0">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-bold text-amber-950">
                {countWithoutBarcode} article{countWithoutBarcode > 1 ? 's n\'ont' : ' n\'a'} pas encore de code-barres
              </p>
              <p className="text-[11px] text-amber-700 mt-0.5">
                Vous pouvez lier automatiquement tous ces articles à leur modèle ou générer des codes en 1 clic.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowBatchBarcodeModal(true)}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center justify-center space-x-1.5 shrink-0 cursor-pointer"
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Lier en 1 Clic ⚡</span>
          </button>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          
          {/* Search Input */}
          <div className="relative flex-1 flex">
            <div className="relative flex-1">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Rechercher par nom, référence ou fournisseur..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-l-xl pl-9 pr-4 py-2 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button
              onClick={() => {
                setScannerTarget('search');
                setShowScanner(true);
              }}
              className="bg-slate-100 hover:bg-slate-200 border border-l-0 border-slate-200 rounded-r-xl px-3 flex items-center justify-center text-slate-600 transition"
              title="Scanner un code-barres"
            >
              <ScanBarcode className="h-4 w-4" />
            </button>
          </div>

          {/* Category Dropdown */}
          <div className="w-full sm:w-48">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {categories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          {/* Status Tabs */}
          <div className="flex items-center space-x-1 overflow-x-auto pb-1 sm:pb-0">
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                statusFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Tous ({products.filter(p => !p.archived).length})
            </button>
            <button
              onClick={() => setStatusFilter('without_barcode')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                statusFilter === 'without_barcode' ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
              }`}
            >
              Sans code ({countWithoutBarcode})
            </button>
            <button
              onClick={() => setStatusFilter('low_stock')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                statusFilter === 'low_stock' ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              Faible ({products.filter(p => !p.archived && p.currentStock > 0 && p.currentStock <= p.alertThreshold).length})
            </button>
            <button
              onClick={() => setStatusFilter('out_of_stock')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                statusFilter === 'out_of_stock' ? 'bg-red-600 text-white' : 'bg-red-50 text-red-800 hover:bg-red-100'
              }`}
            >
              Rupture ({products.filter(p => !p.archived && p.currentStock <= 0).length})
            </button>
            <button
              onClick={() => setStatusFilter('archived')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                statusFilter === 'archived' ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
              }`}
            >
              Archivés ({products.filter(p => p.archived).length})
            </button>
          </div>

        </div>
      </div>

      {/* Products Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider font-semibold text-[11px]">
              <tr>
                <th className="py-3.5 px-4">Article / Réf</th>
                <th className="py-3.5 px-3">Catégorie</th>
                <th className="py-3.5 px-3">Stock Actuel</th>
                {isOwner && <th className="py-3.5 px-3">Prix Achat</th>}
                <th className="py-3.5 px-3">Prix Vente</th>
                {isOwner && <th className="py-3.5 px-3">Marge Unitaire</th>}
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 space-y-3">
                    <Package className="h-8 w-8 mx-auto opacity-50 text-slate-400" />
                    <p className="font-semibold text-slate-600">Aucun produit ne correspond aux filtres.</p>
                    {isStockManager && searchQuery.trim() && (
                      <div className="pt-1 flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenAdd(searchQuery.trim())}
                          className="inline-flex items-center space-x-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Créer un produit avec « {searchQuery.trim()} »</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-semibold transition cursor-pointer"
                        >
                          Effacer
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                filteredProducts.map(p => {
                  const margin = p.salePrice - p.purchasePrice;
                  const marginPercent = p.purchasePrice > 0 ? Math.round((margin / p.purchasePrice) * 100) : 0;
                  const isOutOfStock = p.currentStock <= 0;
                  const isLowStock = p.currentStock > 0 && p.currentStock <= p.alertThreshold;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/80 transition">
                      
                      {/* Name & SKU */}
                      <td className="py-3 px-4">
                        <div className="flex items-center space-x-2.5">
                          <button
                            type="button"
                            onClick={() => updateProduct(p.id, { isPopular: !p.isPopular })}
                            className={`p-1 rounded-lg transition shrink-0 cursor-pointer ${
                              p.isPopular 
                                ? 'text-amber-500 hover:text-amber-600 bg-amber-50 hover:bg-amber-100' 
                                : 'text-slate-300 hover:text-amber-400 hover:bg-slate-100'
                            }`}
                            title={p.isPopular ? "Produit Populaire (cliquer pour retirer)" : "Marquer comme Produit Populaire (surveillance prioritaire)"}
                          >
                            <span className="text-base leading-none">⭐</span>
                          </button>
                          <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-700 font-bold flex items-center justify-center text-xs shrink-0 border border-blue-200">
                            {p.name.charAt(0)}
                          </div>
                          <div>
                            <div className="flex items-center space-x-2">
                              <p className="font-bold text-slate-900 text-xs sm:text-sm">{p.name}</p>
                              {p.isPopular && (
                                <span className="bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[9px] font-black uppercase px-1.5 py-0.2 rounded-full tracking-wider shadow-2xs">
                                  Populaire
                                </span>
                              )}
                            </div>
                            <div className="flex items-center space-x-2 mt-0.5">
                              <span className="text-[11px] text-slate-400 font-mono">
                                Réf: {p.sku} • {p.unit}
                              </span>
                              {p.barcode ? (
                                <span className="inline-flex items-center space-x-1 font-mono text-[10px] bg-slate-100 text-slate-700 px-1.5 py-0.2 rounded font-bold border border-slate-200">
                                  <Barcode className="h-3 w-3 text-slate-400" />
                                  <span>{p.barcode}</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setQuickScanProduct(p)}
                                  className="inline-flex items-center space-x-1 text-[10px] font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-1.5 py-0.2 rounded border border-blue-200 transition cursor-pointer"
                                  title="Scanner le code-barres avec la douchette USB pour l'attribuer à cet article"
                                >
                                  <Barcode className="h-3 w-3" />
                                  <span>+ Scanner code</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-3 px-3">
                        <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full text-[11px] font-medium">
                          {p.category}
                        </span>
                      </td>

                      {/* Stock Level */}
                      <td className="py-3 px-3">
                        <div className="flex items-center space-x-2">
                          <span className={`font-extrabold text-xs px-2 py-0.5 rounded-md ${
                            isOutOfStock 
                              ? 'bg-red-100 text-red-800' 
                              : isLowStock 
                              ? 'bg-amber-100 text-amber-800' 
                              : 'bg-emerald-50 text-emerald-800'
                          }`}>
                            {p.currentStock} {p.unit}
                          </span>
                          {isStockManager ? (
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(p)}
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border transition cursor-pointer ${
                                isLowStock
                                  ? 'text-amber-700 bg-amber-50 border-amber-200 hover:bg-amber-100'
                                  : 'text-slate-500 bg-slate-50 border-slate-200 hover:border-blue-300 hover:text-blue-700'
                              }`}
                              title="Cliquer pour modifier le seuil d'alerte de cet article"
                            >
                              Seuil: {p.alertThreshold}
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400 font-medium hidden sm:inline">
                              (Seuil: {p.alertThreshold})
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Purchase Price (Owner only) */}
                      {isOwner && (
                        <td className="py-3 px-3 font-medium text-slate-500">
                          {p.purchasePrice.toLocaleString()} {business.currency}
                        </td>
                      )}

                      {/* Sale Price */}
                      <td className="py-3 px-3 font-black text-slate-900">
                        {p.salePrice.toLocaleString()} {business.currency}
                      </td>

                      {/* Margin (Owner only) */}
                      {isOwner && (
                        <td className="py-3 px-3">
                          <span className="font-bold text-blue-700">
                            +{margin.toLocaleString()} {business.currency}
                          </span>
                          <span className="text-[10px] text-blue-600 block">
                            ({marginPercent}%)
                          </span>
                        </td>
                      )}

                      {/* Actions */}
                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        {/* Quick Restock */}
                        {isStockManager && !p.archived && (
                          <button
                            onClick={() => {
                              isSubmittingRestockRef.current = false;
                              setIsSubmittingRestock(false);
                              setRestockProduct(p);
                              setRestockQty('10');
                            }}
                            className="px-2 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-xs font-semibold transition"
                            title="Entrée de stock rapide"
                          >
                            + Réappro
                          </button>
                        )}

                        {/* Edit */}
                        {isStockManager && (
                          <button
                            onClick={() => handleOpenEdit(p)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
                            title="Modifier"
                          >
                            <Edit className="h-4 w-4" />
                          </button>
                        )}

                        {/* Archive */}
                        {isOwner && !p.archived && (
                          <button
                            onClick={() => {
                              if (window.confirm(`Voulez-vous archiver le produit "${p.name}" ? Son historique de vente sera préservé.`)) {
                                archiveProduct(p.id);
                              }
                            }}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                            title="Archiver"
                          >
                            <Archive className="h-4 w-4" />
                          </button>
                        )}
                      </td>

                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD / EDIT PRODUCT MODAL */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-modal-title"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[92dvh] sm:max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-slate-200">
            <div className="px-4 py-3.5 sm:p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <h3 id="product-modal-title" className="font-bold text-sm sm:text-base truncate pr-2">
                {editingProduct ? 'Modifier le Produit' : 'Ajouter un Nouvel Article'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-300 hover:text-white p-1.5 -mr-1 rounded-lg hover:bg-white/10 transition cursor-pointer shrink-0"
                aria-label="Fermer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3.5">
                <div>
                  <label htmlFor="product-form-name" className="block text-xs font-bold text-slate-700 mb-1">
                    Nom de l'article *
                  </label>
                  <input
                    id="product-form-name"
                    type="text"
                    required
                    placeholder="Ex: Sac de Riz Parfumé 25kg"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 sm:py-2 text-base sm:text-sm text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Référence / SKU</label>
                    <input
                      type="text"
                      value={formSku}
                      onChange={(e) => setFormSku(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm sm:text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      placeholder="Ex: ART-1001"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1 order-3 sm:order-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span>Code-barres</span>
                      <span className="text-[10px] text-blue-600 font-normal">Caméra ou USB</span>
                    </label>
                    <div className="flex">
                      <input
                        type="text"
                        value={formBarcode}
                        onChange={(e) => setFormBarcode(e.target.value)}
                        placeholder="Scannez ou tapez..."
                        className="w-full min-w-0 bg-slate-50 border border-slate-300 rounded-l-xl px-3 py-2 text-sm sm:text-xs text-slate-800 font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setScannerTarget('form');
                          setShowScanner(true);
                        }}
                        className="bg-blue-50 hover:bg-blue-100 text-blue-700 px-3 sm:px-2.5 border border-l-0 border-slate-300 rounded-r-xl transition flex items-center justify-center cursor-pointer shrink-0"
                        title="Scanner le code-barres avec la caméra"
                      >
                        <ScanBarcode className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="order-2 sm:order-3">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Catégorie</label>
                    <input
                      type="text"
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      placeholder="Ex: Épicerie, Boissons..."
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm sm:text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-2">
                  <div className="col-span-2 sm:col-span-1">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700">Unité</label>
                      {formUnitSelect === 'Autre' && (
                        <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.2 rounded">
                          Personnalisée
                        </span>
                      )}
                    </div>
                    <select
                      value={formUnitSelect}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormUnitSelect(val);
                        if (val !== 'Autre') {
                          setFormCustomUnit('');
                        }
                      }}
                      className={`w-full border rounded-xl px-2.5 py-2 text-sm sm:text-xs font-semibold transition ${
                        formUnitSelect === 'Autre'
                          ? 'bg-amber-50/70 border-amber-300 text-amber-950 focus:border-amber-500 focus:ring-1 focus:ring-amber-500'
                          : 'bg-slate-50 border-slate-300 text-slate-800 focus:bg-white focus:border-blue-500'
                      }`}
                    >
                      <optgroup label="Unités standards">
                        {PRESET_UNITS.map(u => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </optgroup>

                      {existingCustomUnits.length > 0 && (
                        <optgroup label="Unités déjà enregistrées dans votre boutique">
                          {existingCustomUnits.map(u => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </optgroup>
                      )}

                      <optgroup label="Autre type d'article">
                        <option value="Autre">Autre (préciser l'unité)...</option>
                      </optgroup>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Prix d'Achat ({business.currency})</label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={formPurchasePrice}
                      onChange={(e) => setFormPurchasePrice(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-sm sm:text-xs font-bold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Prix Détail ({business.currency}) *</label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      required
                      value={formSalePrice}
                      onChange={(e) => setFormSalePrice(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-blue-300 rounded-xl px-2.5 py-2 text-sm sm:text-xs font-bold text-blue-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Carte de saisie de l'unité personnalisée si "Autre" est sélectionné */}
                {formUnitSelect === 'Autre' && (
                  <div className="bg-gradient-to-r from-amber-50 to-orange-50/80 border border-amber-200 rounded-xl p-3 space-y-2 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <label className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                        Préciser l'unité personnalisée
                        <span className="text-red-500">*</span>
                      </label>
                      <span className="text-[11px] font-mono text-amber-900 bg-amber-200/70 px-2 py-0.5 rounded-md font-bold">
                        Aperçu : {formCurrentStock || 0} {formCustomUnit.trim() || 'Autre'}
                      </span>
                    </div>

                    <input
                      type="text"
                      required
                      value={formCustomUnit}
                      onChange={(e) => setFormCustomUnit(e.target.value)}
                      placeholder="Ex: Boîte de 10, Flacon 250ml, Ampoule, Rame..."
                      className="w-full bg-white border border-amber-300 focus:border-amber-500 rounded-xl px-3 py-2 text-sm sm:text-xs font-bold text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400/50"
                      autoFocus
                    />

                    <div>
                      <p className="text-[10px] text-slate-500 font-medium mb-1">Suggestions rapides (cliquez pour appliquer) :</p>
                      <div className="flex flex-wrap gap-1.5">
                        {CUSTOM_UNIT_SUGGESTIONS.map((sugg) => (
                          <button
                            key={sugg}
                            type="button"
                            onClick={() => setFormCustomUnit(sugg)}
                            className={`text-[11px] px-2.5 py-0.5 rounded-lg border font-medium transition cursor-pointer ${
                              formCustomUnit.trim().toLowerCase() === sugg.toLowerCase()
                                ? 'bg-amber-600 text-white border-amber-600 font-bold shadow-xs'
                                : 'bg-white text-slate-700 border-amber-200 hover:border-amber-400 hover:bg-amber-100/50'
                            }`}
                          >
                            + {sugg}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 sm:gap-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Prix Demi-Gros ({business.currency})</label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={formSemiWholesalePrice}
                      onChange={(e) => setFormSemiWholesalePrice(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-amber-300 rounded-xl px-2.5 py-2 text-sm sm:text-xs font-bold text-amber-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Prix Gros ({business.currency})</label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={formWholesalePrice}
                      onChange={(e) => setFormWholesalePrice(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-emerald-300 rounded-xl px-2.5 py-2 text-sm sm:text-xs font-bold text-emerald-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {/* Seuil minimum d'alerte et Statut Produit Populaire */}
                <div className="p-3 sm:p-3.5 bg-amber-50/70 rounded-xl border border-amber-200 space-y-3">
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    {!editingProduct && (
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1">Stock Initial</label>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          value={formCurrentStock}
                          onChange={(e) => setFormCurrentStock(Number(e.target.value))}
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 sm:py-1.5 text-sm sm:text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    )}
                    <div className={editingProduct ? 'col-span-2' : ''}>
                      <label className="block text-xs font-bold text-amber-950 mb-1">
                        Seuil d'Alerte *
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="1"
                        required
                        value={formAlertThreshold}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setFormAlertThreshold(e.target.value)}
                        className="w-full bg-white border border-amber-300 rounded-lg px-2.5 py-2 sm:py-1.5 text-sm sm:text-xs font-black text-amber-950 focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500 -mt-1.5">
                    Un indicateur d'alerte s'allumera dès que le stock descend à ou sous ce seuil de sécurité.
                  </p>

                  <label className="flex items-start space-x-2.5 cursor-pointer pt-2 border-t border-amber-200/60">
                    <input
                      type="checkbox"
                      checked={formIsPopular}
                      onChange={(e) => setFormIsPopular(e.target.checked)}
                      className="h-4 w-4 mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500 shrink-0"
                    />
                    <div>
                      <span className="text-xs font-bold text-slate-900 block">
                        ⭐ Produit Populaire / Phare (Ne jamais tomber en rupture)
                      </span>
                      <p className="text-[10px] text-slate-500">
                        Active une surveillance renforcée et des alertes prioritaires dans la gestion des stocks.
                      </p>
                    </div>
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Fournisseur (Facultatif)</label>
                  <input
                    type="text"
                    placeholder="Ex: Grossiste Rood-Woko, SN-CITEC..."
                    value={formSupplier}
                    onChange={(e) => setFormSupplier(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm sm:text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="shrink-0 flex items-center justify-end gap-2 px-4 sm:px-5 py-3 border-t border-slate-200 bg-white pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2.5 sm:py-2 text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingProduct}
                  className="px-5 py-2.5 sm:py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSubmittingProduct ? 'Enregistrement...' : editingProduct ? 'Mettre à jour' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QUICK RESTOCK MODAL */}
      {restockProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden border border-slate-200">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-2">
                <h3 className="font-bold text-sm">Entrée de Stock / Réapprovisionnement</h3>
                <p className="text-xs text-blue-300 truncate">{restockProduct.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setRestockProduct(null)}
                className="text-slate-300 hover:text-white p-1.5 rounded-lg hover:bg-white/10 shrink-0 cursor-pointer"
                aria-label="Fermer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleExecuteRestock} className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain flex-1 min-h-0">
              <div className="p-3 bg-slate-50 rounded-xl text-xs flex justify-between">
                <span>Stock Actuel :</span>
                <span className="font-bold text-slate-900">{restockProduct.currentStock} {restockProduct.unit}</span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Quantité reçue ({restockProduct.unit}) *
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  required
                  value={restockQty}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setRestockQty(e.target.value)}
                  className="w-full bg-slate-50 border border-blue-300 rounded-xl px-3 py-2 text-sm font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Motif / Numéro de facture fournisseur
                </label>
                <input
                  type="text"
                  value={restockReason}
                  onChange={(e) => setRestockReason(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800"
                />
              </div>

              <div className="p-3 bg-blue-50 rounded-xl text-xs text-blue-950 flex justify-between font-semibold">
                <span>Nouveau stock calculé :</span>
                <span className="text-sm font-black">{restockProduct.currentStock + Math.max(0, Math.floor(Number(restockQty) || 0))} {restockProduct.unit}</span>
              </div>

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRestockProduct(null)}
                  className="px-4 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingRestock}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSubmittingRestock ? 'Validation...' : "Valider l'entrée"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QUICK SCAN BARCODE MODAL FOR PRODUCT */}
      {quickScanProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-3 overflow-hidden animate-in fade-in duration-100">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full max-h-[92dvh] overflow-y-auto overscroll-contain p-4 sm:p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="p-2.5 bg-blue-100 text-blue-700 rounded-xl">
                  <Barcode className="h-6 w-6" />
                </div>
                <div>
                  <h4 className="font-extrabold text-sm sm:text-base text-slate-900">
                    Scanner le Code-barres
                  </h4>
                  <p className="text-xs text-slate-500 font-bold">
                    Pour : <span className="text-blue-600">{quickScanProduct.name}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickScanProduct(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 bg-slate-900 text-white rounded-2xl text-center space-y-2 border border-slate-800 shadow-inner">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block animate-ping mr-2"></span>
              <p className="font-extrabold text-sm text-emerald-400">ÉCOUTE DOUCHETTE USB ACTIVE</p>
              <p className="text-xs text-slate-300">
                Pointez votre douchette USB sur le code-barres de l'article, ou utilisez la caméra ci-dessous.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setScannerTarget('quick_assign');
                setShowScanner(true);
              }}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs transition flex items-center justify-center space-x-2 cursor-pointer"
            >
              <ScanBarcode className="h-4 w-4" />
              <span>Scanner avec la caméra</span>
            </button>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => {
                  const autoCode = `618${Math.floor(100000000 + Math.random() * 900000000)}`;
                  updateProduct(quickScanProduct.id, { barcode: autoCode });
                  usbBarcodeScanner.playBeep();
                  showProductScanNotice(`Code "${autoCode}" généré pour ${quickScanProduct.name}.`, 'success');
                  setQuickScanProduct(null);
                }}
                className="text-xs font-bold text-slate-500 hover:text-blue-600 underline cursor-pointer"
              >
                Générer un code aléatoire
              </button>
              <button
                type="button"
                onClick={() => setQuickScanProduct(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BARCODE SCANNER MODAL */}
      {showScanner && (
        <BarcodeScanner
          title={
            scannerTarget === 'form'
              ? 'Scanner le code-barres du produit'
              : scannerTarget === 'quick_assign'
                ? `Attribuer à ${quickScanProduct?.name || 'l’article'}`
                : 'Rechercher par code-barres'
          }
          subtitle={
            scannerTarget === 'form'
              ? 'Le code sera automatiquement ajouté dans le formulaire.'
              : scannerTarget === 'quick_assign'
                ? 'Le code scanné sera lié immédiatement à ce produit.'
                : 'Scannez un article pour le retrouver ou le créer.'
          }
          onScan={(decodedText) => {
            const cleanCode = stripAimAndControlChars(decodedText).trim();
            setShowScanner(false);
            if (!cleanCode) return;

            usbBarcodeScanner.playBeep();

            if (scannerTarget === 'search') {
              const match = products.find((p) => !p.archived && isProductBarcodeMatch(p, cleanCode));
              if (match) {
                setSearchQuery(match.barcode || match.sku || match.name);
                showProductScanNotice(`Produit trouvé : ${match.name}`, 'success');
              } else {
                setSearchQuery(cleanCode);
                showProductScanNotice(`Aucun produit pour le code "${cleanCode}". Cliquez sur « Créer un produit » pour l'ajouter.`, 'warning');
              }
            } else if (scannerTarget === 'form') {
              setFormBarcode(cleanCode);
              setFormSku((prev) => (!prev || prev.startsWith('ART-') ? cleanCode : prev));
              showProductScanNotice(`Code-barres "${cleanCode}" ajouté au formulaire.`, 'success');
            } else if (scannerTarget === 'quick_assign' && quickScanProduct) {
              updateProduct(quickScanProduct.id, { barcode: cleanCode });
              showProductScanNotice(`Code "${cleanCode}" attribué à ${quickScanProduct.name}.`, 'success');
              setQuickScanProduct(null);
            }
          }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* Floating Scan Feedback Notice */}
      {scanNotice && (
        <div className="fixed top-18 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-6 z-60 max-w-sm w-[calc(100%-2rem)] animate-in slide-in-from-top-2 fade-in duration-150">
          <div className={`px-4 py-3 rounded-2xl shadow-xl border text-xs font-bold flex items-center space-x-2.5 ${
            scanNotice.type === 'success'
              ? 'bg-emerald-900 text-white border-emerald-500/50'
              : scanNotice.type === 'warning'
                ? 'bg-amber-900 text-white border-amber-500/50'
                : 'bg-blue-900 text-white border-blue-500/50'
          }`}>
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="flex-1 leading-snug">{scanNotice.text}</span>
            <button
              type="button"
              onClick={() => setScanNotice(null)}
              className="opacity-70 hover:opacity-100 p-0.5 cursor-pointer"
              aria-label="Fermer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 1-CLICK BATCH BARCODE LINKING MODAL */}
      <BatchBarcodeModal
        isOpen={showBatchBarcodeModal}
        onClose={() => setShowBatchBarcodeModal(false)}
        products={products}
        businessCurrency={business.currency}
        businessName={business.name}
        onBatchUpdate={batchUpdateProducts}
      />
    </div>
  );
};
