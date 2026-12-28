import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { 
  ShoppingCart, 
  Package, 
  Layers, 
  Users, 
  Receipt, 
  TrendingUp, 
  Settings, 
  AlertCircle,
  ShieldCheck,
  Vault,
  CalendarClock,
  FileSpreadsheet,
  Barcode,
  FileText,
  Ticket,
  Tv,
  ChevronLeft,
  ChevronRight,
  Home,
  Headphones,
  MessageSquarePlus,
  User,
  Info,
  Sparkles,
  Sliders,
  BookOpen,
  Bot
} from 'lucide-react';

import { canAccessTab } from '../lib/permissions';

export const Sidebar: React.FC = () => {
  const { activeTab, setActiveTab, currentUser, summary, cart, isPlatformAdminUnlocked, activeCashSession } = useApp();
  const [isCollapsed, setIsCollapsed] = useState(false);

  const allow = (tab: Parameters<typeof canAccessTab>[1]) =>
    canAccessTab(currentUser, tab, isPlatformAdminUnlocked);

  const navItems = [
    {
      id: 'pos' as const,
      label: 'Caisse & Vente',
      icon: ShoppingCart,
      badge: cart.length > 0 ? `${cart.reduce((a, b) => a + b.quantity, 0)}` : null,
      badgeColor: 'bg-blue-600 text-white',
      allowed: allow('pos'),
    },
    {
      id: 'assistant' as const,
      label: 'Assistant IA',
      icon: Bot,
      badge: 'Chat',
      badgeColor: 'bg-indigo-600 text-white font-bold text-[10px]',
      allowed: allow('assistant'),
    },
    {
      id: 'customer_display' as const,
      label: '2ème Écran Client',
      icon: Tv,
      badge: 'Live',
      badgeColor: 'bg-indigo-500 text-white font-bold text-[10px]',
      allowed: allow('customer_display'),
    },
    {
      id: 'cash_register' as const,
      label: 'Clôture Caisse (Z)',
      icon: Vault,
      badge: activeCashSession ? 'Ouverte' : null,
      badgeColor: 'bg-emerald-500 text-slate-950 font-bold text-[10px]',
      allowed: allow('cash_register'),
    },
    {
      id: 'products' as const,
      label: 'Catalogue Articles',
      icon: Package,
      badge: null,
      allowed: allow('products'),
    },
    {
      id: 'stock' as const,
      label: 'Gestion des Stocks',
      icon: Layers,
      badge: summary.lowStockCount + summary.outOfStockCount > 0 ? `${summary.lowStockCount + summary.outOfStockCount}` : null,
      badgeColor: 'bg-red-500 text-white',
      allowed: allow('stock'),
    },
    {
      id: 'expiry' as const,
      label: 'DLC & Péremptions',
      icon: CalendarClock,
      badge: summary.expiringProductsCount > 0 ? `${summary.expiringProductsCount}` : null,
      badgeColor: 'bg-amber-500 text-slate-950 font-bold',
      allowed: allow('expiry'),
    },
    {
      id: 'proformas' as const,
      label: 'Devis & Proforma',
      icon: FileSpreadsheet,
      badge: null,
      allowed: allow('proformas'),
    },
    {
      id: 'invoices' as const,
      label: 'Facturation Client',
      icon: FileText,
      badge: null,
      allowed: allow('invoices'),
    },
    {
      id: 'avoirs' as const,
      label: 'Avoirs & Bons',
      icon: Ticket,
      badge: (summary.countAvoirsActifs && summary.countAvoirsActifs > 0) ? `${summary.countAvoirsActifs}` : null,
      badgeColor: 'bg-emerald-500 text-slate-950 font-bold',
      allowed: allow('avoirs'),
    },
    {
      id: 'labels' as const,
      label: 'Étiquettes Code-barres',
      icon: Barcode,
      badge: null,
      allowed: allow('labels'),
    },
    {
      id: 'customers' as const,
      label: 'Clients & Fidélité',
      icon: Users,
      badge: summary.totalPendingDebts > 0 ? `${(summary.totalPendingDebts / 1000).toFixed(0)}k` : null,
      badgeColor: 'bg-amber-500 text-slate-950 font-bold',
      allowed: allow('customers'),
    },
    {
      id: 'expenses' as const,
      label: 'Dépenses & Charges',
      icon: Receipt,
      badge: null,
      allowed: allow('expenses'),
    },
    {
      id: 'dashboard' as const,
      label: 'Tableau de Bord',
      icon: TrendingUp,
      badge: 'Live',
      badgeColor: 'bg-red-600 text-white font-black text-[10px] uppercase tracking-wider',
      allowed: allow('dashboard'),
    },
    {
      id: 'settings' as const,
      label: 'Paramètres & Équipe',
      icon: Settings,
      badge: null,
      allowed: allow('settings'),
    },
    {
      id: 'admin' as const,
      label: 'Admin Plateforme',
      icon: ShieldCheck,
      badge: 'Maître',
      badgeColor: 'bg-blue-500 text-white font-bold',
      allowed: allow('admin'),
    },
  ];

  return (
    <aside className={`hidden lg:flex lg:flex-col ${isCollapsed ? 'w-20 items-center' : 'w-64'} bg-slate-900 text-slate-300 border-r border-slate-800 p-4 shrink-0 lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] lg:overflow-y-auto transition-all duration-300 ease-in-out`}>
      <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'} w-full mb-4 mt-1`}>
        {!isCollapsed && (
          <span className="px-2 text-xs font-semibold uppercase text-slate-500 tracking-wider">
            Navigation
          </span>
        )}
        <button 
          onClick={() => setIsCollapsed(!isCollapsed)}
          className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
          title={isCollapsed ? "Déployer le menu" : "Rabattre le menu"}
        >
          {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      <div className="space-y-1 w-full">
        {navItems.filter(item => item.allowed).map(item => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              id={`sidebar-link-${item.id}`}
              onClick={() => setActiveTab(item.id)}
              title={isCollapsed ? item.label : undefined}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-3' : 'justify-between px-3 py-2'} rounded-lg text-xs font-medium transition-all relative ${
                isActive
                  ? 'bg-blue-600 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'space-x-2.5'} truncate`}>
                <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </div>
              {!isCollapsed && item.badge && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${item.badgeColor || 'bg-slate-700 text-slate-200'}`}>
                  {item.badge}
                </span>
              )}
              {isCollapsed && item.badge && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-blue-500 ring-2 ring-slate-900" />
              )}
            </button>
          );
        })}
      </div>

      {/* Aide & Avis */}
      <div className="mt-5 pt-4 border-t border-slate-800 w-full space-y-1">
        {!isCollapsed && (
          <p className="px-2 pb-1 text-[10px] font-bold uppercase text-slate-500 tracking-wider">
            Aide & Avis
          </p>
        )}
        {[
          { id: 'how_to_use' as const, label: "Comment utiliser l'app", icon: BookOpen },
          { id: 'daf_feedback' as const, label: 'Donner mon avis', icon: MessageSquarePlus },
        ].map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              id={`sidebar-link-${item.id}`}
              onClick={() => setActiveTab(item.id)}
              title={isCollapsed ? item.label : undefined}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center py-2.5' : 'space-x-2.5 px-3 py-2'} rounded-lg text-xs font-medium transition-all cursor-pointer ${
                isActive
                  ? 'bg-blue-600 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className={`h-[17px] w-[17px] shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
              {!isCollapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </div>

      {/* Écosystème DigiSolia (DAF Modules Communs) */}
      <div className="mt-4 pt-4 border-t border-slate-800 w-full space-y-1">
        {!isCollapsed && (
          <p className="px-2 pb-1 text-[10px] font-bold uppercase text-slate-500 tracking-wider">
            Écosystème DigiSolia
          </p>
        )}
        {[
          { id: 'daf_home' as const, label: 'Accueil DigiSolia', icon: Home, allowed: true },
          { id: 'daf_presentation' as const, label: 'Présentation', icon: Sparkles, allowed: true },
          { id: 'daf_support' as const, label: 'Centre d’assistance', icon: Headphones, allowed: true },
          { id: 'daf_profile' as const, label: 'Mon profil', icon: User, allowed: true },
          { id: 'daf_settings' as const, label: 'Paramètres DigiSolia', icon: Sliders, allowed: true },
          { id: 'daf_about' as const, label: 'À propos', icon: Info, allowed: true },
          { id: 'daf_admin' as const, label: 'DigiSolia Admin', icon: ShieldCheck, allowed: isPlatformAdminUnlocked },
        ]
          .filter((item) => item.allowed)
          .map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                id={`sidebar-link-${item.id}`}
                onClick={() => setActiveTab(item.id)}
                title={isCollapsed ? item.label : undefined}
                className={`w-full flex items-center ${isCollapsed ? 'justify-center py-2.5' : 'space-x-2.5 px-3 py-2'} rounded-lg text-xs font-medium transition-all ${
                  isActive
                    ? 'bg-[#2783C7] text-white font-semibold shadow-sm'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className={`h-[17px] w-[17px] shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
      </div>

      {/* Low stock alert box at bottom of sidebar */}
      {!isCollapsed && allow('stock') && (summary.lowStockCount > 0 || summary.outOfStockCount > 0) && (
        <div className="mt-4 w-full">
          <div 
            onClick={() => setActiveTab('stock')}
            className="p-3 bg-red-950/50 border border-red-800/60 rounded-xl cursor-pointer hover:bg-red-900/40 transition"
          >
            <div className="flex items-center space-x-2 text-red-400 font-semibold text-xs mb-1">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="truncate">Alerte Stocks</span>
            </div>
            <p className="text-[11px] text-red-200/80 leading-tight">
              {summary.outOfStockCount > 0 ? `${summary.outOfStockCount} rupture(s)` : ''}
              {summary.outOfStockCount > 0 && summary.lowStockCount > 0 ? ' et ' : ''}
              {summary.lowStockCount > 0 ? `${summary.lowStockCount} stock(s) faible(s)` : ''}.
            </p>
          </div>
        </div>
      )}

      {isCollapsed && allow('stock') && (summary.lowStockCount > 0 || summary.outOfStockCount > 0) && (
        <div className="mt-4 w-full flex justify-center">
          <button 
            onClick={() => setActiveTab('stock')} 
            className="p-2.5 bg-red-950/50 rounded-lg border border-red-800/60 relative hover:bg-red-900/50 transition-colors"
            title="Alerte Stocks"
          >
            <AlertCircle className="w-5 h-5 text-red-400" />
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-slate-900" />
          </button>
        </div>
      )}

      {/* System Status footer in sidebar */}
      <div className="mt-auto pt-4 border-t border-slate-800 w-full">
        {!isCollapsed ? (
          <div className="flex items-center justify-between px-2 text-xs text-slate-400">
            <div className="flex items-center gap-2 text-emerald-400 font-medium truncate">
              <span className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse shrink-0"></span>
              <span className="truncate">Multi-Tenant Cloud</span>
            </div>
            <span className="text-slate-500 font-mono text-[11px] shrink-0">v2.5</span>
          </div>
        ) : (
          <div className="flex justify-center">
            <span className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse" title="Cloud connecté (v2.5)"></span>
          </div>
        )}
      </div>
    </aside>
  );
};
