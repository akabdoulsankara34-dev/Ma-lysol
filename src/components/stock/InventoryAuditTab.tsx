import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { InventoryItemCount, InventoryScope, InventorySession } from '../../types';
import {
  computeInventorySummary,
  INVENTORY_DISCREPANCY_REASONS,
  printInventoryReport,
  exportInventoryCsv,
} from '../../lib/inventoryReport';
import { BarcodeScanner } from '../BarcodeScanner';
import { usbBarcodeScanner, normalizeBarcode } from '../../lib/usbBarcodeScanner';
import {
  ClipboardList,
  Plus,
  Search,
  ScanBarcode,
  Save,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Download,
  X,
  ArrowLeft,
  History,
  Minus,
  Equal,
  RefreshCw,
  Ban,
  Eye,
  TrendingDown,
  TrendingUp,
  PackageCheck,
  AlertOctagon,
} from 'lucide-react';

interface InventoryAuditTabProps {
  onShowToast?: (message: string) => void;
  openCreateRequestKey?: number;
}

type CountFilter = 'all' | 'uncounted' | 'counted' | 'discrepancy' | 'shortage' | 'surplus' | 'match';

export const InventoryAuditTab: React.FC<InventoryAuditTabProps> = ({
  onShowToast,
  openCreateRequestKey = 0,
}) => {
  const {
    business,
    products,
    inventorySessions,
    createInventorySession,
    saveInventorySessionDraft,
    validateInventorySession,
    cancelInventorySession,
    currentUser,
  } = useApp();

  // Active selected session (either counting in_progress or viewing validated/cancelled detail)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [draftItems, setDraftItems] = useState<InventoryItemCount[]>([]);
  const [draftNotes, setDraftNotes] = useState<string>('');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Filters inside counting / detail view
  const [searchQuery, setSearchQuery] = useState('');
  const [countFilter, setCountFilter] = useState<CountFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Create Modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newScope, setNewScope] = useState<InventoryScope>('all');
  const [newCategory, setNewCategory] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Validate Modal state
  const [showValidateModal, setShowValidateModal] = useState(false);
  const [applyToStock, setApplyToStock] = useState(true);
  const [recordShortageAsExpense, setRecordShortageAsExpense] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const isValidatingRef = useRef(false);
  const [validateError, setValidateError] = useState<string | null>(null);

  // Cancel & Fill-All inline confirmations
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [showFillConfirm, setShowFillConfirm] = useState(false);

  // Scanner state
  const [showScanner, setShowScanner] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);
  const scanTimeoutRef = useRef<number | null>(null);

  // Save draft state
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(null);

  // Open create modal when requested from parent header button
  useEffect(() => {
    if (openCreateRequestKey > 0) {
      setCreateError(null);
      setNewTitle(`Inventaire du ${new Date().toLocaleDateString('fr-FR')}`);
      setShowCreateModal(true);
    }
  }, [openCreateRequestKey]);

  // Categories from active products
  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      if (!p.archived && p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [products]);

  useEffect(() => {
    if (!newCategory && categories.length > 0) {
      setNewCategory(categories[0]);
    }
  }, [categories, newCategory]);

  const activeSession: InventorySession | null = useMemo(() => {
    if (!selectedSessionId) return null;
    return inventorySessions.find(s => s.id === selectedSessionId) || null;
  }, [selectedSessionId, inventorySessions]);

  const inProgressSessions = useMemo(
    () => inventorySessions.filter(s => s.status === 'in_progress'),
    [inventorySessions]
  );

  // Load items into local draft when switching session
  useEffect(() => {
    if (!activeSession) {
      setDraftItems([]);
      setDraftNotes('');
      setHasUnsavedChanges(false);
      return;
    }
    setDraftItems(activeSession.items.map(item => ({ ...item })));
    setDraftNotes(activeSession.notes || '');
    setHasUnsavedChanges(false);
    setCountFilter('all');
    setSearchQuery('');
    setCategoryFilter('all');
  }, [activeSession?.id]);

  // Live stock lookup map to detect concurrent sales/movements during audit
  const liveProductMap = useMemo(() => {
    const map = new Map<string, number>();
    products.forEach(p => map.set(p.id, p.currentStock));
    return map;
  }, [products]);

  const isEditable = activeSession?.status === 'in_progress';
  const currentItems = isEditable ? draftItems : activeSession?.items || [];
  const summary = useMemo(() => computeInventorySummary(currentItems), [currentItems]);

  // Categories within the current session
  const sessionCategories = useMemo(() => {
    const set = new Set<string>();
    currentItems.forEach(i => {
      if (i.category) set.add(i.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [currentItems]);

  // Filtered rows
  const filteredItems = useMemo(() => {
    return currentItems.filter(item => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const match =
          item.productName.toLowerCase().includes(q) ||
          item.sku.toLowerCase().includes(q) ||
          (item.barcode && item.barcode.toLowerCase().includes(q)) ||
          item.category.toLowerCase().includes(q);
        if (!match) return false;
      }

      const hasCount = item.realStock !== null && item.realStock !== undefined;
      const diff = hasCount ? Number(item.realStock) - Number(item.virtualStock) : null;

      switch (countFilter) {
        case 'uncounted':
          return !hasCount;
        case 'counted':
          return hasCount;
        case 'discrepancy':
          return diff !== null && diff !== 0;
        case 'shortage':
          return diff !== null && diff < 0;
        case 'surplus':
          return diff !== null && diff > 0;
        case 'match':
          return diff !== null && diff === 0;
        default:
          return true;
      }
    });
  }, [currentItems, categoryFilter, searchQuery, countFilter]);

  const concurrentDriftCount = useMemo(() => {
    if (!isEditable) return 0;
    return draftItems.reduce((acc, item) => {
      const live = liveProductMap.get(item.productId);
      return live !== undefined && live !== item.virtualStock ? acc + 1 : acc;
    }, 0);
  }, [isEditable, draftItems, liveProductMap]);

  // Count of products that match scope preview in create modal
  const scopePreviewCount = useMemo(() => {
    const activeProds = products.filter(p => !p.archived);
    if (newScope === 'category') return activeProds.filter(p => p.category === newCategory).length;
    if (newScope === 'popular') return activeProds.filter(p => !!p.isPopular).length;
    if (newScope === 'low') return activeProds.filter(p => p.currentStock <= p.alertThreshold).length;
    return activeProds.length;
  }, [products, newScope, newCategory]);

  const notify = (msg: string) => {
    if (onShowToast) onShowToast(msg);
  };

  const flashScanFeedback = (type: 'success' | 'warning', text: string) => {
    if (scanTimeoutRef.current) window.clearTimeout(scanTimeoutRef.current);
    setScanFeedback({ type, text });
    scanTimeoutRef.current = window.setTimeout(() => setScanFeedback(null), 3500);
  };

  useEffect(() => {
    return () => {
      if (scanTimeoutRef.current) window.clearTimeout(scanTimeoutRef.current);
    };
  }, []);

  const updateItemRealStock = (productId: string, nextValue: number | null) => {
    const nowIso = new Date().toISOString();
    setDraftItems(prev =>
      prev.map(item => {
        if (item.productId !== productId) return item;
        const cleanVal =
          nextValue === null || Number.isNaN(nextValue) ? null : Math.max(0, nextValue);
        const disc = cleanVal !== null ? cleanVal - item.virtualStock : null;
        return {
          ...item,
          realStock: cleanVal,
          discrepancy: disc,
          discrepancyValue: disc !== null ? disc * item.purchasePrice : null,
          countedAt: cleanVal !== null ? nowIso : undefined,
          countedBy: cleanVal !== null ? currentUser.name : undefined,
        };
      })
    );
    setHasUnsavedChanges(true);
  };

  const updateItemReason = (productId: string, reason: string) => {
    setDraftItems(prev =>
      prev.map(item => (item.productId === productId ? { ...item, reason: reason || undefined } : item))
    );
    setHasUnsavedChanges(true);
  };

  const handleRefreshVirtualStocks = () => {
    const nowIso = new Date().toISOString();
    setDraftItems(prev =>
      prev.map(item => {
        const live = liveProductMap.get(item.productId);
        if (live === undefined || live === item.virtualStock) return item;
        const disc = item.realStock !== null ? item.realStock - live : null;
        return {
          ...item,
          virtualStock: live,
          discrepancy: disc,
          discrepancyValue: disc !== null ? disc * item.purchasePrice : null,
          countedAt: item.realStock !== null ? item.countedAt || nowIso : undefined,
        };
      })
    );
    setHasUnsavedChanges(true);
    notify('Stocks virtuels actualisés avec les dernières ventes et entrées.');
  };

  const handleFillUncountedAsMatch = () => {
    const nowIso = new Date().toISOString();
    setDraftItems(prev =>
      prev.map(item => {
        if (item.realStock !== null && item.realStock !== undefined) return item;
        return {
          ...item,
          realStock: item.virtualStock,
          discrepancy: 0,
          discrepancyValue: 0,
          countedAt: nowIso,
          countedBy: currentUser.name,
        };
      })
    );
    setHasUnsavedChanges(true);
    setShowFillConfirm(false);
    notify('Tous les articles non comptés ont été alignés sur leur stock virtuel.');
  };

  // Barcode scan handler (USB douchette or camera) during active counting
  const handleBarcodeDetected = (rawCode: string) => {
    if (!isEditable) return;
    const clean = (rawCode || '').trim();
    if (!clean) return;

    const lower = clean.toLowerCase();
    const alts = [lower, normalizeBarcode(lower).toLowerCase(), lower.replace(/[-\s._]/g, '')];
    const target = draftItems.find(
      item =>
        alts.includes(item.sku.toLowerCase().trim()) ||
        (item.barcode && alts.includes(item.barcode.toLowerCase().trim())) ||
        alts.includes(item.sku.toLowerCase().replace(/[-\s._]/g, '')) ||
        (item.barcode && alts.includes(item.barcode.toLowerCase().replace(/[-\s._]/g, '')))
    );

    if (!target) {
      usbBarcodeScanner.playError();
      flashScanFeedback('warning', `Code "${clean}" absent de cet inventaire.`);
      return;
    }

    usbBarcodeScanner.playBeep();
    const nextQty = (target.realStock ?? 0) + 1;
    updateItemRealStock(target.productId, nextQty);
    setSearchQuery(target.productName);
    setCountFilter('all');
    setHighlightedProductId(target.productId);
    flashScanFeedback('success', `${target.productName} : +1 (compté : ${nextQty} ${target.unit})`);
    setTimeout(() => setHighlightedProductId(prev => (prev === target.productId ? null : prev)), 2500);
  };

  useEffect(() => {
    if (!isEditable) return;
    const unsub = usbBarcodeScanner.subscribe((code) => {
      handleBarcodeDetected(code);
    });
    return () => unsub();
  }, [isEditable, draftItems]);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    setCreateError(null);
    setIsCreating(true);
    try {
      const created = await createInventorySession({
        title: newTitle.trim() || `Inventaire du ${new Date().toLocaleDateString('fr-FR')}`,
        scope: newScope,
        categoryFilter: newScope === 'category' ? newCategory : undefined,
        notes: newNotes.trim() || undefined,
      });
      setShowCreateModal(false);
      setNewNotes('');
      setSelectedSessionId(created.id);
      notify(`Inventaire ${created.reference} ouvert (${created.totalItems} articles).`);
    } catch (err: any) {
      setCreateError(err?.message || 'Impossible de créer la session d’inventaire.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!activeSession || !isEditable || isSavingDraft) return;
    setIsSavingDraft(true);
    try {
      await saveInventorySessionDraft(activeSession.id, draftItems, draftNotes);
      setHasUnsavedChanges(false);
      notify(`Brouillon ${activeSession.reference} enregistré.`);
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleConfirmValidate = async () => {
    if (!activeSession || !isEditable || isValidatingRef.current) return;
    isValidatingRef.current = true;
    setIsValidating(true);
    setValidateError(null);
    try {
      const validated = await validateInventorySession(activeSession.id, draftItems, {
        applyToStock,
        recordShortageAsExpense,
        notes: draftNotes,
      });
      setHasUnsavedChanges(false);
      setShowValidateModal(false);
      notify(
        applyToStock
          ? `Inventaire ${validated.reference} validé et stocks mis à jour !`
          : `Inventaire ${validated.reference} archivé sans modifier les stocks.`
      );
    } catch (err: any) {
      setValidateError(err?.message || 'Erreur lors de la validation de l’inventaire.');
    } finally {
      isValidatingRef.current = false;
      setIsValidating(false);
    }
  };

  const handleCancelSession = async () => {
    if (!activeSession || !isEditable) return;
    await cancelInventorySession(activeSession.id, draftNotes);
    setShowCancelConfirm(false);
    setHasUnsavedChanges(false);
    notify(`Inventaire ${activeSession.reference} annulé.`);
  };

  const getStatusBadge = (status: InventorySession['status']) => {
    switch (status) {
      case 'validated':
        return (
          <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase px-2 py-0.5 rounded-full">
            <CheckCircle2 className="h-3 w-3" /> Validé
          </span>
        );
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1 bg-slate-200 text-slate-700 text-[10px] font-black uppercase px-2 py-0.5 rounded-full">
            <Ban className="h-3 w-3" /> Annulé
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-900 text-[10px] font-black uppercase px-2 py-0.5 rounded-full">
            <RefreshCw className="h-3 w-3" /> En cours
          </span>
        );
    }
  };

  const buildPrintableSession = (): InventorySession | null => {
    if (!activeSession) return null;
    if (!isEditable) return activeSession;
    return {
      ...activeSession,
      items: draftItems,
      ...summary,
      notes: draftNotes.trim() || undefined,
    };
  };

  // =========================================================================
  // VIEW A: SESSION LIST / HUB (when no session is open)
  // =========================================================================
  if (!activeSession) {
    const totalValidated = inventorySessions.filter(s => s.status === 'validated').length;
    const latestValidated = inventorySessions.find(s => s.status === 'validated');

    return (
      <div className="space-y-4">
        {/* Top intro & CTA */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5 text-indigo-600" />
              <h2 className="text-base sm:text-lg font-black text-slate-900">
                Inventaire : Stock Réel vs Stock Virtuel
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 max-w-2xl">
              Comparez votre stock physique compté en rayon au stock théorique enregistré en caisse, identifiez les manquants ou excédents en FCFA, puis régularisez automatiquement vos quantités.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setNewTitle(`Inventaire du ${new Date().toLocaleDateString('fr-FR')}`);
              setShowCreateModal(true);
            }}
            className="inline-flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-sm transition shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Nouvel Inventaire</span>
          </button>
        </div>

        {/* Resume active session banner */}
        {inProgressSessions.length > 0 && (
          <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-amber-950 font-black text-sm">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span>{inProgressSessions.length} inventaire(s) en cours de comptage</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {inProgressSessions.map(sess => {
                const pct = sess.totalItems > 0 ? Math.round((sess.countedItems / sess.totalItems) * 100) : 0;
                return (
                  <div
                    key={sess.id}
                    className="bg-white rounded-xl border border-amber-200 p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-black text-indigo-700">{sess.reference}</span>
                        <span className="text-[11px] font-bold text-slate-800 truncate">{sess.title}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {sess.countedItems}/{sess.totalItems} comptés ({pct}%) • {sess.discrepancyItems} écart(s)
                      </p>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full mt-1.5 overflow-hidden">
                        <div className="h-full bg-amber-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedSessionId(sess.id)}
                      className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                    >
                      Reprendre
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick stats */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Inventaires Validés</p>
            <p className="text-2xl font-black text-slate-900 mt-1">{totalValidated}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Sessions archivées</p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Dernier Impact Net</p>
            <p className={`text-xl font-black mt-1 ${
              !latestValidated
                ? 'text-slate-400'
                : latestValidated.netDiscrepancyValue < 0
                ? 'text-rose-700'
                : latestValidated.netDiscrepancyValue > 0
                ? 'text-emerald-700'
                : 'text-slate-800'
            }`}>
              {latestValidated
                ? `${latestValidated.netDiscrepancyValue > 0 ? '+' : ''}${latestValidated.netDiscrepancyValue.toLocaleString('fr-FR')} ${business.currency}`
                : '—'}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {latestValidated ? `${latestValidated.reference} (${latestValidated.discrepancyItems} écart(s))` : 'Aucun inventaire validé'}
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Stock Virtuel Actuel</p>
            <p className="text-2xl font-black text-indigo-700 mt-1">
              {products.filter(p => !p.archived).reduce((acc, p) => acc + p.currentStock, 0).toLocaleString('fr-FR')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Unités sur {products.filter(p => !p.archived).length} articles actifs
            </p>
          </div>
        </div>

        {/* History table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-600" />
              <h3 className="font-bold text-slate-900 text-sm">Historique des Inventaires</h3>
            </div>
            <span className="text-xs font-semibold text-slate-500">{inventorySessions.length} session(s)</span>
          </div>

          {inventorySessions.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-3">
              <PackageCheck className="h-10 w-10 text-slate-300 mx-auto" />
              <div>
                <p className="font-bold text-slate-700 text-sm">Aucun inventaire enregistré</p>
                <p className="text-xs text-slate-500 mt-1">
                  Lancez votre premier comptage physique pour vérifier si le stock réel correspond au stock virtuel.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setNewTitle(`Inventaire du ${new Date().toLocaleDateString('fr-FR')}`);
                  setShowCreateModal(true);
                }}
                className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Démarrer un inventaire
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider font-semibold text-[10px]">
                  <tr>
                    <th className="py-3 px-4">Référence & Titre</th>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Statut</th>
                    <th className="py-3 px-3 text-center">Comptés</th>
                    <th className="py-3 px-3 text-center">Écarts</th>
                    <th className="py-3 px-3 text-right">Impact Net</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inventorySessions.map(sess => (
                    <tr key={sess.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3 px-4">
                        <div className="font-mono text-[11px] font-black text-indigo-700">{sess.reference}</div>
                        <div className="font-bold text-slate-900">{sess.title}</div>
                        <div className="text-[10px] text-slate-400">Par {sess.createdByName}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-slate-600">
                        {new Date(sess.createdAt).toLocaleDateString('fr-FR')}
                        <div className="text-[10px] text-slate-400">
                          {new Date(sess.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </td>
                      <td className="py-3 px-3">{getStatusBadge(sess.status)}</td>
                      <td className="py-3 px-3 text-center font-mono font-bold">
                        {sess.countedItems}/{sess.totalItems}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className={`font-black px-2 py-0.5 rounded-full text-[11px] ${
                          sess.discrepancyItems > 0
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}>
                          {sess.discrepancyItems}
                        </span>
                      </td>
                      <td className={`py-3 px-3 text-right font-mono font-black whitespace-nowrap ${
                        sess.netDiscrepancyValue < 0
                          ? 'text-rose-700'
                          : sess.netDiscrepancyValue > 0
                          ? 'text-emerald-700'
                          : 'text-slate-600'
                      }`}>
                        {sess.netDiscrepancyValue > 0 ? '+' : ''}
                        {sess.netDiscrepancyValue.toLocaleString('fr-FR')} {business.currency}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedSessionId(sess.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-800 text-[11px] font-bold transition cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>{sess.status === 'in_progress' ? 'Compter' : 'Voir'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => printInventoryReport(sess, business)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                            title="Imprimer la fiche"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => exportInventoryCsv(sess, business.currency)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                            title="Exporter en CSV"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* CREATE SESSION MODAL */}
        {showCreateModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
              <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ClipboardList className="h-5 w-5 text-indigo-400" />
                  <h3 className="font-bold text-sm sm:text-base">Nouvel Inventaire Physique</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="text-slate-400 hover:text-white p-1 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleCreateSession} className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Titre de l'inventaire *</label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                    placeholder="Ex: Inventaire fin de mois, Rayon boissons..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Périmètre à contrôler</label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'all', label: 'Tout le catalogue' },
                      { id: 'category', label: 'Un rayon précis' },
                      { id: 'popular', label: 'Articles populaires' },
                      { id: 'low', label: 'En alerte / rupture' },
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setNewScope(opt.id as InventoryScope)}
                        className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                          newScope === opt.id
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {newScope === 'category' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Rayon / Catégorie</label>
                    <select
                      value={newCategory}
                      onChange={e => setNewCategory(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {categories.map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2 text-xs text-indigo-900 font-semibold">
                  {scopePreviewCount} article(s) actif(s) seront inclus. Leur stock virtuel actuel servira de référence de comparaison.
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Notes (optionnel)</label>
                  <textarea
                    rows={2}
                    value={newNotes}
                    onChange={e => setNewNotes(e.target.value)}
                    placeholder="Ex: Comptage avant livraison fournisseur..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                {createError && (
                  <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {createError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isCreating || scopePreviewCount === 0}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer"
                  >
                    {isCreating ? 'Ouverture...' : 'Démarrer le comptage'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW B: ACTIVE COUNTING OR READ-ONLY REPORT
  // =========================================================================
  const progressPct = summary.totalItems > 0 ? Math.round((summary.countedItems / summary.totalItems) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* Top Session Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={() => setSelectedSessionId(null)}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 shrink-0 cursor-pointer"
              title="Retour à la liste des inventaires"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-black text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                  {activeSession.reference}
                </span>
                <h2 className="text-base sm:text-lg font-black text-slate-900 truncate">
                  {activeSession.title}
                </h2>
                {getStatusBadge(activeSession.status)}
                {hasUnsavedChanges && (
                  <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                    Modifications non enregistrées
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Ouvert le {new Date(activeSession.createdAt).toLocaleString('fr-FR')} par {activeSession.createdByName}
                {activeSession.validatedAt && (
                  <> • Validé le {new Date(activeSession.validatedAt).toLocaleString('fr-FR')} par {activeSession.validatedByName}</>
                )}
              </p>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const printable = buildPrintableSession();
                if (printable) printInventoryReport(printable, business);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Imprimer</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const printable = buildPrintableSession();
                if (printable) exportInventoryCsv(printable, business.currency);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>

            {isEditable && (
              <>
                <button
                  type="button"
                  disabled={isSavingDraft}
                  onClick={handleSaveDraft}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{isSavingDraft ? 'Sauvegarde...' : 'Enregistrer brouillon'}</span>
                </button>
                <button
                  type="button"
                  disabled={summary.countedItems === 0}
                  onClick={() => {
                    setValidateError(null);
                    setShowValidateModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Valider l'inventaire</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Concurrent drift notice */}
        {isEditable && concurrentDriftCount > 0 && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                {concurrentDriftCount} article(s) ont eu un mouvement en caisse depuis l'ouverture de cet inventaire.
              </span>
            </div>
            <button
              type="button"
              onClick={handleRefreshVirtualStocks}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold shrink-0 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Actualiser le stock virtuel</span>
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-slate-50 rounded-xl border border-slate-200 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Progression comptage</p>
            <p className="text-lg font-black text-slate-900 mt-0.5">
              {summary.countedItems} <span className="text-xs font-semibold text-slate-500">/ {summary.totalItems} ({progressPct}%)</span>
            </p>
            <div className="w-full h-1.5 bg-slate-200 rounded-full mt-1.5 overflow-hidden">
              <div className="h-full bg-indigo-600 rounded-full transition-all" style={{ width: `${progressPct}%` }} />
            </div>
          </div>

          <div className="bg-slate-50 rounded-xl border border-slate-200 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Articles en écart</p>
            <p className={`text-lg font-black mt-0.5 ${summary.discrepancyItems > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
              {summary.discrepancyItems}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              {Math.max(0, summary.countedItems - summary.discrepancyItems)} conforme(s)
            </p>
          </div>

          <div className="bg-rose-50/70 rounded-xl border border-rose-200 p-3">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-800">Manquants (-)</p>
              <TrendingDown className="h-3.5 w-3.5 text-rose-600" />
            </div>
            <p className="text-lg font-black text-rose-700 mt-0.5 font-mono">
              -{summary.totalShortageValue.toLocaleString('fr-FR')} <span className="text-[10px] font-bold">{business.currency}</span>
            </p>
            <p className="text-[10px] text-rose-700/80 mt-0.5">{summary.totalShortageUnits} unité(s) manquante(s)</p>
          </div>

          <div className="bg-emerald-50/70 rounded-xl border border-emerald-200 p-3">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Excédents (+)</p>
              <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <p className="text-lg font-black text-emerald-700 mt-0.5 font-mono">
              +{summary.totalSurplusValue.toLocaleString('fr-FR')} <span className="text-[10px] font-bold">{business.currency}</span>
            </p>
            <p className="text-[10px] text-emerald-700/80 mt-0.5">{summary.totalSurplusUnits} unité(s) en surplus</p>
          </div>
        </div>
      </div>

      {/* Scan feedback banner */}
      {scanFeedback && (
        <div className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between ${
          scanFeedback.type === 'success'
            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
            : 'bg-amber-50 border-amber-300 text-amber-900'
        }`}>
          <span>{scanFeedback.text}</span>
          <button type="button" onClick={() => setScanFeedback(null)} className="p-0.5 cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Search, Scanner & Filters Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-1 gap-2 max-w-xl">
            <div className="relative flex-1">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Rechercher un article, SKU ou code-barres..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {isEditable && (
              <button
                type="button"
                onClick={() => setShowScanner(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                title="Scanner un code-barres pour incrémenter +1"
              >
                <ScanBarcode className="h-4 w-4" />
                <span className="hidden sm:inline">Scanner (+1)</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sessionCategories.length > 1 && (
              <select
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="all">Tous les rayons</option>
                {sessionCategories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            )}

            {isEditable && (
              <>
                <button
                  type="button"
                  onClick={() => setShowFillConfirm(true)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                  title="Remplit tous les articles non encore comptés avec leur valeur virtuelle"
                >
                  <Equal className="h-3.5 w-3.5" />
                  <span>Aligner non comptés</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCancelConfirm(true)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 text-xs font-bold cursor-pointer"
                >
                  <Ban className="h-3.5 w-3.5" />
                  <span>Annuler</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Inline confirmation for Fill Uncounted */}
        {showFillConfirm && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-indigo-950">
              Pré-remplir les {summary.totalItems - summary.countedItems} article(s) non compté(s) avec leur stock virtuel actuel ?
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowFillConfirm(false)}
                className="px-3 py-1 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Non
              </button>
              <button
                type="button"
                onClick={handleFillUncountedAsMatch}
                className="px-3 py-1 rounded-lg bg-indigo-600 text-white font-bold cursor-pointer"
              >
                Oui, aligner
              </button>
            </div>
          </div>
        )}

        {/* Inline confirmation for Cancel Session */}
        {showCancelConfirm && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-rose-950">
              Annuler cet inventaire ? Aucun stock ne sera modifié.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowCancelConfirm(false)}
                className="px-3 py-1 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Garder
              </button>
              <button
                type="button"
                onClick={handleCancelSession}
                className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
              >
                Confirmer l'annulation
              </button>
            </div>
          </div>
        )}

        {/* Filter tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {[
            { id: 'all', label: `Tous (${summary.totalItems})` },
            { id: 'uncounted', label: `Non comptés (${summary.totalItems - summary.countedItems})` },
            { id: 'counted', label: `Comptés (${summary.countedItems})` },
            { id: 'discrepancy', label: `Écarts (${summary.discrepancyItems})` },
            { id: 'shortage', label: 'Manquants (-)' },
            { id: 'surplus', label: 'Excédents (+)' },
            { id: 'match', label: 'Conformes (=)' },
          ].map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => setCountFilter(f.id as CountFilter)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 transition cursor-pointer ${
                countFilter === f.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Comparison Table (Desktop) */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider font-semibold text-[10px]">
              <tr>
                <th className="py-3 px-4">Article</th>
                <th className="py-3 px-3 text-center">Stock Virtuel</th>
                <th className="py-3 px-3 text-center">Stock Réel Compté</th>
                <th className="py-3 px-3 text-center">Écart (Réel - Virtuel)</th>
                <th className="py-3 px-3 text-right">Impact ({business.currency})</th>
                <th className="py-3 px-4">Motif de l'écart</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Aucun article ne correspond aux filtres actifs.
                  </td>
                </tr>
              ) : (
                filteredItems.map(item => {
                  const hasCount = item.realStock !== null && item.realStock !== undefined;
                  const diff = hasCount ? Number(item.realStock) - Number(item.virtualStock) : null;
                  const impact = diff !== null ? diff * item.purchasePrice : null;
                  const liveStock = liveProductMap.get(item.productId);
                  const hasDrift = isEditable && liveStock !== undefined && liveStock !== item.virtualStock;
                  const isHighlighted = highlightedProductId === item.productId;

                  return (
                    <tr
                      key={item.productId}
                      className={`transition ${
                        isHighlighted
                          ? 'bg-indigo-50 ring-2 ring-inset ring-indigo-400'
                          : diff !== null && diff < 0
                          ? 'bg-rose-50/30'
                          : diff !== null && diff > 0
                          ? 'bg-emerald-50/30'
                          : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{item.productName}</div>
                        <div className="text-[10px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono">{item.sku}</span>
                          <span>• {item.category}</span>
                          <span>• PA: {item.purchasePrice.toLocaleString('fr-FR')} {business.currency}</span>
                        </div>
                        {hasDrift && (
                          <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                            <AlertOctagon className="h-2.5 w-2.5" />
                            Stock actuel en caisse : {liveStock} (avant : {item.virtualStock})
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-center">
                        <span className="font-mono font-black text-sm text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg">
                          {item.virtualStock}
                        </span>
                        <div className="text-[10px] text-slate-400 mt-0.5">{item.unit}</div>
                      </td>

                      <td className="py-3 px-3 text-center">
                        {isEditable ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => updateItemRealStock(item.productId, Math.max(0, (item.realStock ?? item.virtualStock) - 1))}
                              className="h-8 w-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                              title="Diminuer de 1"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              placeholder="—"
                              value={hasCount ? String(item.realStock) : ''}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => {
                                const raw = e.target.value.replace(/[^0-9]/g, '');
                                updateItemRealStock(item.productId, raw === '' ? null : parseInt(raw, 10));
                              }}
                              className="w-16 h-8 text-center font-mono font-black text-sm border border-slate-300 focus:border-indigo-500 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                            />
                            <button
                              type="button"
                              onClick={() => updateItemRealStock(item.productId, (item.realStock ?? 0) + 1)}
                              className="h-8 w-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                              title="Augmenter de 1"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => updateItemRealStock(item.productId, item.virtualStock)}
                              className="h-8 w-7 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 flex items-center justify-center cursor-pointer"
                              title={`Conforme (= ${item.virtualStock})`}
                            >
                              <Equal className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="font-mono font-black text-sm text-slate-900">
                            {hasCount ? item.realStock : '—'}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-center">
                        {diff === null ? (
                          <span className="text-[11px] font-semibold text-slate-400">Non compté</span>
                        ) : diff === 0 ? (
                          <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 font-mono font-bold text-[11px] px-2 py-0.5 rounded-full">
                            = 0
                          </span>
                        ) : diff < 0 ? (
                          <span className="inline-flex items-center gap-1 bg-rose-100 text-rose-800 font-mono font-black text-[11px] px-2 py-0.5 rounded-full">
                            {diff} manquant
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 font-mono font-black text-[11px] px-2 py-0.5 rounded-full">
                            +{diff} excédent
                          </span>
                        )}
                      </td>

                      <td className={`py-3 px-3 text-right font-mono font-black whitespace-nowrap ${
                        impact === null
                          ? 'text-slate-300'
                          : impact < 0
                          ? 'text-rose-700'
                          : impact > 0
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                      }`}>
                        {impact === null ? '—' : `${impact > 0 ? '+' : ''}${impact.toLocaleString('fr-FR')}`}
                      </td>

                      <td className="py-3 px-4 min-w-[180px]">
                        {diff !== null && diff !== 0 ? (
                          isEditable ? (
                            <select
                              value={item.reason || ''}
                              onChange={e => updateItemReason(item.productId, e.target.value)}
                              className="w-full px-2.5 py-1.5 text-[11px] font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                              <option value="">Sélectionner un motif...</option>
                              {INVENTORY_DISCREPANCY_REASONS.map(r => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-700">{item.reason || 'Non précisé'}</span>
                          )
                        ) : (
                          <span className="text-[11px] text-slate-300">—</span>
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

      {/* Comparison Cards (Mobile) */}
      <div className="md:hidden space-y-2.5">
        {filteredItems.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
            Aucun article ne correspond aux filtres actifs.
          </div>
        ) : (
          filteredItems.map(item => {
            const hasCount = item.realStock !== null && item.realStock !== undefined;
            const diff = hasCount ? Number(item.realStock) - Number(item.virtualStock) : null;
            const impact = diff !== null ? diff * item.purchasePrice : null;
            const liveStock = liveProductMap.get(item.productId);
            const hasDrift = isEditable && liveStock !== undefined && liveStock !== item.virtualStock;

            return (
              <div
                key={item.productId}
                className={`bg-white rounded-2xl border p-3.5 space-y-2.5 ${
                  highlightedProductId === item.productId
                    ? 'border-indigo-500 ring-2 ring-indigo-300'
                    : diff !== null && diff < 0
                    ? 'border-rose-300'
                    : diff !== null && diff > 0
                    ? 'border-emerald-300'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 text-sm truncate">{item.productName}</p>
                    <p className="text-[11px] text-slate-500">
                      {item.sku} • {item.category}
                    </p>
                  </div>
                  {diff === null ? (
                    <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full shrink-0">
                      Non compté
                    </span>
                  ) : diff === 0 ? (
                    <span className="text-[10px] font-black text-slate-700 bg-slate-100 px-2 py-0.5 rounded-full shrink-0">
                      Conforme
                    </span>
                  ) : (
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full font-mono shrink-0 ${
                      diff < 0 ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {diff > 0 ? `+${diff}` : diff}
                    </span>
                  )}
                </div>

                {hasDrift && (
                  <p className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-1 rounded-lg">
                    Stock caisse actuel : {liveStock} (au lieu de {item.virtualStock})
                  </p>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <div className="text-center">
                    <span className="block text-[10px] font-bold uppercase text-slate-400">Virtuel</span>
                    <span className="font-mono font-black text-base text-slate-700">{item.virtualStock}</span>
                  </div>

                  {isEditable ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateItemRealStock(item.productId, Math.max(0, (item.realStock ?? item.virtualStock) - 1))}
                        className="h-9 w-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-bold cursor-pointer"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="—"
                        value={hasCount ? String(item.realStock) : ''}
                        onFocus={e => e.currentTarget.select()}
                        onChange={e => {
                          const raw = e.target.value.replace(/[^0-9]/g, '');
                          updateItemRealStock(item.productId, raw === '' ? null : parseInt(raw, 10));
                        }}
                        className="w-20 h-9 text-center font-mono font-black text-base border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => updateItemRealStock(item.productId, (item.realStock ?? 0) + 1)}
                        className="h-9 w-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-bold cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateItemRealStock(item.productId, item.virtualStock)}
                        className="h-9 w-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center cursor-pointer"
                        title="Conforme"
                      >
                        <Equal className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="text-center">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">Réel</span>
                      <span className="font-mono font-black text-base text-slate-900">
                        {hasCount ? item.realStock : '—'}
                      </span>
                    </div>
                  )}
                </div>

                {diff !== null && diff !== 0 && (
                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className={`font-mono font-black text-xs shrink-0 ${
                      impact !== null && impact < 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}>
                      {impact !== null && impact > 0 ? '+' : ''}
                      {(impact || 0).toLocaleString('fr-FR')} {business.currency}
                    </span>
                    {isEditable ? (
                      <select
                        value={item.reason || ''}
                        onChange={e => updateItemReason(item.productId, e.target.value)}
                        className="flex-1 min-w-0 px-2 py-1 text-[11px] font-semibold bg-slate-50 border border-slate-300 rounded-lg"
                      >
                        <option value="">Motif de l'écart...</option>
                        {INVENTORY_DISCREPANCY_REASONS.map(r => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] font-semibold text-slate-600 truncate">{item.reason || 'Non précisé'}</span>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Notes section */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
          Observations / Notes de clôture
        </label>
        {isEditable ? (
          <textarea
            rows={2}
            value={draftNotes}
            onChange={e => {
              setDraftNotes(e.target.value);
              setHasUnsavedChanges(true);
            }}
            placeholder="Commentaires sur les écarts constatés, incidents de comptage..."
            className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        ) : (
          <p className="text-xs text-slate-600">{activeSession.notes || 'Aucune note enregistrée.'}</p>
        )}
      </div>

      {/* Barcode Scanner Modal */}
      {showScanner && (
        <BarcodeScanner
          title="Scanner pour inventorier (+1)"
          subtitle="Chaque scan ajoute +1 au stock réel compté de l'article"
          onScan={code => {
            handleBarcodeDetected(code);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* VALIDATION CONFIRMATION MODAL */}
      {showValidateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                <h3 className="font-bold text-sm sm:text-base">Valider l'Inventaire {activeSession.reference}</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowValidateModal(false)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <span className="text-slate-500 block text-[10px] font-bold uppercase">Articles comptés</span>
                  <span className="text-base font-black text-slate-900">{summary.countedItems} / {summary.totalItems}</span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <span className="text-slate-500 block text-[10px] font-bold uppercase">Articles en écart</span>
                  <span className="text-base font-black text-amber-700">{summary.discrepancyItems}</span>
                </div>
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
                  <span className="text-rose-700 block text-[10px] font-bold uppercase">Manquants</span>
                  <span className="text-sm font-black text-rose-800 font-mono">
                    -{summary.totalShortageValue.toLocaleString('fr-FR')} {business.currency}
                  </span>
                </div>
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                  <span className="text-emerald-700 block text-[10px] font-bold uppercase">Excédents</span>
                  <span className="text-sm font-black text-emerald-800 font-mono">
                    +{summary.totalSurplusValue.toLocaleString('fr-FR')} {business.currency}
                  </span>
                </div>
              </div>

              <div className="bg-slate-900 text-white rounded-xl p-3 flex items-center justify-between text-xs">
                <span className="font-bold">Impact net (valeur d'achat) :</span>
                <span className={`font-mono font-black text-sm ${
                  summary.netDiscrepancyValue < 0
                    ? 'text-rose-400'
                    : summary.netDiscrepancyValue > 0
                    ? 'text-emerald-400'
                    : 'text-white'
                }`}>
                  {summary.netDiscrepancyValue > 0 ? '+' : ''}
                  {summary.netDiscrepancyValue.toLocaleString('fr-FR')} {business.currency}
                </span>
              </div>

              {summary.countedItems < summary.totalItems && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-900 font-semibold">
                  Attention : {summary.totalItems - summary.countedItems} article(s) non compté(s) ne seront <strong>pas</strong> modifiés.
                </div>
              )}

              <div className="space-y-2.5 text-xs">
                <label className="flex items-start gap-2.5 cursor-pointer bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <input
                    type="checkbox"
                    checked={applyToStock}
                    onChange={e => setApplyToStock(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div>
                    <span className="font-bold text-slate-900 block">
                      Mettre à jour automatiquement le stock réel
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Aligne le stock virtuel sur vos quantités comptées et inscrit chaque régularisation dans le journal des mouvements.
                    </span>
                  </div>
                </label>

                {summary.netDiscrepancyValue < 0 && (
                  <label className="flex items-start gap-2.5 cursor-pointer bg-rose-50/60 border border-rose-200 rounded-xl p-3">
                    <input
                      type="checkbox"
                      checked={recordShortageAsExpense}
                      onChange={e => setRecordShortageAsExpense(e.target.checked)}
                      className="mt-0.5 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                    />
                    <div>
                      <span className="font-bold text-rose-900 block">
                        Enregistrer la perte nette ({Math.abs(summary.netDiscrepancyValue).toLocaleString('fr-FR')} {business.currency}) en dépense
                      </span>
                      <span className="text-[11px] text-rose-700">
                        Ajoute une ligne dans le module Dépenses pour refléter l'écart financier.
                      </span>
                    </div>
                  </label>
                )}
              </div>

              {validateError && (
                <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {validateError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isValidating}
                  onClick={() => setShowValidateModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Retour
                </button>
                <button
                  type="button"
                  disabled={isValidating}
                  onClick={handleConfirmValidate}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer"
                >
                  {isValidating ? 'Validation en cours...' : 'Confirmer & Clôturer'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
