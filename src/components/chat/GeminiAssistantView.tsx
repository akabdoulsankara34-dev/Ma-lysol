import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Bot,
  Send,
  Trash2,
  Sparkles,
  Zap,
  Brain,
  ShoppingCart,
  Layers,
  TrendingUp,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  User,
} from 'lucide-react';

type AssistantRoleId = 'cashier_coach' | 'stock_analyst' | 'business_strategist';
type ModelMode = 'fast' | 'general' | 'deep';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  modelUsed?: string;
}

interface RoleConfig {
  id: AssistantRoleId;
  label: string;
  subtitle: string;
  defaultMode: ModelMode;
  icon: React.ComponentType<{ className?: string }>;
  prompts: string[];
}

const ROLE_CONFIGS: RoleConfig[] = [
  {
    id: 'cashier_coach',
    label: 'Caisse & Vente Vocale',
    subtitle: 'Encaissement rapide, dictée multi-articles et impression tickets',
    defaultMode: 'fast',
    icon: ShoppingCart,
    prompts: [
      'Comment dicter plusieurs articles, valider en espèces et imprimer en une phrase ?',
      'Résume mon panier en cours et propose un message client cordial.',
      'Que faire si mon imprimante ticket ne lance pas la boîte d’impression ?',
    ],
  },
  {
    id: 'stock_analyst',
    label: 'Stock & Réapprovisionnement',
    subtitle: 'Seuils d’alerte, ruptures critiques et priorités d’achat',
    defaultMode: 'general',
    icon: Layers,
    prompts: [
      'Quels articles sont en rupture ou sous le seuil d’alerte actuellement ?',
      'Propose un plan de réapprovisionnement prioritaire pour mes articles critiques.',
      'Comment ajuster efficacement les seuils d’alerte pour éviter les ruptures ?',
    ],
  },
  {
    id: 'business_strategist',
    label: 'Analyse & Rentabilité',
    subtitle: 'Ventes du jour, marges, crédits clients et pilotage',
    defaultMode: 'deep',
    icon: TrendingUp,
    prompts: [
      'Fais un bilan synthétique de mes ventes du jour et points d’attention.',
      'Comment réduire le risque sur les ventes à crédit tout en fidélisant ?',
      'Analyse la structure actuelle de mon catalogue (prix, seuils et rotation).',
    ],
  },
];

const MODEL_MODES: Array<{
  id: ModelMode;
  label: string;
  description: string;
  modelTag: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'fast',
    label: 'Rapide',
    description: 'Réponses instantanées',
    modelTag: 'gemini-3.1-flash-lite',
    icon: Zap,
  },
  {
    id: 'general',
    label: 'Standard',
    description: 'Équilibre général',
    modelTag: 'gemini-4-hydrogen',
    icon: Sparkles,
  },
  {
    id: 'deep',
    label: 'Approfondi',
    description: 'Analyse détaillée',
    modelTag: 'gemini-4-hydrogen • XHIGH',
    icon: Brain,
  },
];

export const GeminiAssistantView: React.FC = () => {
  const { business, currentUser, products, sales, cart, summary } = useApp();

  const [selectedRole, setSelectedRole] = useState<AssistantRoleId>('cashier_coach');
  const [modelMode, setModelMode] = useState<ModelMode>('general');
  const [historiesByRole, setHistoriesByRole] = useState<Record<AssistantRoleId, ChatMessage[]>>(() => {
    try {
      const saved = sessionStorage.getItem(`bizpilot_gemini_chat_${business.id}`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      cashier_coach: [],
      stock_analyst: [],
      business_strategist: [],
    };
  });
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const activeRoleConfig = ROLE_CONFIGS.find((r) => r.id === selectedRole) || ROLE_CONFIGS[0];
  const activeMessages = historiesByRole[selectedRole] || [];

  useEffect(() => {
    try {
      sessionStorage.setItem(
        `bizpilot_gemini_chat_${business.id}`,
        JSON.stringify(historiesByRole)
      );
    } catch {}
  }, [historiesByRole, business.id]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, isLoading, selectedRole]);

  const storeContext = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const todaySales = sales.filter(
      (s) => s.status !== 'cancelled' && s.createdAt.startsWith(todayKey)
    );
    const todaySalesTotal = todaySales.reduce((sum, s) => sum + s.total, 0);

    const activeProducts = products.filter((p) => !p.archived);
    const sortedPriority = [...activeProducts].sort((a, b) => {
      const aLow = a.currentStock <= a.alertThreshold ? 1 : 0;
      const bLow = b.currentStock <= b.alertThreshold ? 1 : 0;
      if (aLow !== bLow) return bLow - aLow;
      return a.currentStock - b.currentStock;
    });

    const cartSummary =
      cart.length > 0
        ? cart
            .map((item) => `${item.quantity}x ${item.product.name} (${item.unitPrice} ${business.currency})`)
            .join(', ')
        : 'Panier vide';

    return {
      businessName: business.name,
      currency: business.currency,
      cashierName: currentUser.name,
      productCount: activeProducts.length,
      lowStockCount: summary.lowStockCount,
      outOfStockCount: summary.outOfStockCount,
      todaySalesTotal,
      todaySalesCount: todaySales.length,
      cartSummary,
      topProducts: sortedPriority.slice(0, 20).map((p) => ({
        name: p.name,
        sku: p.sku,
        price: p.salePrice,
        stock: p.currentStock,
        alertThreshold: p.alertThreshold,
      })),
    };
  }, [business, cart, currentUser.name, products, sales, summary.lowStockCount, summary.outOfStockCount]);

  const handleSelectRole = (role: RoleConfig) => {
    setSelectedRole(role.id);
    setModelMode(role.defaultMode);
    setErrorMessage(null);
  };

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if (!text || isLoading) return;

    setErrorMessage(null);
    if (!overrideText) {
      setInputText('');
    }

    const userMsg: ChatMessage = {
      id: `usr_${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
    };

    const nextThread = [...activeMessages, userMsg];
    setHistoriesByRole((prev) => ({
      ...prev,
      [selectedRole]: nextThread,
    }));
    setIsLoading(true);

    try {
      const response = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextThread.map((m) => ({ role: m.role, text: m.text })),
          roleId: selectedRole,
          modelMode,
          storeContext,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Erreur lors de la réponse Gemini.');
      }

      const botMsg: ChatMessage = {
        id: `mod_${Date.now()}`,
        role: 'model',
        text: data.reply,
        timestamp: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
        modelUsed: data.modelUsed,
      };

      setHistoriesByRole((prev) => ({
        ...prev,
        [selectedRole]: [...nextThread, botMsg],
      }));
    } catch (err: any) {
      setErrorMessage(err?.message || 'Impossible de contacter le serveur Gemini.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearThread = () => {
    setHistoriesByRole((prev) => ({
      ...prev,
      [selectedRole]: [],
    }));
    setErrorMessage(null);
  };

  const handleCopyMessage = (id: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => null);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="max-w-6xl mx-auto p-3 sm:p-6 h-[calc(100vh-4rem)] flex flex-col gap-4">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Bot className="h-5 w-5 text-blue-600" />
            <span>Assistant IA BizPilot</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Conversation multi-tours contextualisée sur {business.name} ({storeContext.productCount} articles,{' '}
            <span className="font-mono tabular-nums">{storeContext.todaySalesCount}</span> ventes aujourd&apos;hui)
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeMessages.length > 0 && (
            <button
              type="button"
              onClick={handleClearThread}
              className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5 text-slate-500" />
              <span>Nouvelle conversation</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Workspace Frame (Single Elevation) */}
      <div className="flex-1 min-h-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col lg:flex-row overflow-hidden">
        {/* Left Sidebar Controls: Roles & Model Speed/Reasoning Mode */}
        <div className="lg:w-72 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 p-3 sm:p-4 flex flex-col gap-4 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Rôle de l&apos;assistant
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-1.5">
              {ROLE_CONFIGS.map((role) => {
                const Icon = role.icon;
                const isActive = selectedRole === role.id;
                const count = historiesByRole[role.id]?.length || 0;
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => handleSelectRole(role)}
                    className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer flex items-start gap-2.5 ${
                      isActive
                        ? 'bg-white dark:bg-slate-900 border-blue-600 text-slate-950 dark:text-white shadow-2xs'
                        : 'bg-transparent border-transparent hover:bg-white/80 dark:hover:bg-slate-900/60 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 mt-0.5 shrink-0 ${
                        isActive ? 'text-blue-600' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold truncate">{role.label}</span>
                        {count > 0 && (
                          <span className="text-[10px] font-mono tabular-nums text-slate-500">
                            {count}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5 leading-snug">
                        {role.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Mode Gemini
            </p>
            <div className="grid grid-cols-3 lg:grid-cols-1 gap-1.5">
              {MODEL_MODES.map((m) => {
                const Icon = m.icon;
                const isSelected = modelMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setModelMode(m.id)}
                    className={`p-2 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-950 dark:text-blue-100'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-blue-600' : 'text-slate-400'}`} />
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-tight">{m.label}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {m.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Chat Thread & Input */}
        <div className="flex-1 flex flex-col min-h-0">
          {/* Active Role Banner */}
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <activeRoleConfig.icon className="h-4 w-4 text-blue-600 shrink-0" />
              <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {activeRoleConfig.label}
              </span>
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
              {MODEL_MODES.find((m) => m.id === modelMode)?.modelTag}
            </span>
          </div>

          {/* Scrollable Conversation Thread */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {activeMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-8 space-y-4">
                <div className="h-12 w-12 rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-600">
                  <activeRoleConfig.icon className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    {activeRoleConfig.label}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeRoleConfig.subtitle}. Posez une question ou choisissez un exemple ci-dessous :
                  </p>
                </div>
                <div className="w-full space-y-2 pt-2">
                  {activeRoleConfig.prompts.map((promptText) => (
                    <button
                      key={promptText}
                      type="button"
                      onClick={() => void handleSendMessage(promptText)}
                      className="w-full text-left px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/70 hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-slate-200 dark:border-slate-700 hover:border-blue-300 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer"
                    >
                      {promptText}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              activeMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex items-start gap-2.5 ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {msg.role === 'model' && (
                    <div className="h-7 w-7 rounded-lg bg-slate-900 dark:bg-blue-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="h-4 w-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                    <div
                      className={`mt-1.5 flex items-center justify-between gap-3 text-[10px] font-mono tabular-nums ${
                        msg.role === 'user' ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <span>
                        {msg.timestamp}
                        {msg.modelUsed ? ` • ${msg.modelUsed}` : ''}
                      </span>
                      {msg.role === 'model' && (
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, msg.text)}
                          className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title="Copier la réponse"
                        >
                          {copiedId === msg.id ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedId === msg.id ? 'Copié' : 'Copier'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {msg.role === 'user' && (
                    <div className="h-7 w-7 rounded-lg bg-blue-100 dark:bg-slate-800 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0 mt-0.5">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              ))
            )}

            {isLoading && (
              <div className="flex items-start gap-2.5">
                <div className="h-7 w-7 rounded-lg bg-slate-900 dark:bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <Bot className="h-4 w-4" />
                </div>
                <div className="px-3.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                  <span>Réflexion en cours...</span>
                </div>
              </div>
            )}

            {errorMessage && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div ref={threadEndRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendMessage();
            }}
            className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0"
          >
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendMessage();
                  }
                }}
                placeholder={`Écrire au rôle ${activeRoleConfig.label}...`}
                className="flex-1 resize-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 max-h-32"
              />
              <button
                type="submit"
                disabled={!inputText.trim() || isLoading}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>Envoyer</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
