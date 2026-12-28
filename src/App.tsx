import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { MobileNav } from './components/MobileNav';
import { MobileDrawer } from './components/MobileDrawer';
import { PosView } from './components/pos/PosView';
import { ProductsView } from './components/products/ProductsView';
import { StockView } from './components/stock/StockView';
import { CustomersView } from './components/customers/CustomersView';
import { ExpensesView } from './components/expenses/ExpensesView';
import { DashboardView } from './components/dashboard/DashboardView';
import { SettingsView } from './components/settings/SettingsView';
import { PlatformAdminView } from './components/admin/PlatformAdminView';
import { AdminPinModal } from './components/admin/AdminPinModal';
import { CompanyAccessPortal } from './components/auth/CompanyAccessPortal';
import { UserLoginPortal } from './components/auth/UserLoginPortal';
import { StaffPinModal } from './components/auth/StaffPinModal';
import { CashRegisterView } from './components/cash/CashRegisterView';
import { ExpiryManagementView } from './components/expiry/ExpiryManagementView';
import { ProformaInvoicesView } from './components/proformas/ProformaInvoicesView';
import { BarcodeLabelsView } from './components/labels/BarcodeLabelsView';
import { InvoicesView } from './components/invoices/InvoicesView';
import { AvoirsView } from './components/avoirs/AvoirsView';
import { CustomerDisplayView } from './components/pos/CustomerDisplayView';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { HowToUseView } from './components/help/HowToUseView';
import { GeminiAssistantView } from './components/chat/GeminiAssistantView';
import { PosDigiSoliaBridge } from './digisolia/features/PosDigiSoliaBridge';
import {
  AboutView,
  DafHomeView,
  DafSettingsView,
  DigiSoliaAdminView,
  FeedbackView,
  PresentationView,
  SupportCenterView,
  UserProfileView,
  useDigiSolia,
} from './digisolia';
import {
  canAccessSettings,
  isManagerOrOwner,
  isStockManagerOrAbove,
} from './lib/permissions';

const MainLayout: React.FC = () => {
  const { 
    activeTab, 
    currentUser, 
    setActiveTab,
    isPlatformAdminUnlocked, 
    isBusinessAuthenticated,
    isUserAuthenticated,
    userToSwitchWithPin,
    setUserToSwitchWithPin,
    switchUser
  } = useApp();
  const { hasSeenPresentation } = useDigiSolia();

  // If the user hasn't authenticated their business and isn't on the platform admin screen, show company login portal
  if (!isBusinessAuthenticated && activeTab !== 'admin') {
    return (
      <div className="min-h-screen bg-slate-900 font-sans antialiased">
        <CompanyAccessPortal />
        <AdminPinModal />
      </div>
    );
  }

  // Once company code is validated, each user (owner, stock manager, cashier) must enter their password
  if (!isUserAuthenticated && activeTab !== 'admin') {
    return (
      <div className="min-h-screen bg-slate-900 font-sans antialiased">
        <UserLoginPortal />
        <AdminPinModal />
      </div>
    );
  }

  // Module A: Show DigiSolia Presentation page on first authenticated use
  if (!hasSeenPresentation && activeTab !== 'admin') {
    return (
      <PresentationView
        isFirstRunModal
        onStart={() => {
          setActiveTab('pos');
        }}
      />
    );
  }

  const canSettings = canAccessSettings(currentUser);
  const isManager = isManagerOrOwner(currentUser);
  const isStockManager = isStockManagerOrAbove(currentUser);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col text-slate-900 dark:text-slate-100 font-sans antialiased selection:bg-blue-600 selection:text-white">
      {/* Top Navbar */}
      <Navbar />

      <div className="flex-1 flex min-h-0">
        {/* Desktop Sidebar */}
        <Sidebar />

        {/* Main Content Area */}
        <main className="flex-1 overflow-y-auto pb-20 lg:pb-0 bg-slate-50 dark:bg-slate-950">
          <ErrorBoundary 
            fallbackTitle="Interruption d'affichage sur cette page"
            onReset={() => setActiveTab('pos')}
          >
            {activeTab === 'pos' && <PosView />}
            {activeTab === 'assistant' && <GeminiAssistantView />}
            {activeTab === 'cash_register' && <CashRegisterView />}
            {activeTab === 'products' && <ProductsView />}
            {activeTab === 'stock' && (isStockManager ? <StockView /> : <PosView />)}
            {activeTab === 'expiry' && (isStockManager ? <ExpiryManagementView /> : <PosView />)}
            {activeTab === 'proformas' && <ProformaInvoicesView />}
            {activeTab === 'invoices' && <InvoicesView />}
            {activeTab === 'avoirs' && <AvoirsView />}
            {activeTab === 'labels' && (isStockManager ? <BarcodeLabelsView /> : <PosView />)}
            {activeTab === 'customers' && <CustomersView />}
            {activeTab === 'expenses' && <ExpensesView />}
            {activeTab === 'dashboard' && (isManager ? <DashboardView /> : <PosView />)}
            {activeTab === 'settings' && (canSettings ? <SettingsView /> : <PosView />)}
            {activeTab === 'customer_display' && (
              <CustomerDisplayView 
                isStandaloneWindow={false} 
                onBackToPos={() => setActiveTab('pos')} 
              />
            )}
            {activeTab === 'how_to_use' && <HowToUseView />}
            {activeTab === 'admin' && (isPlatformAdminUnlocked ? <PlatformAdminView /> : <PosView />)}

            {/* Modules transversaux DIGISOLIA APP FRAMEWORK */}
            {activeTab === 'daf_home' && <DafHomeView />}
            {activeTab === 'daf_presentation' && <PresentationView />}
            {activeTab === 'daf_support' && <SupportCenterView />}
            {activeTab === 'daf_feedback' && <FeedbackView />}
            {activeTab === 'daf_profile' && <UserProfileView />}
            {activeTab === 'daf_settings' && <DafSettingsView />}
            {activeTab === 'daf_about' && <AboutView />}
            {activeTab === 'daf_admin' && (isPlatformAdminUnlocked ? <DigiSoliaAdminView /> : <DafHomeView />)}
          </ErrorBoundary>
        </main>
      </div>

      {/* Bottom Mobile Navigation for Phone Screens */}
      <MobileNav />

      {/* Mobile Drawer (Full Navigation Slider) */}
      <MobileDrawer />

      {/* Master Admin PIN Modal */}
      <AdminPinModal />

      {/* Staff PIN Switch Modal */}
      <StaffPinModal
        userToSwitch={userToSwitchWithPin}
        onClose={() => setUserToSwitchWithPin(null)}
        onSuccess={(user) => {
          switchUser(user.id);
        }}
      />
    </div>
  );
};

export default function App() {
  // Check if this window was opened specifically as the Secondary Customer-Facing Display
  const isDedicatedCustomerWindow = typeof window !== 'undefined' && (
    window.location.search.includes('display=customer') ||
    window.location.href.includes('display=customer') ||
    window.location.hash.includes('display=customer')
  );

  if (isDedicatedCustomerWindow) {
    return <CustomerDisplayView isStandaloneWindow={true} />;
  }

  return (
    <ErrorBoundary fallbackTitle="Interruption du système BizPilot">
      <AppProvider>
        <PosDigiSoliaBridge>
          <MainLayout />
        </PosDigiSoliaBridge>
      </AppProvider>
    </ErrorBoundary>
  );
}
