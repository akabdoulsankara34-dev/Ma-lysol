import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  Business, 
  AppUser, 
  Product, 
  Sale, 
  Customer, 
  CustomerPayment, 
  Expense, 
  StockMovement, 
  NotificationItem, 
  CartItem, 
  PaymentMethod, 
  UserRole,
  BusinessSummary,
  StockMovementType,
  ExpenseCategory,
  NavigationTab,
  UserPermissions,
  CashSession,
  Quotation,
  QuotationItem,
  Invoice,
  InvoiceItem,
  QueuedMutation,
  Avoir,
  InventorySession,
  InventoryItemCount,
  InventoryScope
} from '../types';
import { computeInventorySummary } from '../lib/inventoryReport';
import { canAccessTab, getDefaultTabForUser, isOwnerRole } from '../lib/permissions';
import { 
  initialBusinesses,
  initialBusiness, 
  initialUsers, 
  initialProducts, 
  initialCustomers, 
  initialExpenses, 
  initialSales, 
  initialStockMovements,
  initialCashSessions,
  initialQuotations,
  initialAvoirs
} from '../data/initialDemoData';
import { soundEffects } from '../lib/sound';
import { isToday, getSafeDate, getSafeDateString } from '../lib/dateUtils';
import {
  auth,
  db,
  sanitizeForFirestore,
  ensureFirebaseAuth,
  getLastFirebaseAuthError,
  isAnonymousAuthDisabled,
  signInWithGoogleSmart,
} from '../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { 
  collection, 
  doc, 
  getDocs,
  getDocsFromServer,
  setDoc, 
  updateDoc, 
  deleteDoc,
  onSnapshot, 
  writeBatch,
  getDocFromServer
} from 'firebase/firestore';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const user = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid || null,
      email: user?.email || null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId || null,
      providerInfo:
        user?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path
  };
  console.warn('Firestore Operation Sync Notice:', JSON.stringify(errInfo));
  return errInfo;
}

interface AppContextType {
  // Business Multi-Tenant State
  allBusinesses: Business[];
  business: Business;
  isBusinessAuthenticated: boolean;
  isUserAuthenticated: boolean;
  authenticateBusiness: (accessCode: string) => Promise<{ success: boolean; message?: string; business?: Business }>;
  logoutBusiness: () => void;
  lockUserSession: () => void;
  loginUser: (userId: string, pinOrPassword: string) => { success: boolean; message?: string; user?: AppUser };
  createBusiness: (businessData: Omit<Business, 'id' | 'createdAt'>, ownerPin?: string) => Promise<Business>;
  updateBusiness: (id: string, updates: Partial<Business>) => Promise<void>;
  deleteBusiness: (id: string) => Promise<void>;
  regenerateAccessCode: (businessId: string) => Promise<string>;
  switchBusiness: (businessId: string) => void;
  updateBusinessProfile: (updates: Partial<Business>) => Promise<void>;

  // User & Staff Management (Owner -> Cashier/Manager)
  currentUser: AppUser;
  allUsers: AppUser[];
  switchUser: (userId: string) => void;
  userToSwitchWithPin: AppUser | null;
  setUserToSwitchWithPin: (user: AppUser | null) => void;
  requestUserSwitch: (userId: string) => void;
  addUser: (userData: Omit<AppUser, 'id' | 'businessId' | 'createdAt' | 'active'>) => Promise<AppUser>;
  updateUser: (userId: string, updates: Partial<AppUser>) => Promise<void>;
  updateUserPin: (userId: string, newPin: string) => Promise<void>;
  toggleUserStatus: (userId: string) => Promise<void>;
  deleteUser: (userId: string) => Promise<void>;
  verifyUserPin: (userId: string, pin: string) => boolean;

  // Products & Inventory
  products: Product[];
  addProduct: (productData: Omit<Product, 'id' | 'businessId' | 'createdAt'>) => Promise<Product>;
  updateProduct: (id: string, updates: Partial<Product>) => Promise<void>;
  batchUpdateProducts: (updatesList: { id: string; updates: Partial<Product> }[]) => Promise<void>;
  archiveProduct: (id: string) => Promise<void>;
  recordStockMovement: (
    productId: string,
    type: StockMovementType,
    quantity: number,
    reason: string,
    extraOptions?: {
      newPurchasePrice?: number;
      newExpiryDate?: string;
      batchNumber?: string;
      supplier?: string;
      recordAsExpense?: boolean;
    }
  ) => Promise<void>;
  stockMovements: StockMovement[];
  inventorySessions: InventorySession[];
  createInventorySession: (params: {
    title: string;
    scope: InventoryScope;
    categoryFilter?: string;
    notes?: string;
  }) => Promise<InventorySession>;
  saveInventorySessionDraft: (
    sessionId: string,
    items: InventoryItemCount[],
    notes?: string
  ) => Promise<void>;
  validateInventorySession: (
    sessionId: string,
    items: InventoryItemCount[],
    options: {
      applyToStock: boolean;
      recordShortageAsExpense?: boolean;
      notes?: string;
    }
  ) => Promise<InventorySession>;
  cancelInventorySession: (sessionId: string, notes?: string) => Promise<void>;
  applyExpiryDiscount: (productId: string, discountPercentage: number) => Promise<void>;
  declareDamagedLoss: (productId: string, quantity: number, reason: string) => Promise<void>;

  // Sales & Cart
  sales: Sale[];
  cart: CartItem[];
  addToCart: (product: Product, quantity?: number) => void;
  updateCartQuantity: (productId: string, quantity: number) => void;
  updateCartItemDiscount: (productId: string, discount: number) => void;
  updateCartItemPriceType: (productId: string, priceType: 'retail' | 'wholesale' | 'semi-wholesale') => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  completeSale: (
    paymentMethod: PaymentMethod,
    customerId?: string,
    customerName?: string,
    overallDiscount?: number,
    splitDetails?: { cash?: number; orangeMoney?: number; moovMoney?: number; waveCoris?: number; credit?: number; avoir?: number; },
    notes?: string,
    loyaltyPointsToRedeem?: number,
    avoirDetails?: {
      usedAvoirId?: string;
      usedAvoirNumero?: string;
      usedAvoirAmount?: number;
      generatedAvoirAmount?: number;
      generatedClientNom?: string;
      generatedClientTel?: string;
    },
    amountTendered?: number,
    changeReturned?: number
  ) => Promise<Sale>;
  completeDirectSale: (
    product: Product,
    quantity?: number,
    paymentMethod?: PaymentMethod,
    customerName?: string
  ) => Promise<Sale>;
  cancelSale: (saleId: string, reason: string) => Promise<void>;

  // Avoirs (Reconnaissance de dette / Reliquat de monnaie)
  avoirs: Avoir[];
  createAvoir: (params: {
    venteId: string;
    venteReceiptNumber?: string;
    montant: number;
    clientNom?: string;
    clientTel?: string;
    notes?: string;
  }) => Promise<Avoir>;
  useAvoirOnSale: (avoirIdOrNumero: string, venteId: string, venteReceiptNumber?: string) => Promise<Avoir>;
  refundAvoirInCash: (avoirIdOrNumero: string, notes?: string) => Promise<Avoir>;
  getAvoirByNumero: (numero: string) => Avoir | undefined;

  // Customers, Debts & Loyalty
  customers: Customer[];
  customerPayments: CustomerPayment[];
  addCustomer: (customerData: Omit<Customer, 'id' | 'businessId' | 'createdAt' | 'totalDebt'>) => Promise<Customer>;
  updateCustomer: (id: string, updates: Partial<Customer>) => Promise<void>;
  recordCustomerPayment: (
    customerId: string,
    amount: number,
    paymentMethod: PaymentMethod,
    notes?: string
  ) => Promise<void>;
  addLoyaltyPoints: (customerId: string, pointsEarned: number, spentAmount: number) => Promise<void>;

  // Expenses
  expenses: Expense[];
  addExpense: (expenseData: {
    category: ExpenseCategory;
    customCategory?: string;
    amount: number;
    paymentMethod: PaymentMethod;
    beneficiary: string;
    notes?: string;
  }) => Promise<Expense>;

  // Cash Register Sessions & Z-Report
  cashSessions: CashSession[];
  activeCashSession: CashSession | null;
  openCashSession: (initialFloat: number, notes?: string) => Promise<CashSession>;
  closeCashSession: (actualCashCounted: number, notes?: string) => Promise<CashSession>;
  recordCashMovement: (type: 'cash_in' | 'cash_out', amount: number, reason: string) => Promise<void>;

  // Quotations & Proformas
  quotations: Quotation[];
  addQuotation: (quotationData: Omit<Quotation, 'id' | 'businessId' | 'quotationNumber' | 'createdBy' | 'createdByName' | 'createdAt'>) => Promise<Quotation>;
  updateQuotationStatus: (id: string, status: Quotation['status']) => Promise<void>;
  deleteQuotation: (id: string) => Promise<void>;
  convertQuotationToSale: (quotationId: string, paymentMethod: PaymentMethod) => Promise<Sale>;
  loadQuotationToCart: (quotation: Quotation) => void;

  // Invoices
  invoices: Invoice[];
  addInvoice: (invoiceData: Omit<Invoice, 'id' | 'businessId' | 'invoiceNumber' | 'createdBy' | 'createdByName' | 'createdAt'>) => Promise<Invoice>;
  updateInvoiceStatus: (id: string, status: Invoice['status'], amountPaid?: number) => Promise<void>;

  // Navigation & Platform Admin
  activeTab: NavigationTab;
  setActiveTab: (tab: NavigationTab) => void;
  isMobileDrawerOpen: boolean;
  setIsMobileDrawerOpen: (open: boolean) => void;
  isPlatformAdminUnlocked: boolean;
  showAdminPinModal: boolean;
  setShowAdminPinModal: (show: boolean) => void;
  unlockPlatformAdmin: (pin: string) => boolean;
  lockPlatformAdmin: () => void;
  handleLogoClick: () => void;

  // System, Sync & Telemetry
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncedAt: Date | null;
  cloudSyncError: string | null;
  hasFirebaseSession: boolean;
  firebaseAuthEmail: string | null;
  isFirebaseAnonymous: boolean;
  confirmedCloudBizIds: string[];
  connectGoogleAdminSync: () => Promise<{ success: boolean; message: string }>;
  forceSyncCloudData: () => Promise<void>;
  importBackupData: (rawBackup: any) => Promise<{ importedBusinesses: number; importedUsers: number }>;
  generateBusinessesTransferCode: () => string;
  generateBusinessesTransferLink: () => string;
  importBusinessesTransferToken: (tokenOrUrl: string) => Promise<{ importedBusinesses: number; importedUsers: number }>;
  pendingSyncCount: number;
  offlineQueue: QueuedMutation[];
  processOfflineQueue: () => Promise<void>;
  notifications: NotificationItem[];
  summary: BusinessSummary;
  markNotificationAsRead: (id: string) => void;
  clearAllNotifications: () => void;
  resetToDemoData: () => Promise<void>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const LOCAL_STORAGE_KEY = 'bizpilot_burkina_v2';
const OFFLINE_QUEUE_KEY = 'bizpilot_burkina_offline_queue_v1';
const DELETED_BUSINESSES_KEY = 'bizpilot_deleted_businesses_v1';
const CONFIRMED_CLOUD_BIZ_KEY = 'bizpilot_confirmed_cloud_biz_v1';
const PLATFORM_ADMIN_PIN = '761278';

function readStoredIdList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeStoredIdList(key: string, ids: Iterable<string>): string[] {
  const unique = Array.from(new Set(ids));
  try {
    localStorage.setItem(key, JSON.stringify(unique));
  } catch {
    // ignore storage quota
  }
  return unique;
}

function encodeSyncPayload(obj: unknown): string {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeSyncPayload(token: string): any {
  let clean = token.trim();
  if (clean.includes('bizsync=')) {
    try {
      const url = new URL(clean.startsWith('http') ? clean : `https://dummy.local/${clean.replace(/^\/+/, '')}`);
      const param = url.searchParams.get('bizsync');
      if (param) clean = param;
    } catch {
      const match = clean.match(/[?&]bizsync=([^&#\s]+)/);
      if (match?.[1]) clean = decodeURIComponent(match[1]);
    }
  }
  clean = clean.replace(/^BP-SYNC-/i, '').trim();
  const base64 = clean.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '==='.slice((base64.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json);
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Load saved state or fallback
  const getInitialStorage = () => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.error('Failed to load local storage:', e);
    }
    return null;
  };

  const initialCached = getInitialStorage();

  // Multi-Business States
  const [allBusinesses, setAllBusinesses] = useState<Business[]>(
    initialCached?.allBusinesses || initialBusinesses
  );
  
  const [business, setBusiness] = useState<Business>(
    initialCached?.business || initialBusinesses[0]
  );

  const [isBusinessAuthenticated, setIsBusinessAuthenticated] = useState<boolean>(
    initialCached?.isBusinessAuthenticated ?? true
  );

  const [isUserAuthenticated, setIsUserAuthenticated] = useState<boolean>(
    initialCached?.isUserAuthenticated ?? false
  );

  // Global Multi-tenant Dataset
  const [allUsers, setAllUsers] = useState<AppUser[]>(
    initialCached?.allUsers || initialUsers
  );

  const [currentUser, setCurrentUser] = useState<AppUser>(
    initialCached?.currentUser || initialUsers[0]
  );

  const [products, setProducts] = useState<Product[]>(
    initialCached?.products || initialProducts
  );
  const [sales, setSales] = useState<Sale[]>(
    initialCached?.sales || initialSales
  );
  const [customers, setCustomers] = useState<Customer[]>(
    initialCached?.customers || initialCustomers
  );
  const [customerPayments, setCustomerPayments] = useState<CustomerPayment[]>(
    initialCached?.customerPayments || []
  );
  const [expenses, setExpenses] = useState<Expense[]>(
    initialCached?.expenses || initialExpenses
  );
  const [stockMovements, setStockMovements] = useState<StockMovement[]>(
    initialCached?.stockMovements || initialStockMovements
  );
  const [inventorySessions, setInventorySessions] = useState<InventorySession[]>(
    initialCached?.inventorySessions || []
  );
  const [cashSessions, setCashSessions] = useState<CashSession[]>(
    initialCached?.cashSessions || initialCashSessions
  );
  const [quotations, setQuotations] = useState<Quotation[]>(
    initialCached?.quotations || initialQuotations
  );
  const [invoices, setInvoices] = useState<Invoice[]>(
    initialCached?.invoices || []
  );
  const [avoirs, setAvoirs] = useState<Avoir[]>(
    initialCached?.avoirs || initialAvoirs
  );

  // Offline Mutations Outbox Queue
  const [offlineQueue, setOfflineQueue] = useState<QueuedMutation[]>(() => {
    try {
      const savedQueue = localStorage.getItem(OFFLINE_QUEUE_KEY);
      return savedQueue ? JSON.parse(savedQueue) : [];
    } catch {
      return [];
    }
  });

  const [cart, setCart] = useState<CartItem[]>([]);
  const cartRef = useRef<CartItem[]>(cart);
  cartRef.current = cart;
  const isCompletingSaleRef = useRef<boolean>(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [activeTab, setActiveTabRaw] = useState<NavigationTab>('pos');
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);

  const currentUserRef = useRef<AppUser>(currentUser);
  currentUserRef.current = currentUser;
  const isPlatformAdminUnlockedRef = useRef<boolean>(false);

  const setActiveTab = useCallback((tab: NavigationTab) => {
    const user = currentUserRef.current;
    const target = canAccessTab(user, tab, isPlatformAdminUnlockedRef.current)
      ? tab
      : getDefaultTabForUser(user);
    setActiveTabRaw(target);
    setIsMobileDrawerOpen(false);
  }, []);

  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(new Date());
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [firebaseAuthUid, setFirebaseAuthUid] = useState<string | null>(auth.currentUser?.uid || null);
  const [firebaseAuthEmail, setFirebaseAuthEmail] = useState<string | null>(auth.currentUser?.email || null);
  const [isFirebaseAnonymous, setIsFirebaseAnonymous] = useState<boolean>(
    !auth.currentUser || auth.currentUser.isAnonymous
  );
  const [confirmedCloudBizIds, setConfirmedCloudBizIds] = useState<string[]>(() =>
    readStoredIdList(CONFIRMED_CLOUD_BIZ_KEY)
  );

  const markBusinessesConfirmedInCloud = useCallback((ids: Iterable<string>) => {
    setConfirmedCloudBizIds((prev) => {
      const merged = new Set([...prev, ...ids]);
      return writeStoredIdList(CONFIRMED_CLOUD_BIZ_KEY, merged);
    });
  }, []);

  const unmarkBusinessConfirmedInCloud = useCallback((id: string) => {
    setConfirmedCloudBizIds((prev) => {
      const next = prev.filter((item) => item !== id);
      return writeStoredIdList(CONFIRMED_CLOUD_BIZ_KEY, next);
    });
  }, []);

  // Refs to read fresh multi-tenant lists inside sync hooks without re-subscribing
  const allBusinessesRef = useRef<Business[]>(allBusinesses);
  allBusinessesRef.current = allBusinesses;
  const allUsersRef = useRef<AppUser[]>(allUsers);
  allUsersRef.current = allUsers;
  const productsRef = useRef<Product[]>(products);
  productsRef.current = products;
  const salesRef = useRef<Sale[]>(sales);
  salesRef.current = sales;
  const customersRef = useRef<Customer[]>(customers);
  customersRef.current = customers;
  const customerPaymentsRef = useRef<CustomerPayment[]>(customerPayments);
  customerPaymentsRef.current = customerPayments;
  const expensesRef = useRef<Expense[]>(expenses);
  expensesRef.current = expenses;
  const stockMovementsRef = useRef<StockMovement[]>(stockMovements);
  stockMovementsRef.current = stockMovements;
  const inventorySessionsRef = useRef<InventorySession[]>(inventorySessions);
  inventorySessionsRef.current = inventorySessions;
  const validatingInventoryRef = useRef<boolean>(false);
  const cashSessionsRef = useRef<CashSession[]>(cashSessions);
  cashSessionsRef.current = cashSessions;
  const quotationsRef = useRef<Quotation[]>(quotations);
  quotationsRef.current = quotations;
  const invoicesRef = useRef<Invoice[]>(invoices);
  invoicesRef.current = invoices;
  const avoirsRef = useRef<Avoir[]>(avoirs);
  avoirsRef.current = avoirs;
  const offlineQueueRef = useRef<QueuedMutation[]>(offlineQueue);
  offlineQueueRef.current = offlineQueue;
  const confirmedCloudBizIdsRef = useRef<string[]>(confirmedCloudBizIds);
  confirmedCloudBizIdsRef.current = confirmedCloudBizIds;
  const isProcessingQueueRef = useRef<boolean>(false);

  useEffect(() => {
    return onAuthStateChanged(auth, (fbUser) => {
      setFirebaseAuthUid(fbUser?.uid || null);
      setFirebaseAuthEmail(fbUser?.email || null);
      setIsFirebaseAnonymous(!fbUser || fbUser.isAnonymous || !fbUser.email);
      if (fbUser) {
        setCloudSyncError(null);
      }
    });
  }, []);

  const connectGoogleAdminSync = useCallback(async (): Promise<{ success: boolean; message: string }> => {
    try {
      const res = await signInWithGoogleSmart();
      if (res.redirected) {
        return {
          success: true,
          message: 'Redirection vers Google en cours pour activer la synchronisation Cloud...',
        };
      }
      setCloudSyncError(null);
      return {
        success: true,
        message: `Connecté avec ${res.user?.email || 'Google'}. Synchronisation multi-appareils active.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        message: `Connexion Google annulée ou bloquée : ${msg}`,
      };
    }
  }, []);

  // Staff PIN verification modal
  const [userToSwitchWithPin, setUserToSwitchWithPin] = useState<AppUser | null>(null);

  // Platform Admin state
  const [isPlatformAdminUnlocked, setIsPlatformAdminUnlocked] = useState<boolean>(false);
  isPlatformAdminUnlockedRef.current = isPlatformAdminUnlocked;
  const [showAdminPinModal, setShowAdminPinModal] = useState<boolean>(false);
  const logoClicksRef = React.useRef<{ count: number; timer: NodeJS.Timeout | null }>({ count: 0, timer: null });

  // 1. Authenticate Business by Access Code
  const authenticateBusiness = useCallback(async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    let found = allBusinesses.find(b => 
      (b.accessCode && b.accessCode.toUpperCase() === code) ||
      b.id.toUpperCase() === code
    );

    let authMissingForLookup = false;
    // If not found in local memory state, query Firestore directly
    if (!found) {
      try {
        const fbUser = await ensureFirebaseAuth();
        if (!fbUser && !auth.currentUser) {
          authMissingForLookup = true;
        } else {
          const snap = await getDocsFromServer(collection(db, 'businesses')).catch(() =>
            getDocs(collection(db, 'businesses'))
          );
          if (!snap.empty) {
            const list: Business[] = [];
            snap.forEach(d => list.push({ id: d.id, ...d.data() } as Business));
            setAllBusinesses(list);
            markBusinessesConfirmedInCloud(list.map(b => b.id));
            found = list.find(b => 
              (b.accessCode && b.accessCode.toUpperCase() === code) ||
              b.id.toUpperCase() === code
            );
          }
        }
      } catch (err) {
        console.warn('Direct Firestore business lookup notice:', err);
      }
    }

    if (!found) {
      if (authMissingForLookup && navigator.onLine) {
        return {
          success: false,
          message: `Code "${code}" non trouvé localement. Cet appareil n'est pas encore connecté au Cloud : cliquez sur « Connexion Cloud Google » ou synchronisez depuis la console administrateur.`
        };
      }
      return { 
        success: false, 
        message: `Code d'accès "${code}" non trouvé. Veuillez vérifier auprès de l'administrateur.` 
      };
    }

    if (found.status === 'suspended') {
      return { 
        success: false, 
        message: `L'entreprise "${found.name}" a été suspendue par l'administrateur de la plateforme.` 
      };
    }

    // Set active store
    setBusiness(found);
    setIsBusinessAuthenticated(true);
    // User session remains locked until collaborator enters their personal password
    setIsUserAuthenticated(false);

    // Switch to first owner/manager of this business
    let storeUsers = allUsers.filter(u => u.businessId === found.id);
    if (storeUsers.length === 0) {
      try {
        const uSnap = await getDocs(collection(db, 'users'));
        if (!uSnap.empty) {
          const uList: AppUser[] = [];
          uSnap.forEach(d => uList.push({ id: d.id, ...d.data() } as AppUser));
          setAllUsers(uList);
          storeUsers = uList.filter(u => u.businessId === found.id);
        }
      } catch (err) {
        console.warn('Direct users fetch notice:', err);
      }
    }

    if (storeUsers.length > 0) {
      const defaultOwner = storeUsers.find(u => isOwnerRole(u)) || storeUsers[0];
      setCurrentUser(defaultOwner);
    } else {
      const newOwner: AppUser = {
        id: `usr_${Date.now()}`,
        businessId: found.id,
        name: found.ownerName || 'Propriétaire',
        phone: found.phone,
        role: 'owner',
        pin: '1234',
        active: true,
        permissions: {
          canAccessPos: true,
          canAccessStock: true,
          canAccessCustomers: true,
          canAccessExpenses: true,
          canAccessReports: true,
          canGiveDiscount: true,
          canManageUsers: true,
        },
        createdAt: new Date().toISOString(),
      };
      setAllUsers(prev => [...prev, newOwner]);
      setCurrentUser(newOwner);
      try {
        await setDoc(doc(db, 'users', newOwner.id), sanitizeForFirestore(newOwner));
      } catch (e) {
        console.warn('Auto-create owner error:', e);
      }
    }

    return { success: true, business: found };
  }, [allBusinesses, allUsers]);

  // Logout current business
  const logoutBusiness = useCallback(() => {
    setIsBusinessAuthenticated(false);
    setIsUserAuthenticated(false);
    setCart([]);
  }, []);

  // Lock user session (requires password to unlock)
  const lockUserSession = useCallback(() => {
    setIsUserAuthenticated(false);
    setUserToSwitchWithPin(null);
  }, []);

  // Login collaborator with password / PIN
  const loginUser = useCallback((userId: string, pinOrPassword: string) => {
    const user = allUsers.find(u => u.id === userId && u.businessId === business.id);
    if (!user) {
      return { success: false, message: "Utilisateur non trouvé dans cette boutique." };
    }
    if (!user.active) {
      return { success: false, message: `L'accès de ${user.name} a été suspendu par le propriétaire.` };
    }

    const inputClean = pinOrPassword.trim();
    const expectedPin = (user.pin || '').trim();
    const isMatch = (inputClean !== '' && inputClean === expectedPin) ||
      (expectedPin === '' && (inputClean === '0000' || inputClean === '1234'));

    if (isMatch) {
      setCurrentUser(user);
      setIsUserAuthenticated(true);
      setUserToSwitchWithPin(null);

      // Route according to role and permissions
      setActiveTabRaw(getDefaultTabForUser(user));

      try {
        soundEffects.playSaleChime();
      } catch {
        // audio policy
      }

      return { success: true, user };
    } else {
      try {
        soundEffects.playBarcodeError();
      } catch {
        // audio policy
      }
      return { 
        success: false, 
        message: "Mot de passe incorrect. Saisissez le mot de passe fourni par le propriétaire." 
      };
    }
  }, [allUsers, business.id, setActiveTabRaw]);

  // Switch Business
  const switchBusiness = useCallback((businessId: string) => {
    const target = allBusinesses.find(b => b.id === businessId);
    if (target) {
      setBusiness(target);
      setIsBusinessAuthenticated(true);
      setIsUserAuthenticated(false);
      const storeUsers = allUsers.filter(u => u.businessId === target.id);
      if (storeUsers.length > 0) {
        setCurrentUser(storeUsers.find(u => isOwnerRole(u)) || storeUsers[0]);
      }
    }
  }, [allBusinesses, allUsers]);

  // Create New Enterprise
  const createBusiness = async (businessData: Omit<Business, 'id' | 'createdAt'>, ownerPin = '1234'): Promise<Business> => {
    const businessId = `biz_${Date.now().toString(36)}_${Math.random().toString(36).substr(2, 4)}`;
    const nowIso = new Date().toISOString();
    const rawPrefix = (businessData.name || 'BIZ').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'BIZ';
    const fallbackCode = `BF-${rawPrefix}-${Math.floor(1000 + Math.random() * 9000)}`;
    const cleanAccessCode = (businessData.accessCode || '').trim().toUpperCase() || fallbackCode;

    const newBusiness: Business = {
      ...businessData,
      id: businessId,
      accessCode: cleanAccessCode,
      createdAt: nowIso,
    };

    const ownerUser: AppUser = {
      id: `usr_${Date.now().toString(36)}_owner`,
      businessId,
      name: businessData.ownerName || 'Gérant Principal',
      phone: businessData.phone,
      role: 'owner',
      pin: ownerPin,
      active: true,
      permissions: {
        canAccessPos: true,
        canAccessStock: true,
        canAccessCustomers: true,
        canAccessExpenses: true,
        canAccessReports: true,
        canGiveDiscount: true,
        canManageUsers: true,
      },
      createdAt: nowIso,
    };

    setAllBusinesses(prev => [...prev, newBusiness]);
    setAllUsers(prev => [...prev, ownerUser]);

    await ensureFirebaseAuth();
    await syncMutation('businesses', businessId, 'set', newBusiness, `Création entreprise ${newBusiness.name}`);
    await syncMutation('users', ownerUser.id, 'set', ownerUser, `Création propriétaire ${ownerUser.name}`);

    return newBusiness;
  };

  // Update business
  const updateBusiness = async (id: string, updates: Partial<Business>) => {
    setAllBusinesses(prev =>
      prev.map(b => (b.id === id ? { ...b, ...updates } : b))
    );
    if (business.id === id) {
      setBusiness(prev => ({ ...prev, ...updates }));
    }

    await ensureFirebaseAuth();
    await syncMutation('businesses', id, 'update', updates, `Mise à jour entreprise ${id}`);
  };

  // Delete business
  const deleteBusiness = async (id: string) => {
    if (id === 'biz_maelys') {
      throw new Error('La boutique démo Maëlys ne peut pas être supprimée.');
    }

    const existingDeleted = readStoredIdList(DELETED_BUSINESSES_KEY);
    if (!existingDeleted.includes(id)) {
      writeStoredIdList(DELETED_BUSINESSES_KEY, [...existingDeleted, id]);
    }
    unmarkBusinessConfirmedInCloud(id);

    setOfflineQueue((prev) =>
      prev.filter((m) => !(m.collection === 'businesses' && m.docId === id && m.action !== 'delete'))
    );
    setAllBusinesses(prev => prev.filter(b => b.id !== id));
    setAllUsers(prev => prev.filter(u => u.businessId !== id));

    if (business.id === id) {
      const fallback = allBusinesses.find(b => b.id !== id) || initialBusinesses[0];
      setBusiness(fallback);
      const fallbackUsers = allUsers.filter(u => u.businessId === fallback.id);
      setCurrentUser(fallbackUsers.find(u => isOwnerRole(u)) || fallbackUsers[0] || initialUsers[0]);
    }

    await ensureFirebaseAuth();
    await syncMutation('businesses', id, 'delete', undefined, `Suppression entreprise ${id}`);
  };

  // Regenerate unique access code
  const regenerateAccessCode = async (businessId: string): Promise<string> => {
    const targetBiz = allBusinesses.find(b => b.id === businessId) || business;
    const rawPrefix = (targetBiz.name || 'BIZ').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'BIZ';
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const newCode = `BF-${rawPrefix}-${randomSuffix}`;
    await updateBusiness(businessId, { accessCode: newCode });
    return newCode;
  };

  // Switch User
  const switchUser = (userId: string) => {
    const found = allUsers.find(u => u.id === userId);
    if (found && found.active) {
      setCurrentUser(found);
      setUserToSwitchWithPin(null);
      setActiveTabRaw(prev =>
        canAccessTab(found, prev, isPlatformAdminUnlockedRef.current)
          ? prev
          : getDefaultTabForUser(found)
      );
    }
  };

  const requestUserSwitch = (userId: string) => {
    const found = allUsers.find(u => u.id === userId);
    if (found && found.active) {
      setUserToSwitchWithPin(found);
    }
  };

  const verifyUserPin = (userId: string, pin: string): boolean => {
    const found = allUsers.find(u => u.id === userId);
    if (!found) return false;
    const inputClean = pin.trim();
    const expected = (found.pin || '').trim();
    return (inputClean !== '' && inputClean === expected) || (expected === '' && (inputClean === '0000' || inputClean === '1234'));
  };

  // User Management by Owner
  const addUser = async (userData: Omit<AppUser, 'id' | 'businessId' | 'createdAt' | 'active'>): Promise<AppUser> => {
    const id = `usr_${Date.now().toString(36)}_${Math.random().toString(36).substr(2, 3)}`;
    const newUser: AppUser = {
      ...userData,
      id,
      businessId: business.id,
      active: true,
      createdAt: new Date().toISOString(),
    };

    setAllUsers(prev => [...prev, newUser]);

    await ensureFirebaseAuth();
    await syncMutation('users', id, 'set', newUser, `Ajout collaborateur ${newUser.name}`);

    return newUser;
  };

  const updateUser = async (userId: string, updates: Partial<AppUser>) => {
    setAllUsers(prev =>
      prev.map(u => (u.id === userId ? { ...u, ...updates } : u))
    );

    if (currentUser.id === userId) {
      setCurrentUser(prev => ({ ...prev, ...updates }));
    }

    await ensureFirebaseAuth();
    await syncMutation('users', userId, 'update', updates, `Mise à jour collaborateur ${userId}`);
  };

  const updateUserPin = async (userId: string, newPin: string) => {
    await updateUser(userId, { pin: newPin });
  };

  const toggleUserStatus = async (id: string) => {
    const target = allUsers.find(u => u.id === id);
    if (!target) return;
    const newStatus = !target.active;
    await updateUser(id, { active: newStatus });
  };

  const deleteUser = async (id: string) => {
    setAllUsers(prev => prev.filter(u => u.id !== id));
    if (currentUser.id === id) {
      const remaining = allUsers.filter(u => u.id !== id && u.businessId === business.id);
      if (remaining.length > 0) {
        setCurrentUser(remaining.find(u => isOwnerRole(u)) || remaining[0]);
      }
    }

    await ensureFirebaseAuth();
    await syncMutation('users', id, 'delete', undefined, `Suppression collaborateur ${id}`);
  };

  const updateBusinessProfile = async (updates: Partial<Business>) => {
    await updateBusiness(business.id, updates);
  };

  // Platform Admin PIN Unlock
  const unlockPlatformAdmin = useCallback((pin: string): boolean => {
    if (pin.trim() === PLATFORM_ADMIN_PIN) {
      setIsPlatformAdminUnlocked(true);
      setShowAdminPinModal(false);
      setActiveTab('admin');
      return true;
    }
    return false;
  }, []);

  const lockPlatformAdmin = useCallback(() => {
    setIsPlatformAdminUnlocked(false);
    setActiveTabRaw(prev => (prev === 'admin' ? 'pos' : prev));
  }, []);

  const handleLogoClick = useCallback(() => {
    if (logoClicksRef.current.timer) {
      clearTimeout(logoClicksRef.current.timer);
    }
    
    logoClicksRef.current.count += 1;
    
    if (logoClicksRef.current.count >= 3) {
      logoClicksRef.current.count = 0;
      if (isPlatformAdminUnlocked) {
        setActiveTab('admin');
      } else {
        setShowAdminPinModal(true);
      }
    } else {
      logoClicksRef.current.timer = setTimeout(() => {
        logoClicksRef.current.count = 0;
      }, 700);
    }
  }, [isPlatformAdminUnlocked]);

  // Save to localStorage whenever state updates
  useEffect(() => {
    const dataToSave = {
      allBusinesses,
      business,
      isBusinessAuthenticated,
      isUserAuthenticated,
      allUsers,
      currentUser,
      products,
      sales,
      customers,
      customerPayments,
      expenses,
      stockMovements,
      inventorySessions,
      cashSessions,
      quotations,
      invoices,
      avoirs
    };
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(dataToSave));
    } catch (err) {
      console.warn('LocalStorage limit reached or disabled:', err);
    }
  }, [
    allBusinesses, 
    business, 
    isBusinessAuthenticated, 
    isUserAuthenticated,
    allUsers, 
    currentUser, 
    products, 
    sales, 
    customers, 
    customerPayments, 
    expenses, 
    stockMovements,
    inventorySessions,
    cashSessions, 
    quotations, 
    invoices, 
    avoirs
  ]);

  // Persist offline queue to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(offlineQueue));
    } catch (err) {
      console.warn('Could not persist offline queue:', err);
    }
  }, [offlineQueue]);

  // Resolve full local document if updateDoc fails with not-found on Firestore
  const resolveUpsertPayload = useCallback((collectionName: string, docId: string, partialPayload: any) => {
    if (collectionName === 'products') {
      const localProd = productsRef.current.find(p => p.id === docId);
      if (localProd) return { ...localProd, ...partialPayload };
    } else if (collectionName === 'businesses') {
      const localBiz = allBusinessesRef.current.find(b => b.id === docId);
      if (localBiz) return { ...localBiz, ...partialPayload };
    } else if (collectionName === 'customers') {
      const localCust = customersRef.current.find(c => c.id === docId);
      if (localCust) return { ...localCust, ...partialPayload };
    } else if (collectionName === 'users') {
      const localUser = allUsersRef.current.find(u => u.id === docId);
      if (localUser) return { ...localUser, ...partialPayload };
    }
    return partialPayload;
  }, []);

  // Helper to merge remote products snapshot with pending offline product mutations & unconfirmed local businesses
  const mergeRemoteProductsWithLocal = useCallback((remoteList: Product[]): Product[] => {
    const prodMap = new Map<string, Product>();
    const remoteIds = new Set<string>();
    remoteList.forEach(p => {
      remoteIds.add(p.id);
      prodMap.set(p.id, p);
    });

    const confirmedBizIds = new Set(confirmedCloudBizIdsRef.current);
    productsRef.current.forEach(localP => {
      if (!remoteIds.has(localP.id) && !confirmedBizIds.has(localP.businessId)) {
        prodMap.set(localP.id, localP);
      }
    });

    offlineQueueRef.current
      .filter(m => m.collection === 'products')
      .forEach(m => {
        if (m.action === 'set' && m.payload) {
          prodMap.set(m.docId, { id: m.docId, ...m.payload } as Product);
        } else if (m.action === 'update' && m.payload) {
          const base = prodMap.get(m.docId) || productsRef.current.find(p => p.id === m.docId);
          if (base) {
            prodMap.set(m.docId, { ...base, ...m.payload });
          }
        } else if (m.action === 'delete') {
          prodMap.delete(m.docId);
        }
      });

    return Array.from(prodMap.values());
  }, []);

  // Helper to merge remote stock_movements snapshot with pending offline movement mutations
  const mergeRemoteStockMovementsWithLocal = useCallback((remoteList: StockMovement[]): StockMovement[] => {
    const movMap = new Map<string, StockMovement>();
    const remoteIds = new Set<string>();
    remoteList.forEach(m => {
      remoteIds.add(m.id);
      movMap.set(m.id, m);
    });

    const confirmedBizIds = new Set(confirmedCloudBizIdsRef.current);
    stockMovementsRef.current.forEach(localM => {
      if (!remoteIds.has(localM.id) && !confirmedBizIds.has(localM.businessId)) {
        movMap.set(localM.id, localM);
      }
    });

    offlineQueueRef.current
      .filter(m => m.collection === 'stock_movements')
      .forEach(m => {
        if (m.action === 'set' && m.payload) {
          movMap.set(m.docId, { id: m.docId, ...m.payload } as StockMovement);
        } else if (m.action === 'delete') {
          movMap.delete(m.docId);
        }
      });

    return Array.from(movMap.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, []);

  // Helper to perform cloud write or queue offline
  const syncMutation = useCallback(async (
    collectionName: string,
    docId: string,
    action: 'set' | 'update' | 'delete',
    payload?: any,
    description?: string
  ) => {
    if (navigator.onLine && auth.currentUser) {
      try {
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Network timeout (10s)')), 10000)
        );

        const performFirestoreWrite = async () => {
          if (action === 'set') {
            await setDoc(doc(db, collectionName, docId), sanitizeForFirestore(payload));
          } else if (action === 'update') {
            try {
              await updateDoc(doc(db, collectionName, docId), sanitizeForFirestore(payload));
            } catch (updateErr: any) {
              const code = String(updateErr?.code || '').toLowerCase();
              const msg = String(updateErr?.message || '').toLowerCase();
              if (code === 'not-found' || msg.includes('no document to update') || msg.includes('not-found')) {
                const fullPayload = resolveUpsertPayload(collectionName, docId, payload);
                await setDoc(doc(db, collectionName, docId), sanitizeForFirestore(fullPayload), { merge: true });
              } else {
                throw updateErr;
              }
            }
          } else {
            await deleteDoc(doc(db, collectionName, docId));
          }
        };

        await Promise.race([performFirestoreWrite(), timeoutPromise]);
        if (collectionName === 'businesses' && action === 'set') {
          markBusinessesConfirmedInCloud([docId]);
        }
        return;
      } catch (err) {
        console.warn(`[Sync] Direct cloud write fallback for ${collectionName}/${docId}:`, err);
      }
    }

    // If offline, unauthenticated, or direct write timed out/threw, save to offline outbox queue
    const mutationItem: QueuedMutation = {
      id: `queue_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      collection: collectionName,
      docId,
      action,
      payload,
      timestamp: new Date().toISOString(),
      description: description || `${action.toUpperCase()} sur ${collectionName}/${docId}`,
      retryCount: 0,
    };

    setOfflineQueue(prev => {
      if (action === 'update') {
        const existingSet = prev.find(m => m.collection === collectionName && m.docId === docId && m.action === 'set');
        if (existingSet && existingSet.payload && payload) {
          return prev.map(m =>
            m.id === existingSet.id
              ? { ...m, payload: { ...m.payload, ...payload }, timestamp: mutationItem.timestamp }
              : m
          );
        }
        const existingUpdate = prev.find(m => m.collection === collectionName && m.docId === docId && m.action === 'update');
        if (existingUpdate && existingUpdate.payload && payload) {
          return prev.map(m =>
            m.id === existingUpdate.id
              ? { ...m, payload: { ...m.payload, ...payload }, timestamp: mutationItem.timestamp }
              : m
          );
        }
      }
      const filtered = prev.filter(m => !(m.collection === collectionName && m.docId === docId && m.action === action));
      return [...filtered, mutationItem];
    });
  }, [markBusinessesConfirmedInCloud, resolveUpsertPayload]);

  // Process pending offline mutations
  const processOfflineQueue = useCallback(async () => {
    if (!navigator.onLine || isProcessingQueueRef.current) return;
    const currentQueue = [...offlineQueueRef.current];
    if (currentQueue.length === 0) return;

    const fbUser = await ensureFirebaseAuth();
    if (!fbUser && !auth.currentUser) return;

    isProcessingQueueRef.current = true;
    setIsSyncing(true);
    const remaining: QueuedMutation[] = [];
    const newlyConfirmedBizIds: string[] = [];
    let successfulCount = 0;

    try {
      for (const item of currentQueue) {
        try {
          if (item.action === 'set') {
            await setDoc(doc(db, item.collection, item.docId), sanitizeForFirestore(item.payload));
            if (item.collection === 'businesses') {
              newlyConfirmedBizIds.push(item.docId);
            }
          } else if (item.action === 'update') {
            try {
              await updateDoc(doc(db, item.collection, item.docId), sanitizeForFirestore(item.payload));
            } catch (updateErr: any) {
              const code = String(updateErr?.code || '').toLowerCase();
              const msg = String(updateErr?.message || '').toLowerCase();
              if (code === 'not-found' || msg.includes('no document to update') || msg.includes('not-found')) {
                const fullPayload = resolveUpsertPayload(item.collection, item.docId, item.payload);
                await setDoc(doc(db, item.collection, item.docId), sanitizeForFirestore(fullPayload), { merge: true });
              } else {
                throw updateErr;
              }
            }
          } else if (item.action === 'delete') {
            await deleteDoc(doc(db, item.collection, item.docId));
          }
          successfulCount++;
        } catch (e) {
          console.warn(`[Sync Engine] Could not process queued mutation ${item.id}:`, e);
          remaining.push({ ...item, retryCount: (item.retryCount || 0) + 1 });
        }
      }

      if (newlyConfirmedBizIds.length > 0) {
        markBusinessesConfirmedInCloud(newlyConfirmedBizIds);
      }

      setOfflineQueue(remaining);
      setLastSyncedAt(new Date());

      if (successfulCount > 0) {
        setNotifications(prev => [
          {
            id: `notif_sync_${Date.now()}`,
            title: 'Synchronisation Cloud Réussie',
            message: `${successfulCount} opération(s) enregistrée(s) hors-ligne ont été synchronisées avec le Cloud.`,
            type: 'success',
            timestamp: new Date().toISOString(),
            read: false
          },
          ...prev
        ]);
      }
    } finally {
      isProcessingQueueRef.current = false;
      setIsSyncing(false);
    }
  }, [markBusinessesConfirmedInCloud, resolveUpsertPayload]);

  // Online / Offline monitor with active ping probe
  useEffect(() => {
    const checkConnectivity = async () => {
      if (!navigator.onLine) {
        setIsOnline(false);
        return;
      }
      try {
        const res = await fetch('/icon.svg?probe=' + Date.now(), { method: 'HEAD', cache: 'no-store' });
        if (res.ok) {
          setIsOnline(true);
        }
      } catch {
        setIsOnline(false);
      }
    };

    const handleOnline = () => {
      setIsOnline(true);
      checkConnectivity();
      processOfflineQueue();
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const interval = setInterval(() => {
      checkConnectivity();
      if (navigator.onLine && offlineQueue.length > 0) {
        processOfflineQueue();
      }
    }, 15000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, [processOfflineQueue, offlineQueue.length]);

  // Reconcile any local-only unconfirmed businesses & their scoped records to Firestore
  const reconcileLocalBusinessesToCloud = useCallback(async (remoteBizIds: Set<string>) => {
    if (!auth.currentUser) return;
    try {
      const deletedIds = new Set(readStoredIdList(DELETED_BUSINESSES_KEY));
      const confirmedIds = new Set(confirmedCloudBizIdsRef.current);

      const missingLocalBusinesses = allBusinessesRef.current.filter(
        (b) => !remoteBizIds.has(b.id) && !deletedIds.has(b.id) && !confirmedIds.has(b.id)
      );

      if (missingLocalBusinesses.length > 0) {
        const missingIds = new Set(missingLocalBusinesses.map((b) => b.id));
        const ops: { col: string; id: string; data: any }[] = [];

        missingLocalBusinesses.forEach((b) => ops.push({ col: 'businesses', id: b.id, data: b }));
        allUsersRef.current
          .filter((u) => missingIds.has(u.businessId))
          .forEach((u) => ops.push({ col: 'users', id: u.id, data: u }));
        productsRef.current
          .filter((p) => missingIds.has(p.businessId))
          .forEach((p) => ops.push({ col: 'products', id: p.id, data: p }));
        customersRef.current
          .filter((c) => missingIds.has(c.businessId))
          .forEach((c) => ops.push({ col: 'customers', id: c.id, data: c }));
        customerPaymentsRef.current
          .filter((cp) => missingIds.has(cp.businessId))
          .forEach((cp) => ops.push({ col: 'customer_payments', id: cp.id, data: cp }));
        expensesRef.current
          .filter((e) => missingIds.has(e.businessId))
          .forEach((e) => ops.push({ col: 'expenses', id: e.id, data: e }));
        salesRef.current
          .filter((s) => missingIds.has(s.businessId))
          .forEach((s) => ops.push({ col: 'sales', id: s.id, data: s }));
        stockMovementsRef.current
          .filter((sm) => missingIds.has(sm.businessId))
          .forEach((sm) => ops.push({ col: 'stock_movements', id: sm.id, data: sm }));
        inventorySessionsRef.current
          .filter((invS) => missingIds.has(invS.businessId))
          .forEach((invS) => ops.push({ col: 'inventory_sessions', id: invS.id, data: invS }));
        cashSessionsRef.current
          .filter((cs) => missingIds.has(cs.businessId))
          .forEach((cs) => ops.push({ col: 'cash_sessions', id: cs.id, data: cs }));
        quotationsRef.current
          .filter((q) => missingIds.has(q.businessId))
          .forEach((q) => ops.push({ col: 'quotations', id: q.id, data: q }));
        invoicesRef.current
          .filter((inv) => missingIds.has(inv.businessId))
          .forEach((inv) => ops.push({ col: 'invoices', id: inv.id, data: inv }));
        avoirsRef.current
          .filter((av) => missingIds.has(av.businessId || av.commerceId || ''))
          .forEach((av) => ops.push({ col: 'avoirs', id: av.id, data: av }));

        // Commit in chunks of 400 to respect Firestore's 500-write batch limit
        for (let i = 0; i < ops.length; i += 400) {
          const batch = writeBatch(db);
          const chunk = ops.slice(i, i + 400);
          chunk.forEach((op) => {
            batch.set(doc(db, op.col, op.id), sanitizeForFirestore(op.data));
          });
          await batch.commit();
        }
      }

      markBusinessesConfirmedInCloud([
        ...Array.from(remoteBizIds),
        ...missingLocalBusinesses.map((b) => b.id),
      ]);
    } catch (err) {
      console.warn('Local-to-cloud business reconciliation notice:', err);
    }
  }, [markBusinessesConfirmedInCloud]);

  // Multi-Device Real-Time Cloud Synchronization Engine with Firestore
  useEffect(() => {
    if (!isOnline) return;

    let unsubscribeBusinesses: (() => void) | undefined;
    let unsubscribeProducts: (() => void) | undefined;
    let unsubscribeSales: (() => void) | undefined;
    let unsubscribeCustomers: (() => void) | undefined;
    let unsubscribeExpenses: (() => void) | undefined;
    let unsubscribeUsers: (() => void) | undefined;
    let unsubscribeStockMovements: (() => void) | undefined;
    let unsubscribeCustomerPayments: (() => void) | undefined;
    let unsubscribeCashSessions: (() => void) | undefined;
    let unsubscribeQuotations: (() => void) | undefined;
    let unsubscribeInvoices: (() => void) | undefined;
    let unsubscribeAvoirs: (() => void) | undefined;
    let unsubscribeInventorySessions: (() => void) | undefined;

    let isDisposed = false;

    const setupFirestoreSync = async () => {
      try {
        setIsSyncing(true);
        const fbUser = await ensureFirebaseAuth();
        if (isDisposed) return;

        if (!fbUser && !auth.currentUser) {
          const authErr = getLastFirebaseAuthError();
          setCloudSyncError(
            isAnonymousAuthDisabled()
              ? 'Authentification Cloud requise pour synchroniser vos entreprises entre téléphones : connectez votre compte Google Administrateur.'
              : authErr
              ? `Authentification Cloud requise pour synchroniser entre appareils (${authErr}).`
              : 'Authentification Firebase en attente pour la synchronisation Cloud.'
          );
          setIsSyncing(false);
          return;
        }

        setCloudSyncError(null);

        try {
          await getDocFromServer(doc(db, 'system', 'connection_test')).catch(() => null);
        } catch {
          // Non-blocking connection test
        }

        // Flush any queued local mutations immediately now that Firebase auth is active
        await processOfflineQueue();
        if (isDisposed) return;

        // Initial Cloud Seeding & Pre-existing Local Reconciliation Check
        try {
          const bizSnapshot = await getDocsFromServer(collection(db, 'businesses')).catch(() =>
            getDocs(collection(db, 'businesses'))
          );
          if (bizSnapshot.empty) {
            console.log('Seeding initial master data to Cloud Firestore for multi-device collaboration...');
            const ops: { col: string; id: string; data: any }[] = [];

            const seenBizIds = new Set<string>();
            const deletedIds = new Set(readStoredIdList(DELETED_BUSINESSES_KEY));
            [...initialBusinesses, ...allBusinessesRef.current].forEach(b => {
              if (!seenBizIds.has(b.id) && !deletedIds.has(b.id)) {
                seenBizIds.add(b.id);
                ops.push({ col: 'businesses', id: b.id, data: b });
              }
            });
            const seenUserIds = new Set<string>();
            [...initialUsers, ...allUsersRef.current].forEach(u => {
              if (!seenUserIds.has(u.id)) {
                seenUserIds.add(u.id);
                ops.push({ col: 'users', id: u.id, data: u });
              }
            });
            initialProducts.forEach(p => ops.push({ col: 'products', id: p.id, data: p }));
            initialCustomers.forEach(c => ops.push({ col: 'customers', id: c.id, data: c }));
            initialExpenses.forEach(e => ops.push({ col: 'expenses', id: e.id, data: e }));
            initialSales.forEach(s => ops.push({ col: 'sales', id: s.id, data: s }));
            initialStockMovements.forEach(sm => ops.push({ col: 'stock_movements', id: sm.id, data: sm }));
            initialCashSessions.forEach(cs => ops.push({ col: 'cash_sessions', id: cs.id, data: cs }));
            initialQuotations.forEach(q => ops.push({ col: 'quotations', id: q.id, data: q }));
            initialAvoirs.forEach(a => ops.push({ col: 'avoirs', id: a.id, data: a }));

            for (let i = 0; i < ops.length; i += 400) {
              const batch = writeBatch(db);
              ops.slice(i, i + 400).forEach((op) => {
                batch.set(doc(db, op.col, op.id), sanitizeForFirestore(op.data));
              });
              await batch.commit();
            }
            markBusinessesConfirmedInCloud(seenBizIds);
          } else {
            const remoteIds = new Set<string>();
            bizSnapshot.forEach(d => remoteIds.add(d.id));
            await reconcileLocalBusinessesToCloud(remoteIds);
          }
        } catch (seedErr) {
          const msg = seedErr instanceof Error ? seedErr.message : String(seedErr);
          if (msg.toLowerCase().includes('permission')) {
            setCloudSyncError(`Accès Firestore refusé (${msg}). Connectez-vous avec Google Admin pour synchroniser.`);
          }
          console.warn('Notice on initial seeding to Firestore:', seedErr);
        }

        if (isDisposed) return;

        // 1. Real-Time Businesses Listener
        const bizCol = collection(db, 'businesses');
        unsubscribeBusinesses = onSnapshot(bizCol, (snapshot) => {
          setCloudSyncError(null);
          if (!snapshot.empty) {
            const list: Business[] = [];
            const remoteIds = new Set<string>();
            const deletedIds = new Set(readStoredIdList(DELETED_BUSINESSES_KEY));
            const confirmedIds = new Set(confirmedCloudBizIdsRef.current);

            snapshot.forEach(docSnap => {
              remoteIds.add(docSnap.id);
              if (!deletedIds.has(docSnap.id)) {
                list.push({ id: docSnap.id, ...docSnap.data() } as Business);
              }
            });

            markBusinessesConfirmedInCloud(Array.from(remoteIds).filter((id) => !deletedIds.has(id)));

            // Keep any businesses currently in offline outbox queue OR never yet confirmed on Firestore
            const pendingBizCreates = offlineQueueRef.current
              .filter(m => m.collection === 'businesses' && m.action === 'set' && m.payload && !remoteIds.has(m.docId) && !deletedIds.has(m.docId))
              .map(m => m.payload as Business);
            const seenPendingIds = new Set(pendingBizCreates.map(b => b.id));
            const unconfirmedLocalBiz = allBusinessesRef.current.filter(
              (b) => !remoteIds.has(b.id) && !deletedIds.has(b.id) && !confirmedIds.has(b.id) && !seenPendingIds.has(b.id)
            );

            if (unconfirmedLocalBiz.length > 0) {
              reconcileLocalBusinessesToCloud(remoteIds).catch(() => null);
            }

            const mergedList = [...list, ...pendingBizCreates, ...unconfirmedLocalBiz];
            if (mergedList.length > 0) {
              setAllBusinesses(mergedList);
              setBusiness(prev => mergedList.find(b => b.id === prev.id) || mergedList[0] || prev);
            }
          }
        }, (err) => {
          const info = handleFirestoreError(err, OperationType.LIST, 'businesses');
          setCloudSyncError(`Erreur synchronisation entreprises : ${info.error}`);
        });

        // 2. Real-Time Products Listener
        const prodCol = collection(db, 'products');
        unsubscribeProducts = onSnapshot(prodCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: Product[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as Product);
            });
            setProducts(mergeRemoteProductsWithLocal(list));
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'products'));

        // 3. Real-Time Sales Listener
        const salesCol = collection(db, 'sales');
        unsubscribeSales = onSnapshot(salesCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: Sale[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as Sale);
            });
            setSales(list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'sales'));

        // 4. Real-Time Customers Listener
        const custCol = collection(db, 'customers');
        unsubscribeCustomers = onSnapshot(custCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: Customer[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as Customer);
            });
            setCustomers(list);
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'customers'));

        // 5. Real-Time Customer Reimbursements Listener
        const custPayCol = collection(db, 'customer_payments');
        unsubscribeCustomerPayments = onSnapshot(custPayCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: CustomerPayment[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as CustomerPayment);
            });
            setCustomerPayments(list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'customer_payments'));

        // 6. Real-Time Stock Movements Listener
        const movCol = collection(db, 'stock_movements');
        unsubscribeStockMovements = onSnapshot(movCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: StockMovement[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as StockMovement);
            });
            setStockMovements(mergeRemoteStockMovementsWithLocal(list));
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'stock_movements'));

        // 7. Real-Time Expenses Listener
        const expCol = collection(db, 'expenses');
        unsubscribeExpenses = onSnapshot(expCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: Expense[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as Expense);
            });
            setExpenses(list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'expenses'));

        // 8. Real-Time Users Listener
        const usersCol = collection(db, 'users');
        unsubscribeUsers = onSnapshot(usersCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: AppUser[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as AppUser);
            });
            setAllUsers(list);
            setCurrentUser(prev => list.find(u => u.id === prev.id) || prev);
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'users'));

        // 9. Real-Time Cash Sessions Listener
        const cashCol = collection(db, 'cash_sessions');
        unsubscribeCashSessions = onSnapshot(cashCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: CashSession[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as CashSession);
            });
            setCashSessions(list.sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime()));
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'cash_sessions'));

        // 10. Real-Time Quotations Listener
        const quotCol = collection(db, 'quotations');
        unsubscribeQuotations = onSnapshot(quotCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: Quotation[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as Quotation);
            });
            setQuotations(list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'quotations'));

        // 11. Real-Time Invoices Listener
        const invCol = collection(db, 'invoices');
        unsubscribeInvoices = onSnapshot(invCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: Invoice[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as Invoice);
            });
            setInvoices(list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'invoices'));

        // 12. Real-Time Avoirs Listener
        const avCol = collection(db, 'avoirs');
        unsubscribeAvoirs = onSnapshot(avCol, (snapshot) => {
          if (!snapshot.empty) {
            const list: Avoir[] = [];
            snapshot.forEach(docSnap => {
              list.push({ id: docSnap.id, ...docSnap.data() } as Avoir);
            });
            setAvoirs(list.sort((a, b) => new Date(b.dateCreation).getTime() - new Date(a.dateCreation).getTime()));
          }
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'avoirs'));

        // 13. Real-Time Inventory Sessions Listener
        const invSessionCol = collection(db, 'inventory_sessions');
        unsubscribeInventorySessions = onSnapshot(invSessionCol, (snapshot) => {
          const list: InventorySession[] = [];
          snapshot.forEach(docSnap => {
            list.push({ id: docSnap.id, ...docSnap.data() } as InventorySession);
          });
          setInventorySessions(list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'inventory_sessions'));

        setLastSyncedAt(new Date());
        setIsSyncing(false);
      } catch (e) {
        console.warn('Initial Firestore sync error:', e);
        setIsSyncing(false);
      }
    };

    setupFirestoreSync();

    return () => {
      isDisposed = true;
      unsubscribeBusinesses?.();
      unsubscribeProducts?.();
      unsubscribeSales?.();
      unsubscribeCustomers?.();
      unsubscribeExpenses?.();
      unsubscribeUsers?.();
      unsubscribeStockMovements?.();
      unsubscribeCustomerPayments?.();
      unsubscribeCashSessions?.();
      unsubscribeQuotations?.();
      unsubscribeInvoices?.();
      unsubscribeAvoirs?.();
      unsubscribeInventorySessions?.();
    };
  }, [isOnline, firebaseAuthUid, processOfflineQueue, reconcileLocalBusinessesToCloud, markBusinessesConfirmedInCloud, mergeRemoteProductsWithLocal, mergeRemoteStockMovementsWithLocal]);

  // Manual / On-demand force sync helper (pushes local outbox & missing businesses, pulls fresh server snapshot)
  const forceSyncCloudData = useCallback(async () => {
    if (!navigator.onLine) {
      setCloudSyncError('Appareil hors-ligne : impossible de joindre Cloud Firestore.');
      return;
    }
    setIsSyncing(true);
    try {
      const fbUser = await ensureFirebaseAuth();
      if (!fbUser && !auth.currentUser) {
        const authErr = getLastFirebaseAuthError();
        setCloudSyncError(
          isAnonymousAuthDisabled()
            ? 'Authentification Cloud requise pour synchroniser : cliquez sur « Connexion Google Admin ».'
            : `Authentification Cloud requise${authErr ? ` (${authErr})` : ''}. Cliquez sur « Connexion Google Admin ».`
        );
        return;
      }

      // First process any pending offline queue
      await processOfflineQueue();

      // Check server state for businesses first and reconcile any un-synced local businesses
      const preBizSnap = await getDocsFromServer(collection(db, 'businesses')).catch(() =>
        getDocs(collection(db, 'businesses'))
      );
      const existingRemoteBizIds = new Set<string>();
      preBizSnap.forEach(d => existingRemoteBizIds.add(d.id));
      await reconcileLocalBusinessesToCloud(existingRemoteBizIds);

      const [
        bizSnap,
        prodSnap,
        salesSnap,
        custSnap,
        custPaySnap,
        movSnap,
        expSnap,
        usersSnap,
        cashSnap,
        quotSnap,
        invSnap,
        avSnap,
        invSessionSnap
      ] = await Promise.all([
        getDocsFromServer(collection(db, 'businesses')).catch(() => getDocs(collection(db, 'businesses'))),
        getDocs(collection(db, 'products')),
        getDocs(collection(db, 'sales')),
        getDocs(collection(db, 'customers')),
        getDocs(collection(db, 'customer_payments')),
        getDocs(collection(db, 'stock_movements')),
        getDocs(collection(db, 'expenses')),
        getDocsFromServer(collection(db, 'users')).catch(() => getDocs(collection(db, 'users'))),
        getDocs(collection(db, 'cash_sessions')),
        getDocs(collection(db, 'quotations')),
        getDocs(collection(db, 'invoices')),
        getDocs(collection(db, 'avoirs')),
        getDocs(collection(db, 'inventory_sessions')),
      ]);

      if (!bizSnap.empty) {
        const bList: Business[] = [];
        const remoteIds = new Set<string>();
        const deletedIds = new Set(readStoredIdList(DELETED_BUSINESSES_KEY));
        const confirmedIds = new Set(confirmedCloudBizIdsRef.current);

        bizSnap.forEach(d => {
          remoteIds.add(d.id);
          if (!deletedIds.has(d.id)) {
            bList.push({ id: d.id, ...d.data() } as Business);
          }
        });
        markBusinessesConfirmedInCloud(Array.from(remoteIds).filter((id) => !deletedIds.has(id)));

        const pendingBizCreates = offlineQueueRef.current
          .filter(m => m.collection === 'businesses' && m.action === 'set' && m.payload && !remoteIds.has(m.docId) && !deletedIds.has(m.docId))
          .map(m => m.payload as Business);
        const seenPending = new Set(pendingBizCreates.map(b => b.id));
        const unconfirmedLocal = allBusinessesRef.current.filter(
          (b) => !remoteIds.has(b.id) && !deletedIds.has(b.id) && !confirmedIds.has(b.id) && !seenPending.has(b.id)
        );
        const mergedBiz = [...bList, ...pendingBizCreates, ...unconfirmedLocal];
        if (mergedBiz.length > 0) {
          setAllBusinesses(mergedBiz);
          setBusiness(prev => mergedBiz.find(b => b.id === prev.id) || mergedBiz[0] || prev);
        }
      }

      if (!prodSnap.empty) {
        const pList: Product[] = [];
        prodSnap.forEach(d => pList.push({ id: d.id, ...d.data() } as Product));
        setProducts(mergeRemoteProductsWithLocal(pList));
      }

      if (!salesSnap.empty) {
        const sList: Sale[] = [];
        salesSnap.forEach(d => sList.push({ id: d.id, ...d.data() } as Sale));
        setSales(sList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      }

      if (!custSnap.empty) {
        const cList: Customer[] = [];
        custSnap.forEach(d => cList.push({ id: d.id, ...d.data() } as Customer));
        setCustomers(cList);
      }

      if (!custPaySnap.empty) {
        const cpList: CustomerPayment[] = [];
        custPaySnap.forEach(d => cpList.push({ id: d.id, ...d.data() } as CustomerPayment));
        setCustomerPayments(cpList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      }

      if (!movSnap.empty) {
        const smList: StockMovement[] = [];
        movSnap.forEach(d => smList.push({ id: d.id, ...d.data() } as StockMovement));
        setStockMovements(mergeRemoteStockMovementsWithLocal(smList));
      }

      if (!expSnap.empty) {
        const eList: Expense[] = [];
        expSnap.forEach(d => eList.push({ id: d.id, ...d.data() } as Expense));
        setExpenses(eList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      }

      if (!usersSnap.empty) {
        const uList: AppUser[] = [];
        usersSnap.forEach(d => uList.push({ id: d.id, ...d.data() } as AppUser));
        setAllUsers(uList);
        setCurrentUser(prev => uList.find(u => u.id === prev.id) || prev);
      }

      if (!cashSnap.empty) {
        const csList: CashSession[] = [];
        cashSnap.forEach(d => csList.push({ id: d.id, ...d.data() } as CashSession));
        setCashSessions(csList.sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime()));
      }

      if (!quotSnap.empty) {
        const qList: Quotation[] = [];
        quotSnap.forEach(d => qList.push({ id: d.id, ...d.data() } as Quotation));
        setQuotations(qList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      }

      if (!invSnap.empty) {
        const invList: Invoice[] = [];
        invSnap.forEach(d => invList.push({ id: d.id, ...d.data() } as Invoice));
        setInvoices(invList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      }

      if (!avSnap.empty) {
        const avList: Avoir[] = [];
        avSnap.forEach(d => avList.push({ id: d.id, ...d.data() } as Avoir));
        setAvoirs(avList.sort((a, b) => new Date(b.dateCreation).getTime() - new Date(a.dateCreation).getTime()));
      }

      if (!invSessionSnap.empty) {
        const isList: InventorySession[] = [];
        invSessionSnap.forEach(d => isList.push({ id: d.id, ...d.data() } as InventorySession));
        setInventorySessions(isList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      }

      setCloudSyncError(null);
      setLastSyncedAt(new Date());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCloudSyncError(`Échec de synchronisation Cloud : ${msg}`);
      console.warn('Manual cloud sync notice:', err);
    } finally {
      setIsSyncing(false);
    }
  }, [processOfflineQueue, reconcileLocalBusinessesToCloud, markBusinessesConfirmedInCloud, mergeRemoteProductsWithLocal, mergeRemoteStockMovementsWithLocal]);

  // Import & merge JSON backup across devices
  const importBackupData = useCallback(async (rawBackup: any): Promise<{ importedBusinesses: number; importedUsers: number }> => {
    const incomingBusinesses: Business[] = Array.isArray(rawBackup?.allBusinesses) ? rawBackup.allBusinesses : [];
    const incomingUsers: AppUser[] = Array.isArray(rawBackup?.allUsers) ? rawBackup.allUsers : [];

    if (incomingBusinesses.length === 0) {
      throw new Error('Le fichier ne contient aucune entreprise valide.');
    }

    const existingIds = new Set(allBusinessesRef.current.map(b => b.id));
    const newBusinesses = incomingBusinesses.filter(b => b && b.id && !existingIds.has(b.id));
    if (newBusinesses.length > 0) {
      setAllBusinesses(prev => [...prev, ...newBusinesses]);
    }

    const existingUserIds = new Set(allUsersRef.current.map(u => u.id));
    const newUsers = incomingUsers.filter(u => u && u.id && !existingUserIds.has(u.id));
    if (newUsers.length > 0) {
      setAllUsers(prev => [...prev, ...newUsers]);
    }

    const mergeById = <T extends { id: string }>(current: T[], incoming?: T[]): T[] => {
      if (!Array.isArray(incoming) || incoming.length === 0) return current;
      const seen = new Set(current.map(x => x.id));
      const additions = incoming.filter(x => x && x.id && !seen.has(x.id));
      return additions.length > 0 ? [...current, ...additions] : current;
    };

    setProducts(prev => mergeById(prev, rawBackup?.products));
    setSales(prev => mergeById(prev, rawBackup?.sales));
    setCustomers(prev => mergeById(prev, rawBackup?.customers));
    setExpenses(prev => mergeById(prev, rawBackup?.expenses));
    setStockMovements(prev => mergeById(prev, rawBackup?.stockMovements));

    // Clear deleted flags for re-imported businesses so they stay preserved and can sync to Cloud
    const deletedList = readStoredIdList(DELETED_BUSINESSES_KEY).filter(
      (id) => !incomingBusinesses.some((b) => b.id === id)
    );
    writeStoredIdList(DELETED_BUSINESSES_KEY, deletedList);

    if (auth.currentUser && navigator.onLine) {
      await reconcileLocalBusinessesToCloud(new Set()).catch(() => null);
    }

    return {
      importedBusinesses: newBusinesses.length,
      importedUsers: newUsers.length,
    };
  }, [reconcileLocalBusinessesToCloud]);

  const generateBusinessesTransferCode = useCallback((): string => {
    const payload = {
      v: 1,
      b: allBusinessesRef.current,
      u: allUsersRef.current,
    };
    return `BP-SYNC-${encodeSyncPayload(payload)}`;
  }, []);

  const generateBusinessesTransferLink = useCallback((): string => {
    const payload = {
      v: 1,
      b: allBusinessesRef.current,
      u: allUsersRef.current,
    };
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/?bizsync=${encodeSyncPayload(payload)}`;
  }, []);

  const importBusinessesTransferToken = useCallback(
    async (tokenOrUrl: string): Promise<{ importedBusinesses: number; importedUsers: number }> => {
      if (!tokenOrUrl || !tokenOrUrl.trim()) {
        throw new Error('Veuillez coller un lien ou un code de transfert BP-SYNC valide.');
      }
      let decoded: any;
      try {
        decoded = decodeSyncPayload(tokenOrUrl);
      } catch {
        throw new Error('Code ou lien de transfert invalide ou incomplet.');
      }
      const bList: Business[] = Array.isArray(decoded?.b)
        ? decoded.b
        : Array.isArray(decoded?.allBusinesses)
        ? decoded.allBusinesses
        : [];
      const uList: AppUser[] = Array.isArray(decoded?.u)
        ? decoded.u
        : Array.isArray(decoded?.allUsers)
        ? decoded.allUsers
        : [];

      if (bList.length === 0) {
        throw new Error('Aucune entreprise valide trouvée dans ce code de transfert.');
      }

      return importBackupData({ allBusinesses: bList, allUsers: uList });
    },
    [importBackupData]
  );

  // Auto-import businesses when opening a ?bizsync=... transfer link
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const syncToken = params.get('bizsync');
      if (!syncToken) return;
      const cleanUrl = window.location.pathname + window.location.hash;
      window.history.replaceState({}, '', cleanUrl || '/');

      importBusinessesTransferToken(syncToken)
        .then((res) => {
          setNotifications((prev) => [
            {
              id: `notif_bizsync_${Date.now()}`,
              title: 'Synchronisation directe réussie',
              message:
                res.importedBusinesses > 0
                  ? `${res.importedBusinesses} nouvelle(s) entreprise(s) et ${res.importedUsers} compte(s) ajoutés sur cet appareil.`
                  : 'Toutes les entreprises de ce lien sont déjà présentes sur cet appareil.',
              type: 'success',
              read: false,
              timestamp: new Date().toISOString(),
            },
            ...prev,
          ]);
        })
        .catch((err) => {
          console.warn('Automatic ?bizsync= import failed:', err);
        });
    } catch {
      // Ignore invalid query string
    }
  }, [importBusinessesTransferToken]);

  // Current Business scoped entities (Multi-tenancy isolation)
  const scopedProducts = useMemo(() => 
    products.filter(p => p.businessId === business.id),
    [products, business.id]
  );

  const scopedSales = useMemo(() => 
    sales.filter(s => s.businessId === business.id),
    [sales, business.id]
  );

  const scopedCustomers = useMemo(() => 
    customers.filter(c => c.businessId === business.id),
    [customers, business.id]
  );

  const scopedCustomerPayments = useMemo(() => 
    customerPayments.filter(cp => cp.businessId === business.id),
    [customerPayments, business.id]
  );

  const scopedExpenses = useMemo(() => 
    expenses.filter(e => e.businessId === business.id),
    [expenses, business.id]
  );

  const scopedStockMovements = useMemo(() => 
    stockMovements.filter(sm => sm.businessId === business.id),
    [stockMovements, business.id]
  );

  const scopedInventorySessions = useMemo(() =>
    inventorySessions
      .filter(s => s.businessId === business.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [inventorySessions, business.id]
  );

  const scopedUsers = useMemo(() => 
    allUsers.filter(u => u.businessId === business.id),
    [allUsers, business.id]
  );

  const scopedCashSessions = useMemo(() => 
    cashSessions.filter(cs => cs.businessId === business.id),
    [cashSessions, business.id]
  );

  const activeCashSession = useMemo(() => 
    scopedCashSessions.find(cs => cs.status === 'open') || null,
    [scopedCashSessions]
  );

  const scopedQuotations = useMemo(() => 
    quotations.filter(q => q.businessId === business.id),
    [quotations, business.id]
  );

  const scopedAvoirs = useMemo(() => 
    avoirs.filter(a => a.businessId === business.id || a.commerceId === business.id),
    [avoirs, business.id]
  );

  // Generate automated alerts for stock, expiry, and overdue debts
  useEffect(() => {
    const alerts: NotificationItem[] = [];
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];

    // Stock alerts & Expiry alerts
    scopedProducts.forEach(p => {
      if (!p.archived) {
        if (p.currentStock <= 0) {
          alerts.push({
            id: `notif_stock_zero_${p.id}`,
            title: p.isPopular ? `🔥 Alerte Rupture Produit Phare : ${p.name}` : `Rupture de Stock : ${p.name}`,
            message: p.isPopular
              ? `Le produit populaire ${p.name} est totalement épuisé (0 ${p.unit}) ! Réapprovisionnez immédiatement pour éviter les pertes de ventes.`
              : `Le stock est épuisé (0 ${p.unit}). Prévoyez un réapprovisionnement d'urgence.`,
            type: 'danger',
            timestamp: new Date().toISOString(),
            read: false,
            linkTab: 'stock',
          });
        } else if (p.currentStock <= p.alertThreshold) {
          alerts.push({
            id: `notif_stock_low_${p.id}`,
            title: p.isPopular ? `🔥 Produit Phare sous le Seuil : ${p.name}` : `Stock Faible : ${p.name}`,
            message: p.isPopular
              ? `Le produit populaire ${p.name} est tombé à ${p.currentStock} ${p.unit} (Seuil minimum : ${p.alertThreshold} ${p.unit}). Réapprovisionnez dès maintenant.`
              : `Il ne reste que ${p.currentStock} ${p.unit} (Seuil d'alerte: ${p.alertThreshold}).`,
            type: 'warning',
            timestamp: new Date().toISOString(),
            read: false,
            linkTab: 'stock',
          });
        }

        // Expiry date checking
        if (p.expiryDate) {
          const expDate = new Date(p.expiryDate);
          const diffDays = Math.ceil((expDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDays < 0) {
            alerts.push({
              id: `notif_exp_past_${p.id}`,
              title: `Produit Périmé : ${p.name}`,
              message: `Ce produit est périmé depuis le ${p.expiryDate}. Retirez-le immédiatement de la vente.`,
              type: 'danger',
              timestamp: new Date().toISOString(),
              read: false,
              linkTab: 'expiry',
            });
          } else if (diffDays <= 30) {
            alerts.push({
              id: `notif_exp_soon_${p.id}`,
              title: `Péremption Proche (${diffDays}j) : ${p.name}`,
              message: `DLC: ${p.expiryDate}. Appliquez une remise déstockage anti-gaspillage pour accélérer la vente.`,
              type: 'warning',
              timestamp: new Date().toISOString(),
              read: false,
              linkTab: 'expiry',
            });
          }
        }
      }
    });

    // Overdue credit alerts
    scopedCustomers.forEach(c => {
      if (c.totalDebt > 0 && c.dueDate && c.dueDate < todayStr) {
        alerts.push({
          id: `notif_debt_overdue_${c.id}`,
          title: `Échéance de crédit dépassée`,
          message: `${c.name} doit ${c.totalDebt.toLocaleString()} ${business.currency} (Échéance: ${c.dueDate}). Envoyer un rappel WhatsApp.`,
          type: 'danger',
          timestamp: new Date().toISOString(),
          read: false,
          linkTab: 'customers',
        });
      }
    });

    setNotifications(alerts);
  }, [scopedProducts, scopedCustomers, business.currency]);

  // Cart operations (update cartRef synchronously so compound voice sales + checkout see latest items immediately)
  const addToCart = (product: Product, quantity = 1) => {
    const prev = cartRef.current;
    const existing = prev.find(item => item.product.id === product.id);
    const effectivePrice = product.discountPrice || product.salePrice;
    const next = existing
      ? prev.map(item =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + quantity }
            : item
        )
      : [...prev, { product, quantity, unitPrice: effectivePrice, discount: 0 }];
    cartRef.current = next;
    setCart(next);
  };

  const updateCartQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(productId);
      return;
    }
    const next = cartRef.current.map(item =>
      item.product.id === productId ? { ...item, quantity } : item
    );
    cartRef.current = next;
    setCart(next);
  };

  const updateCartItemDiscount = (productId: string, discount: number) => {
    const next = cartRef.current.map(item =>
      item.product.id === productId ? { ...item, discount: Math.max(0, discount) } : item
    );
    cartRef.current = next;
    setCart(next);
  };

  const updateCartItemPriceType = (productId: string, priceType: 'retail' | 'wholesale' | 'semi-wholesale') => {
    const next = cartRef.current.map(item => {
      if (item.product.id === productId) {
        let newPrice = item.product.salePrice;
        if (priceType === 'wholesale' && item.product.wholesalePrice) {
          newPrice = item.product.wholesalePrice;
        } else if (priceType === 'semi-wholesale' && item.product.semiWholesalePrice) {
          newPrice = item.product.semiWholesalePrice;
        }
        return { ...item, priceType, unitPrice: newPrice };
      }
      return item;
    });
    cartRef.current = next;
    setCart(next);
  };

  const removeFromCart = (productId: string) => {
    const next = cartRef.current.filter(item => item.product.id !== productId);
    cartRef.current = next;
    setCart(next);
  };

  const clearCart = () => {
    cartRef.current = [];
    setCart([]);
  };

  // Complete a sale (multi-device synced with loyalty, stock decrement, & cash register updates)
  const completeSale = async (
    paymentMethod: PaymentMethod,
    customerId?: string,
    customerName?: string,
    overallDiscount = 0,
    splitDetails?: { cash?: number; orangeMoney?: number; moovMoney?: number; waveCoris?: number; credit?: number; avoir?: number; },
    notes?: string,
    loyaltyPointsToRedeem = 0,
    avoirDetails?: {
      usedAvoirId?: string;
      usedAvoirNumero?: string;
      usedAvoirAmount?: number;
      generatedAvoirAmount?: number;
      generatedClientNom?: string;
      generatedClientTel?: string;
    },
    amountTendered?: number,
    changeReturned?: number
  ): Promise<Sale> => {
    if (isCompletingSaleRef.current) {
      throw new Error('Validation de vente déjà en cours...');
    }
    const activeCart = cartRef.current;
    if (activeCart.length === 0) {
      throw new Error('Le panier est vide');
    }

    isCompletingSaleRef.current = true;
    try {
      const saleItems = activeCart.map(item => {
        const itemSubtotal = (item.unitPrice * item.quantity) - (item.discount || 0);
        const itemCost = item.product.purchasePrice * item.quantity;
        return {
          productId: item.product.id,
          productName: item.product.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          purchasePrice: item.product.purchasePrice,
          subtotal: itemSubtotal,
          totalCost: itemCost,
        };
      });

    const subtotal = saleItems.reduce((acc, curr) => acc + curr.subtotal, 0);
    // Loyalty discount: 1 point = 100 FCFA discount (or 1:1 depending on points rule)
    const loyaltyDiscountValue = Math.min(subtotal, loyaltyPointsToRedeem * 100);
    const totalDiscountCombined = overallDiscount + loyaltyDiscountValue;
    const total = Math.max(0, subtotal - totalDiscountCombined);
    const totalCost = saleItems.reduce((acc, curr) => acc + curr.totalCost, 0);
    const profit = total - totalCost;

    // Calculate loyalty points earned: 1 point per 1,000 FCFA spent
    const pointsEarned = Math.floor(total / 1000);

    const receiptNumber = `BZ-${new Date().getFullYear()}-${String(scopedSales.length + 1).padStart(3, '0')}`;
    const saleId = `sale_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const nowIso = new Date().toISOString();

    // Check if an avoir was used for payment
    let usedAvoirObj: Avoir | undefined;
    if (avoirDetails?.usedAvoirId || avoirDetails?.usedAvoirNumero) {
      usedAvoirObj = avoirs.find(a => 
        (a.id === avoirDetails.usedAvoirId) || 
        (avoirDetails.usedAvoirNumero && a.numero.toUpperCase() === avoirDetails.usedAvoirNumero.trim().toUpperCase())
      );
    }

    // Check if an avoir needs to be generated (monnaie rendue sous forme d'avoir)
    let generatedAvoir: Avoir | undefined;
    if (avoirDetails?.generatedAvoirAmount && avoirDetails.generatedAvoirAmount > 0) {
      let maxSeq = 0;
      avoirs.forEach(a => {
        const match = a.numero?.match(/AV-(\d+)/i);
        if (match) {
          const val = parseInt(match[1], 10);
          if (!isNaN(val) && val > maxSeq) maxSeq = val;
        }
      });
      const nextSeq = maxSeq + 1;
      const genNum = `AV-${String(nextSeq).padStart(4, '0')}`;
      const genId = `av_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;

      generatedAvoir = {
        id: genId,
        numero: genNum,
        commerceId: business.id,
        businessId: business.id,
        venteId: saleId,
        venteReceiptNumber: receiptNumber,
        clientNom: avoirDetails.generatedClientNom || customerName || (customerId ? customers.find(c => c.id === customerId)?.name : '') || undefined,
        clientTel: avoirDetails.generatedClientTel || undefined,
        montant: Math.round(avoirDetails.generatedAvoirAmount),
        dateCreation: nowIso,
        statut: 'actif',
        caissierId: currentUser.id,
        caissierNom: currentUser.name,
      };
    }

    const newSale: Sale = {
      id: saleId,
      businessId: business.id,
      receiptNumber,
      sellerId: currentUser.id,
      sellerName: currentUser.name,
      customerId,
      customerName: customerName || (customerId ? customers.find(c => c.id === customerId)?.name : 'Client Comptoir'),
      items: saleItems,
      subtotal,
      discount: totalDiscountCombined,
      total,
      totalCost,
      profit,
      paymentMethod,
      paymentBreakdown: splitDetails,
      loyaltyPointsUsed: loyaltyPointsToRedeem,
      loyaltyDiscount: loyaltyDiscountValue,
      loyaltyPointsEarned: pointsEarned,
      amountTendered: amountTendered !== undefined ? amountTendered : (paymentMethod === 'cash' ? total : undefined),
      changeReturned: changeReturned !== undefined ? changeReturned : (amountTendered !== undefined && amountTendered > total ? amountTendered - total : 0),
      notes,
      createdAt: nowIso,
      avoirUsedId: usedAvoirObj ? usedAvoirObj.id : avoirDetails?.usedAvoirId,
      avoirUsedNumero: usedAvoirObj ? usedAvoirObj.numero : avoirDetails?.usedAvoirNumero,
      avoirUsedAmount: avoirDetails?.usedAvoirAmount,
      avoirGeneratedId: generatedAvoir ? generatedAvoir.id : undefined,
      avoirGeneratedNumero: generatedAvoir ? generatedAvoir.numero : undefined,
      avoirGeneratedAmount: generatedAvoir ? generatedAvoir.montant : undefined,
    };

    // Update local sales optimistically
    setSales(prev => [newSale, ...prev]);

    // Update used avoir optimistically
    if (usedAvoirObj) {
      const updatedUsed: Avoir = {
        ...usedAvoirObj,
        statut: 'utilise',
        venteUtilisationId: saleId,
        venteUtilisationReceiptNumber: receiptNumber,
        dateUtilisation: nowIso,
      };
      setAvoirs(prev => prev.map(a => a.id === usedAvoirObj!.id ? updatedUsed : a));
    }

    // Insert newly generated avoir optimistically
    if (generatedAvoir) {
      setAvoirs(prev => [generatedAvoir!, ...prev]);
    }

    // 1. Decrement products stock & record stock movements using fresh productsRef.current
    const updatedProducts = [...productsRef.current];
    const newMovements: StockMovement[] = [];

    saleItems.forEach(item => {
      const prodIndex = updatedProducts.findIndex(p => p.id === item.productId);
      if (prodIndex >= 0) {
        const p = updatedProducts[prodIndex];
        const prevStock = p.currentStock;
        const nextStock = prevStock - item.quantity;
        updatedProducts[prodIndex] = { ...p, currentStock: nextStock };

        newMovements.push({
          id: `mov_${Date.now()}_${item.productId}`,
          businessId: business.id,
          productId: item.productId,
          productName: item.productName,
          type: 'sale',
          quantity: -item.quantity,
          previousStock: prevStock,
          newStock: nextStock,
          reason: `Vente Ticket #${receiptNumber}`,
          userId: currentUser.id,
          userName: currentUser.name,
          createdAt: nowIso,
        });
      }
    });

    setProducts(updatedProducts);
    setStockMovements(prev => [...newMovements, ...prev]);

    // 2. If credit sale, increase customer's totalDebt & update loyalty points
    let customerCreditIncrement = 0;
    if ((paymentMethod === 'credit' || (splitDetails && (splitDetails.credit || 0) > 0)) && customerId) {
      customerCreditIncrement = paymentMethod === 'credit' ? total : (splitDetails?.credit || 0);
    }

    if (customerId) {
      const targetCustomer = customers.find(c => c.id === customerId);
      if (targetCustomer) {
        const currentPoints = targetCustomer.loyaltyPoints || 0;
        const nextPoints = Math.max(0, currentPoints - loyaltyPointsToRedeem + pointsEarned);
        const nextTotalSpent = (targetCustomer.totalSpent || 0) + total;
        
        let loyaltyTier: Customer['loyaltyTier'] = 'Bronze';
        if (nextTotalSpent >= 500000) loyaltyTier = 'VIP';
        else if (nextTotalSpent >= 250000) loyaltyTier = 'Gold';
        else if (nextTotalSpent >= 100000) loyaltyTier = 'Silver';

        const updatedCustomer: Customer = {
          ...targetCustomer,
          totalDebt: targetCustomer.totalDebt + customerCreditIncrement,
          loyaltyPoints: nextPoints,
          totalSpent: nextTotalSpent,
          loyaltyTier,
        };

        setCustomers(prev => prev.map(c => c.id === customerId ? updatedCustomer : c));
        // Non-blocking sync
        syncMutation('customers', customerId, 'update', {
          totalDebt: updatedCustomer.totalDebt,
          loyaltyPoints: updatedCustomer.loyaltyPoints,
          totalSpent: updatedCustomer.totalSpent,
          loyaltyTier: updatedCustomer.loyaltyTier,
        }, `Fidélité client ${updatedCustomer.name}`);
      }
    }

    // 3. Update active cash session if open
    if (activeCashSession) {
      const cashAmount = paymentMethod === 'cash' ? total : (splitDetails?.cash || 0);
      const omAmount = paymentMethod === 'orange_money' ? total : (splitDetails?.orangeMoney || 0);
      const moovAmount = paymentMethod === 'moov_money' ? total : (splitDetails?.moovMoney || 0);
      const waveAmount = paymentMethod === 'wave_coris' ? total : (splitDetails?.waveCoris || 0);
      const creditAmount = paymentMethod === 'credit' ? total : (splitDetails?.credit || 0);

      const updatedSession: CashSession = {
        ...activeCashSession,
        totalCashSales: activeCashSession.totalCashSales + cashAmount,
        totalOrangeMoneySales: activeCashSession.totalOrangeMoneySales + omAmount,
        totalMoovMoneySales: activeCashSession.totalMoovMoneySales + moovAmount,
        totalWaveSales: activeCashSession.totalWaveSales + waveAmount,
        totalCreditSales: activeCashSession.totalCreditSales + creditAmount,
        expectedCashInDrawer: activeCashSession.expectedCashInDrawer + cashAmount,
      };

      setCashSessions(prev => prev.map(cs => cs.id === activeCashSession.id ? updatedSession : cs));
      // Non-blocking sync
      syncMutation('cash_sessions', activeCashSession.id, 'update', updatedSession, 'Encaissement vente');
    }

    // 4. Clear cart immediately
    clearCart();

    // 5. Blazing-Fast Asynchronous Cloud Firestore Sync (Non-blocking parallel batch)
    // Run in background so the receipt modal pops up in <30ms with zero lag
    (async () => {
      const syncTasks: Promise<any>[] = [
        syncMutation('sales', saleId, 'set', newSale, `Vente Ticket #${receiptNumber}`)
      ];

      for (const p of updatedProducts) {
        const itemInSale = saleItems.find(si => si.productId === p.id);
        if (itemInSale) {
          syncTasks.push(
            syncMutation('products', p.id, 'update', { currentStock: p.currentStock }, `Stock ${p.name}`)
          );
        }
      }

      for (const mov of newMovements) {
        syncTasks.push(
          syncMutation('stock_movements', mov.id, 'set', mov, `Mouvement stock ${mov.productName}`)
        );
      }

      if (usedAvoirObj) {
        syncTasks.push(
          syncMutation('avoirs', usedAvoirObj.id, 'update', {
            statut: 'utilise',
            venteUtilisationId: saleId,
            venteUtilisationReceiptNumber: receiptNumber,
            dateUtilisation: nowIso,
          }, `Utilisation Avoir ${usedAvoirObj.numero}`)
        );
      }

      if (generatedAvoir) {
        syncTasks.push(
          syncMutation('avoirs', generatedAvoir.id, 'set', generatedAvoir, `Génération Avoir ${generatedAvoir.numero}`)
        );
      }

      await Promise.allSettled(syncTasks);
    })().catch(err => console.warn('[Fast Sale Sync Notice]:', err));

      return newSale;
    } finally {
      isCompletingSaleRef.current = false;
    }
  };

  // Complete a 1-click Express Direct Sale for a popular product without disturbing existing cart
  const completeDirectSale = async (
    product: Product,
    quantity = 1,
    paymentMethod: PaymentMethod = 'cash',
    customerName = 'Client Comptoir'
  ): Promise<Sale> => {
    if (quantity <= 0) {
      throw new Error('La quantité doit être supérieure à zéro');
    }
    if (product.currentStock < quantity) {
      throw new Error(`Stock insuffisant pour ${product.name} (Disponible : ${product.currentStock} ${product.unit})`);
    }

    const itemSubtotal = product.salePrice * quantity;
    const itemCost = product.purchasePrice * quantity;
    const profit = itemSubtotal - itemCost;
    const pointsEarned = Math.floor(itemSubtotal / 1000);

    const receiptNumber = `BZ-${new Date().getFullYear()}-${String(scopedSales.length + 1).padStart(3, '0')}`;
    const saleId = `sale_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const nowIso = new Date().toISOString();

    const saleItem = {
      productId: product.id,
      productName: product.name,
      quantity,
      unitPrice: product.salePrice,
      purchasePrice: product.purchasePrice,
      subtotal: itemSubtotal,
      totalCost: itemCost,
      unit: product.unit
    };

    const newSale: Sale = {
      id: saleId,
      businessId: business.id,
      receiptNumber,
      sellerId: currentUser.id,
      sellerName: currentUser.name,
      customerName,
      items: [saleItem],
      subtotal: itemSubtotal,
      discount: 0,
      total: itemSubtotal,
      totalCost: itemCost,
      profit,
      paymentMethod,
      loyaltyPointsEarned: pointsEarned,
      amountTendered: paymentMethod === 'cash' ? itemSubtotal : undefined,
      changeReturned: 0,
      notes: `Vente Express ⚡ (${product.isPopular ? 'Produit Phare' : '1 Clic'})`,
      createdAt: nowIso,
    };

    // Update local sales optimistically
    setSales(prev => [newSale, ...prev]);

    // 1. Decrement product stock & record stock movement
    const prevStock = product.currentStock;
    const nextStock = prevStock - quantity;

    setProducts(prev =>
      prev.map(p => (p.id === product.id ? { ...p, currentStock: nextStock } : p))
    );

    const newMovement: StockMovement = {
      id: `mov_${Date.now()}_${product.id}`,
      businessId: business.id,
      productId: product.id,
      productName: product.name,
      type: 'sale',
      quantity: -quantity,
      previousStock: prevStock,
      newStock: nextStock,
      reason: `Vente Express Ticket #${receiptNumber}`,
      userId: currentUser.id,
      userName: currentUser.name,
      createdAt: nowIso,
    };

    setStockMovements(prev => [newMovement, ...prev]);

    // 2. Update active cash session if open
    if (activeCashSession) {
      const cashAmount = paymentMethod === 'cash' ? itemSubtotal : 0;
      const omAmount = paymentMethod === 'orange_money' ? itemSubtotal : 0;
      const moovAmount = paymentMethod === 'moov_money' ? itemSubtotal : 0;
      const waveAmount = paymentMethod === 'wave_coris' ? itemSubtotal : 0;

      const updatedSession: CashSession = {
        ...activeCashSession,
        totalCashSales: activeCashSession.totalCashSales + cashAmount,
        totalOrangeMoneySales: activeCashSession.totalOrangeMoneySales + omAmount,
        totalMoovMoneySales: activeCashSession.totalMoovMoneySales + moovAmount,
        totalWaveSales: activeCashSession.totalWaveSales + waveAmount,
        expectedCashInDrawer: activeCashSession.expectedCashInDrawer + cashAmount,
      };

      setCashSessions(prev => prev.map(cs => cs.id === activeCashSession.id ? updatedSession : cs));
      syncMutation('cash_sessions', activeCashSession.id, 'update', updatedSession, 'Encaissement Vente Express');
    }

    // 3. Asynchronous Cloud Firestore Sync (non-blocking)
    (async () => {
      const syncTasks: Promise<any>[] = [
        syncMutation('sales', saleId, 'set', newSale, `Vente Express #${receiptNumber}`),
        syncMutation('products', product.id, 'update', { currentStock: nextStock }, `Stock ${product.name}`),
        syncMutation('stock_movements', newMovement.id, 'set', newMovement, `Mouvement ${product.name}`)
      ];
      await Promise.allSettled(syncTasks);
    })().catch(err => console.warn('[Fast Express Sale Sync Notice]:', err));

    return newSale;
  };

  // Cancel an existing sale with justification, restoring stock and adjusting accounts
  const cancelSale = async (saleId: string, reason: string): Promise<void> => {
    const trimmedReason = reason?.trim();
    if (!trimmedReason) {
      throw new Error("Une justification ou un motif d'annulation est obligatoire.");
    }

    const targetSale = sales.find(s => s.id === saleId);
    if (!targetSale) {
      throw new Error("Vente introuvable.");
    }

    if (targetSale.status === 'cancelled') {
      throw new Error("Cette vente a déjà été annulée.");
    }

    const nowIso = new Date().toISOString();

    // 1. Update sale record with cancellation details
    const updatedSale: Sale = {
      ...targetSale,
      status: 'cancelled',
      cancelledAt: nowIso,
      cancelledBy: currentUser.id,
      cancelledByName: currentUser.name,
      cancellationReason: trimmedReason,
    };

    setSales(prev => prev.map(s => s.id === saleId ? updatedSale : s));

    // 2. Re-increment product stocks and record reverse stock movements
    const updatedProducts = [...products];
    const newMovements: StockMovement[] = [];

    targetSale.items.forEach(item => {
      const prodIndex = updatedProducts.findIndex(p => p.id === item.productId);
      if (prodIndex >= 0) {
        const p = updatedProducts[prodIndex];
        const prevStock = p.currentStock;
        const nextStock = prevStock + item.quantity;
        updatedProducts[prodIndex] = { ...p, currentStock: nextStock };

        newMovements.push({
          id: `mov_cancel_${Date.now()}_${item.productId}`,
          businessId: business.id,
          productId: item.productId,
          productName: item.productName,
          type: 'return_customer',
          quantity: item.quantity,
          previousStock: prevStock,
          newStock: nextStock,
          reason: `Annulation Vente Ticket #${targetSale.receiptNumber} (${trimmedReason})`,
          userId: currentUser.id,
          userName: currentUser.name,
          createdAt: nowIso,
        });
      }
    });

    setProducts(updatedProducts);
    setStockMovements(prev => [...newMovements, ...prev]);

    // 3. Reverse customer credit / debt and loyalty if applicable
    if (targetSale.customerId) {
      const targetCustomer = customers.find(c => c.id === targetSale.customerId);
      if (targetCustomer) {
        let creditDeduction = 0;
        if (targetSale.paymentMethod === 'credit') {
          creditDeduction = targetSale.total;
        } else if (targetSale.paymentBreakdown && (targetSale.paymentBreakdown.credit || 0) > 0) {
          creditDeduction = targetSale.paymentBreakdown.credit || 0;
        }

        const newDebt = Math.max(0, targetCustomer.totalDebt - creditDeduction);
        const newSpent = Math.max(0, (targetCustomer.totalSpent || 0) - targetSale.total);
        const newPoints = Math.max(
          0,
          (targetCustomer.loyaltyPoints || 0) - (targetSale.loyaltyPointsEarned || 0) + (targetSale.loyaltyPointsUsed || 0)
        );

        let loyaltyTier: Customer['loyaltyTier'] = 'Bronze';
        if (newSpent >= 500000) loyaltyTier = 'VIP';
        else if (newSpent >= 250000) loyaltyTier = 'Gold';
        else if (newSpent >= 100000) loyaltyTier = 'Silver';

        const updatedCustomer: Customer = {
          ...targetCustomer,
          totalDebt: newDebt,
          totalSpent: newSpent,
          loyaltyPoints: newPoints,
          loyaltyTier,
        };

        setCustomers(prev => prev.map(c => c.id === targetSale.customerId ? updatedCustomer : c));

        syncMutation('customers', targetSale.customerId, 'update', {
          totalDebt: newDebt,
          totalSpent: newSpent,
          loyaltyPoints: newPoints,
          loyaltyTier,
        }, `Annulation vente client ${targetCustomer.name}`);
      }
    }

    // 4. Reverse active cash session amounts if open
    if (activeCashSession) {
      const cashAmount = targetSale.paymentMethod === 'cash' ? targetSale.total : (targetSale.paymentBreakdown?.cash || 0);
      const omAmount = targetSale.paymentMethod === 'orange_money' ? targetSale.total : (targetSale.paymentBreakdown?.orangeMoney || 0);
      const moovAmount = targetSale.paymentMethod === 'moov_money' ? targetSale.total : (targetSale.paymentBreakdown?.moovMoney || 0);
      const waveAmount = targetSale.paymentMethod === 'wave_coris' ? targetSale.total : (targetSale.paymentBreakdown?.waveCoris || 0);
      const creditAmount = targetSale.paymentMethod === 'credit' ? targetSale.total : (targetSale.paymentBreakdown?.credit || 0);

      const updatedSession: CashSession = {
        ...activeCashSession,
        totalCashSales: Math.max(0, activeCashSession.totalCashSales - cashAmount),
        totalOrangeMoneySales: Math.max(0, activeCashSession.totalOrangeMoneySales - omAmount),
        totalMoovMoneySales: Math.max(0, activeCashSession.totalMoovMoneySales - moovAmount),
        totalWaveSales: Math.max(0, activeCashSession.totalWaveSales - waveAmount),
        totalCreditSales: Math.max(0, activeCashSession.totalCreditSales - creditAmount),
        expectedCashInDrawer: Math.max(0, activeCashSession.expectedCashInDrawer - cashAmount),
      };

      setCashSessions(prev => prev.map(cs => cs.id === activeCashSession.id ? updatedSession : cs));
      syncMutation('cash_sessions', activeCashSession.id, 'update', updatedSession, `Annulation Ticket #${targetSale.receiptNumber}`);
    }

    // 4b. Revert Avoirs if applicable
    let restoredUsedAvoir: Avoir | undefined;
    if (targetSale.avoirUsedId) {
      const uAvoir = avoirs.find(a => a.id === targetSale.avoirUsedId);
      if (uAvoir) {
        restoredUsedAvoir = {
          ...uAvoir,
          statut: 'actif',
          venteUtilisationId: undefined,
          venteUtilisationReceiptNumber: undefined,
          dateUtilisation: undefined,
        };
        setAvoirs(prev => prev.map(a => a.id === uAvoir.id ? restoredUsedAvoir! : a));
      }
    }

    let cancelledGenAvoir: Avoir | undefined;
    if (targetSale.avoirGeneratedId) {
      const gAvoir = avoirs.find(a => a.id === targetSale.avoirGeneratedId);
      if (gAvoir && gAvoir.statut === 'actif') {
        cancelledGenAvoir = {
          ...gAvoir,
          statut: 'rembourse',
          notes: `${gAvoir.notes ? gAvoir.notes + ' | ' : ''}Annulé suite à l'annulation de la vente #${targetSale.receiptNumber}`,
        };
        setAvoirs(prev => prev.map(a => a.id === gAvoir.id ? cancelledGenAvoir! : a));
      }
    }

    // 5. Asynchronously persist changes to Firestore
    (async () => {
      const syncTasks: Promise<any>[] = [
        syncMutation('sales', saleId, 'update', {
          status: 'cancelled',
          cancelledAt: nowIso,
          cancelledBy: currentUser.id,
          cancelledByName: currentUser.name,
          cancellationReason: trimmedReason,
        }, `Annulation Vente Ticket #${targetSale.receiptNumber}`)
      ];

      if (restoredUsedAvoir) {
        syncTasks.push(
          syncMutation('avoirs', restoredUsedAvoir.id, 'update', {
            statut: 'actif',
            venteUtilisationId: null,
            venteUtilisationReceiptNumber: null,
            dateUtilisation: null,
          }, `Rétablissement Avoir ${restoredUsedAvoir.numero}`)
        );
      }

      if (cancelledGenAvoir) {
        syncTasks.push(
          syncMutation('avoirs', cancelledGenAvoir.id, 'update', {
            statut: 'rembourse',
            notes: cancelledGenAvoir.notes,
          }, `Annulation Avoir généré ${cancelledGenAvoir.numero}`)
        );
      }

      for (const p of updatedProducts) {
        const itemInSale = targetSale.items.find(si => si.productId === p.id);
        if (itemInSale) {
          syncTasks.push(
            syncMutation('products', p.id, 'update', { currentStock: p.currentStock }, `Restock ${p.name}`)
          );
        }
      }

      for (const mov of newMovements) {
        syncTasks.push(
          syncMutation('stock_movements', mov.id, 'set', mov, `Retour stock ${mov.productName}`)
        );
      }

      await Promise.allSettled(syncTasks);
    })().catch(err => console.warn('[Fast Sale Cancellation Sync Notice]:', err));
  };

  // Add Product
  const addProduct = async (productData: Omit<Product, 'id' | 'businessId' | 'createdAt'>): Promise<Product> => {
    const id = `prod_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const nowIso = new Date().toISOString();
    const newProduct: Product = {
      ...productData,
      id,
      businessId: business.id,
      createdAt: nowIso,
    };

    setProducts(prev => [newProduct, ...prev]);

    let initMov: StockMovement | null = null;
    if (newProduct.currentStock > 0) {
      initMov = {
        id: `mov_${Date.now()}_init`,
        businessId: business.id,
        productId: id,
        productName: newProduct.name,
        type: 'in_purchase',
        quantity: newProduct.currentStock,
        previousStock: 0,
        newStock: newProduct.currentStock,
        reason: 'Stock initial à la création du produit',
        userId: currentUser.id,
        userName: currentUser.name,
        createdAt: nowIso,
      };
      setStockMovements(prev => [initMov!, ...prev]);
    }

    await syncMutation('products', id, 'set', newProduct, `Nouveau produit ${newProduct.name}`);
    if (initMov) {
      await syncMutation('stock_movements', initMov.id, 'set', initMov, `Stock initial ${newProduct.name}`);
    }

    return newProduct;
  };

  // Update Product
  const updateProduct = async (id: string, updates: Partial<Product>) => {
    setProducts(prev =>
      prev.map(p => (p.id === id ? { ...p, ...updates } : p))
    );

    await syncMutation('products', id, 'update', updates, `Modification produit ${id}`);
  };

  // Batch Update Products (e.g. 1-click batch barcode linking)
  const batchUpdateProducts = async (updatesList: { id: string; updates: Partial<Product> }[]) => {
    if (updatesList.length === 0) return;
    const updateMap = new Map<string, Partial<Product>>();
    updatesList.forEach(item => updateMap.set(item.id, item.updates));

    setProducts(prev =>
      prev.map(p => {
        const u = updateMap.get(p.id);
        return u ? { ...p, ...u } : p;
      })
    );

    for (const item of updatesList) {
      await syncMutation('products', item.id, 'update', item.updates, `Mise à jour en masse ${item.id}`);
    }
  };

  // Apply Expiry Discount (Anti-Gaspillage)
  const applyExpiryDiscount = async (productId: string, discountPercentage: number) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;

    const discountAmount = Math.round(product.salePrice * (discountPercentage / 100));
    const newDiscountPrice = Math.max(product.purchasePrice, product.salePrice - discountAmount);

    await updateProduct(productId, {
      discountPrice: newDiscountPrice
    });
  };

  // Declare Damaged / Expired Loss
  const declareDamagedLoss = async (productId: string, quantity: number, reason: string) => {
    await recordStockMovement(productId, 'damaged_loss', quantity, reason || 'Sortie perte / péremption');
  };

  // Archive Product
  const archiveProduct = async (id: string) => {
    await updateProduct(id, { archived: true });
  };

  // Record Stock Movement
  const recordStockMovement = async (
    productId: string,
    type: StockMovementType,
    quantity: number,
    reason: string,
    extraOptions?: {
      newPurchasePrice?: number;
      newExpiryDate?: string;
      batchNumber?: string;
      supplier?: string;
      recordAsExpense?: boolean;
    }
  ) => {
    const prod = productsRef.current.find(p => p.id === productId);
    if (!prod) return;

    const prevStock = prod.currentStock;
    let nextStock = prevStock;

    if (type === 'in_purchase' || type === 'return_customer') {
      nextStock = prevStock + quantity;
    } else if (type === 'out_manual' || type === 'damaged_loss' || type === 'expired_loss' || type === 'sale') {
      nextStock = Math.max(0, prevStock - quantity);
    } else if (type === 'inventory_adjustment') {
      nextStock = quantity;
    }

    const movementId = `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const nowIso = new Date().toISOString();

    const newMovement: StockMovement = {
      id: movementId,
      businessId: business.id,
      productId,
      productName: prod.name,
      type,
      quantity: nextStock - prevStock,
      previousStock: prevStock,
      newStock: nextStock,
      reason,
      userId: currentUser.id,
      userName: currentUser.name,
      createdAt: nowIso,
    };

    // Apply product updates (stock + optional price, expiry, lot, supplier)
    const productUpdates: Partial<Product> = { currentStock: nextStock };
    if (extraOptions?.newPurchasePrice !== undefined && extraOptions.newPurchasePrice > 0) {
      productUpdates.purchasePrice = extraOptions.newPurchasePrice;
    }
    if (extraOptions?.newExpiryDate !== undefined) {
      productUpdates.expiryDate = extraOptions.newExpiryDate || undefined;
    }
    if (extraOptions?.batchNumber !== undefined) {
      productUpdates.batchNumber = extraOptions.batchNumber || undefined;
    }
    if (extraOptions?.supplier !== undefined) {
      productUpdates.supplier = extraOptions.supplier || undefined;
    }

    // Commit local state and refs synchronously before awaiting cloud writes
    const nextProducts = productsRef.current.map(p =>
      p.id === productId ? { ...p, ...productUpdates } : p
    );
    productsRef.current = nextProducts;
    setProducts(nextProducts);

    const nextMovements = [newMovement, ...stockMovementsRef.current];
    stockMovementsRef.current = nextMovements;
    setStockMovements(nextMovements);

    const syncTasks: Promise<void>[] = [
      syncMutation('products', productId, 'update', productUpdates, `Modification produit ${productId}`),
      syncMutation('stock_movements', movementId, 'set', newMovement, `Mouvement stock ${prod.name}`),
    ];

    // If requested and loss occurred, record as financial loss in expenses
    if (extraOptions?.recordAsExpense && (type === 'damaged_loss' || type === 'expired_loss')) {
      const lostQty = Math.max(0, prevStock - nextStock);
      const lossCost = lostQty * (prod.purchasePrice || 0);
      if (lossCost > 0) {
        syncTasks.push(
          addExpense({
            category: 'other',
            customCategory: type === 'damaged_loss' ? 'Perte Casse / Avarie' : 'Perte Péremption / DLC Dépassée',
            amount: lossCost,
            paymentMethod: 'cash',
            beneficiary: `Sortie stock : ${prod.name}`,
            notes: `Perte sur ${lostQty} ${prod.unit} (${reason}). Enregistré par ${currentUser.name}`
          }).then(() => undefined).catch((e) => {
            console.warn('Auto expense recording error on damaged/expired stock:', e);
          })
        );
      }
    }

    await Promise.all(syncTasks);
  };

  // Inventory Sessions (Real vs Virtual stock audits)
  const createInventorySession = async (params: {
    title: string;
    scope: InventoryScope;
    categoryFilter?: string;
    notes?: string;
  }): Promise<InventorySession> => {
    const activeBizProducts = productsRef.current.filter(
      p => p.businessId === business.id && !p.archived
    );

    const matchedProducts = activeBizProducts.filter(p => {
      if (params.scope === 'category' && params.categoryFilter) {
        return p.category === params.categoryFilter;
      }
      if (params.scope === 'popular') {
        return !!p.isPopular;
      }
      if (params.scope === 'low') {
        return p.currentStock <= p.alertThreshold;
      }
      return true;
    });

    if (matchedProducts.length === 0) {
      throw new Error('Aucun article actif ne correspond au périmètre sélectionné.');
    }

    const items: InventoryItemCount[] = matchedProducts
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
      .map(p => ({
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        barcode: p.barcode,
        category: p.category,
        unit: p.unit,
        purchasePrice: p.purchasePrice || 0,
        virtualStock: p.currentStock,
        realStock: null,
        discrepancy: null,
        discrepancyValue: null,
      }));

    const now = new Date();
    const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const sameDayCount = inventorySessionsRef.current.filter(
      s => s.businessId === business.id && s.reference.startsWith(`INV-${datePart}`)
    ).length;
    const reference = `INV-${datePart}-${String(sameDayCount + 1).padStart(2, '0')}`;
    const summary = computeInventorySummary(items);
    const nowIso = now.toISOString();

    const newSession: InventorySession = {
      id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      businessId: business.id,
      reference,
      title: params.title.trim() || `Inventaire du ${now.toLocaleDateString('fr-FR')}`,
      scope: params.scope,
      categoryFilter: params.scope === 'category' ? params.categoryFilter : undefined,
      status: 'in_progress',
      items,
      ...summary,
      notes: params.notes?.trim() || undefined,
      createdBy: currentUser.id,
      createdByName: currentUser.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextSessions = [newSession, ...inventorySessionsRef.current];
    inventorySessionsRef.current = nextSessions;
    setInventorySessions(nextSessions);

    await syncMutation('inventory_sessions', newSession.id, 'set', newSession, `Création inventaire ${newSession.reference}`);
    return newSession;
  };

  const saveInventorySessionDraft = async (
    sessionId: string,
    items: InventoryItemCount[],
    notes?: string
  ): Promise<void> => {
    const existing = inventorySessionsRef.current.find(s => s.id === sessionId);
    if (!existing || existing.status !== 'in_progress') return;

    const normalizedItems: InventoryItemCount[] = items.map(item => {
      const hasCount = item.realStock !== null && item.realStock !== undefined && !Number.isNaN(item.realStock);
      const disc = hasCount ? Number(item.realStock) - Number(item.virtualStock) : null;
      return {
        ...item,
        realStock: hasCount ? Number(item.realStock) : null,
        discrepancy: disc,
        discrepancyValue: disc !== null ? disc * Number(item.purchasePrice || 0) : null,
      };
    });

    const summary = computeInventorySummary(normalizedItems);
    const updatedSession: InventorySession = {
      ...existing,
      items: normalizedItems,
      ...summary,
      notes: notes !== undefined ? (notes.trim() || undefined) : existing.notes,
      updatedAt: new Date().toISOString(),
    };

    const nextSessions = inventorySessionsRef.current.map(s =>
      s.id === sessionId ? updatedSession : s
    );
    inventorySessionsRef.current = nextSessions;
    setInventorySessions(nextSessions);

    await syncMutation('inventory_sessions', sessionId, 'set', updatedSession, `Brouillon inventaire ${existing.reference}`);
  };

  const validateInventorySession = async (
    sessionId: string,
    items: InventoryItemCount[],
    options: {
      applyToStock: boolean;
      recordShortageAsExpense?: boolean;
      notes?: string;
    }
  ): Promise<InventorySession> => {
    if (validatingInventoryRef.current) {
      throw new Error('Validation déjà en cours...');
    }
    validatingInventoryRef.current = true;

    try {
      const existing = inventorySessionsRef.current.find(s => s.id === sessionId);
      if (!existing) throw new Error('Session d’inventaire introuvable.');
      if (existing.status !== 'in_progress') {
        throw new Error('Cet inventaire a déjà été clôturé.');
      }

      const nowIso = new Date().toISOString();
      const normalizedItems: InventoryItemCount[] = items.map(item => {
        const hasCount = item.realStock !== null && item.realStock !== undefined && !Number.isNaN(item.realStock);
        const disc = hasCount ? Number(item.realStock) - Number(item.virtualStock) : null;
        return {
          ...item,
          realStock: hasCount ? Math.max(0, Number(item.realStock)) : null,
          discrepancy: disc,
          discrepancyValue: disc !== null ? disc * Number(item.purchasePrice || 0) : null,
        };
      });

      const summary = computeInventorySummary(normalizedItems);
      if (summary.countedItems === 0) {
        throw new Error('Veuillez compter au moins un article avant de valider l’inventaire.');
      }

      const validatedSession: InventorySession = {
        ...existing,
        items: normalizedItems,
        ...summary,
        status: 'validated',
        adjustStockApplied: options.applyToStock,
        shortageExpenseRecorded: Boolean(options.recordShortageAsExpense && summary.totalShortageValue > 0),
        notes: options.notes !== undefined ? (options.notes.trim() || undefined) : existing.notes,
        updatedAt: nowIso,
        validatedBy: currentUser.id,
        validatedByName: currentUser.name,
        validatedAt: nowIso,
      };

      const syncTasks: Promise<void>[] = [];

      // Apply stock adjustments atomically in a single batch if requested
      if (options.applyToStock) {
        const prodUpdatesMap = new Map<string, number>();
        const newMovements: StockMovement[] = [];

        for (const item of normalizedItems) {
          if (item.realStock === null || item.realStock === undefined) continue;
          const liveProd = productsRef.current.find(p => p.id === item.productId);
          if (!liveProd) continue;
          const targetStock = Math.max(0, Number(item.realStock));
          if (targetStock === liveProd.currentStock) continue;

          prodUpdatesMap.set(liveProd.id, targetStock);
          const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${newMovements.length}`;
          newMovements.push({
            id: movId,
            businessId: business.id,
            productId: liveProd.id,
            productName: liveProd.name,
            type: 'inventory_adjustment',
            quantity: targetStock - liveProd.currentStock,
            previousStock: liveProd.currentStock,
            newStock: targetStock,
            reason: `${existing.reference} — ${item.reason || 'Ajustement inventaire physique'}`,
            userId: currentUser.id,
            userName: currentUser.name,
            createdAt: nowIso,
          });
        }

        if (prodUpdatesMap.size > 0) {
          const nextProducts = productsRef.current.map(p =>
            prodUpdatesMap.has(p.id) ? { ...p, currentStock: prodUpdatesMap.get(p.id)! } : p
          );
          productsRef.current = nextProducts;
          setProducts(nextProducts);

          prodUpdatesMap.forEach((nextStock, prodId) => {
            syncTasks.push(
              syncMutation('products', prodId, 'update', { currentStock: nextStock }, `Ajustement inventaire ${existing.reference}`)
            );
          });
        }

        if (newMovements.length > 0) {
          const nextMovements = [...newMovements, ...stockMovementsRef.current];
          stockMovementsRef.current = nextMovements;
          setStockMovements(nextMovements);

          newMovements.forEach(mov => {
            syncTasks.push(
              syncMutation('stock_movements', mov.id, 'set', mov, `Inventaire ${existing.reference} — ${mov.productName}`)
            );
          });
        }
      }

      if (options.recordShortageAsExpense && summary.netDiscrepancyValue < 0) {
        const netLoss = Math.abs(summary.netDiscrepancyValue);
        syncTasks.push(
          addExpense({
            category: 'other',
            customCategory: 'Écart d’inventaire (Manquant net)',
            amount: netLoss,
            paymentMethod: 'cash',
            beneficiary: `Inventaire ${existing.reference}`,
            notes: `Manquants : ${summary.totalShortageUnits} u. (-${summary.totalShortageValue.toLocaleString('fr-FR')} ${business.currency}), Excédents : ${summary.totalSurplusUnits} u. (+${summary.totalSurplusValue.toLocaleString('fr-FR')} ${business.currency}). Validé par ${currentUser.name}`,
          }).then(() => undefined).catch(e => {
            console.warn('Auto expense error on inventory validation:', e);
          })
        );
      }

      const nextSessions = inventorySessionsRef.current.map(s =>
        s.id === sessionId ? validatedSession : s
      );
      inventorySessionsRef.current = nextSessions;
      setInventorySessions(nextSessions);

      syncTasks.push(
        syncMutation('inventory_sessions', sessionId, 'set', validatedSession, `Validation inventaire ${existing.reference}`)
      );

      await Promise.all(syncTasks);
      return validatedSession;
    } finally {
      validatingInventoryRef.current = false;
    }
  };

  const cancelInventorySession = async (sessionId: string, notes?: string): Promise<void> => {
    const existing = inventorySessionsRef.current.find(s => s.id === sessionId);
    if (!existing || existing.status !== 'in_progress') return;

    const cancelledSession: InventorySession = {
      ...existing,
      status: 'cancelled',
      notes: notes !== undefined ? (notes.trim() || undefined) : existing.notes,
      updatedAt: new Date().toISOString(),
    };

    const nextSessions = inventorySessionsRef.current.map(s =>
      s.id === sessionId ? cancelledSession : s
    );
    inventorySessionsRef.current = nextSessions;
    setInventorySessions(nextSessions);

    await syncMutation('inventory_sessions', sessionId, 'set', cancelledSession, `Annulation inventaire ${existing.reference}`);
  };

  // Customer Management
  const addCustomer = async (customerData: Omit<Customer, 'id' | 'businessId' | 'createdAt' | 'totalDebt'>): Promise<Customer> => {
    const id = `cust_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const nowIso = new Date().toISOString();
    const newCustomer: Customer = {
      ...customerData,
      id,
      businessId: business.id,
      totalDebt: 0,
      loyaltyPoints: 0,
      loyaltyTier: 'Bronze',
      totalSpent: 0,
      createdAt: nowIso,
    };

    setCustomers(prev => [newCustomer, ...prev]);
    await syncMutation('customers', id, 'set', newCustomer, `Nouveau client ${newCustomer.name}`);

    return newCustomer;
  };

  const updateCustomer = async (id: string, updates: Partial<Customer>) => {
    setCustomers(prev =>
      prev.map(c => (c.id === id ? { ...c, ...updates } : c))
    );

    await syncMutation('customers', id, 'update', updates, `Modification client ${id}`);
  };

  const addLoyaltyPoints = async (customerId: string, pointsEarned: number, spentAmount: number) => {
    const target = customers.find(c => c.id === customerId);
    if (!target) return;
    const nextPoints = (target.loyaltyPoints || 0) + pointsEarned;
    const nextSpent = (target.totalSpent || 0) + spentAmount;
    let loyaltyTier: Customer['loyaltyTier'] = 'Bronze';
    if (nextSpent >= 500000) loyaltyTier = 'VIP';
    else if (nextSpent >= 250000) loyaltyTier = 'Gold';
    else if (nextSpent >= 100000) loyaltyTier = 'Silver';

    await updateCustomer(customerId, {
      loyaltyPoints: nextPoints,
      totalSpent: nextSpent,
      loyaltyTier,
    });
  };

  // Record Customer Debt Payment
  const recordCustomerPayment = async (
    customerId: string,
    amount: number,
    paymentMethod: PaymentMethod,
    notes?: string
  ) => {
    const cust = customers.find(c => c.id === customerId);
    if (!cust) return;

    const paymentId = `pay_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const nowIso = new Date().toISOString();

    const newPayment: CustomerPayment = {
      id: paymentId,
      businessId: business.id,
      customerId,
      customerName: cust.name,
      amount,
      paymentMethod,
      recordedBy: currentUser.id,
      recordedByName: currentUser.name,
      notes,
      createdAt: nowIso,
    };

    const newDebt = Math.max(0, cust.totalDebt - amount);

    setCustomerPayments(prev => [newPayment, ...prev]);
    await updateCustomer(customerId, { totalDebt: newDebt });

    // If cash session open and payment in cash, update cash session
    if (activeCashSession && paymentMethod === 'cash') {
      const updatedSession: CashSession = {
        ...activeCashSession,
        totalCashIn: activeCashSession.totalCashIn + amount,
        expectedCashInDrawer: activeCashSession.expectedCashInDrawer + amount,
      };
      setCashSessions(prev => prev.map(cs => cs.id === activeCashSession.id ? updatedSession : cs));
      await syncMutation('cash_sessions', activeCashSession.id, 'update', updatedSession, 'Encaissement règlement');
    }

    await syncMutation('customer_payments', paymentId, 'set', newPayment, `Règlement client ${cust.name}`);
  };

  // Add Expense
  const addExpense = async (expenseData: {
    category: ExpenseCategory;
    customCategory?: string;
    amount: number;
    paymentMethod: PaymentMethod;
    beneficiary: string;
    notes?: string;
  }): Promise<Expense> => {
    const id = `exp_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const nowIso = new Date().toISOString();
    const newExp: Expense = {
      ...expenseData,
      id,
      businessId: business.id,
      recordedBy: currentUser.id,
      recordedByName: currentUser.name,
      createdAt: nowIso,
    };

    setExpenses(prev => [newExp, ...prev]);

    // If active cash session and paid in cash, record cash out
    if (activeCashSession && expenseData.paymentMethod === 'cash') {
      const updatedSession: CashSession = {
        ...activeCashSession,
        totalCashOut: activeCashSession.totalCashOut + expenseData.amount,
        expectedCashInDrawer: Math.max(0, activeCashSession.expectedCashInDrawer - expenseData.amount),
      };
      setCashSessions(prev => prev.map(cs => cs.id === activeCashSession.id ? updatedSession : cs));
      await syncMutation('cash_sessions', activeCashSession.id, 'update', updatedSession, 'Décaissement dépense');
    }

    await syncMutation('expenses', id, 'set', newExp, `Dépense ${newExp.beneficiary}`);

    return newExp;
  };

  // Cash Session Operations (Z-Report)
  const openCashSession = async (initialFloat: number, notes?: string): Promise<CashSession> => {
    const id = `cash_sess_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const nowIso = new Date().toISOString();

    const newSession: CashSession = {
      id,
      businessId: business.id,
      userId: currentUser.id,
      userName: currentUser.name,
      openedAt: nowIso,
      initialFloat,
      totalCashSales: 0,
      totalOrangeMoneySales: 0,
      totalMoovMoneySales: 0,
      totalWaveSales: 0,
      totalCreditSales: 0,
      totalCashIn: 0,
      totalCashOut: 0,
      expectedCashInDrawer: initialFloat,
      status: 'open',
      closingNotes: notes,
      createdAt: nowIso,
    };

    setCashSessions(prev => [newSession, ...prev]);
    await syncMutation('cash_sessions', id, 'set', newSession, `Ouverture session caisse`);

    return newSession;
  };

  const closeCashSession = async (actualCashCounted: number, notes?: string): Promise<CashSession> => {
    if (!activeCashSession) {
      throw new Error('Aucune session de caisse active.');
    }

    const nowIso = new Date().toISOString();
    const discrepancy = actualCashCounted - activeCashSession.expectedCashInDrawer;

    const closedSession: CashSession = {
      ...activeCashSession,
      closedAt: nowIso,
      actualCashCounted,
      discrepancy,
      status: 'closed',
      closingNotes: notes || activeCashSession.closingNotes,
    };

    setCashSessions(prev => prev.map(cs => cs.id === activeCashSession.id ? closedSession : cs));
    await syncMutation('cash_sessions', activeCashSession.id, 'update', closedSession, `Clôture session caisse`);

    return closedSession;
  };

  const recordCashMovement = useCallback(async (type: 'cash_in' | 'cash_out', amount: number, reason: string) => {
    if (!activeCashSession) {
      throw new Error('Veuillez d\'abord ouvrir une session de caisse.');
    }

    const updatedSession: CashSession = {
      ...activeCashSession,
      totalCashIn: type === 'cash_in' ? activeCashSession.totalCashIn + amount : activeCashSession.totalCashIn,
      totalCashOut: type === 'cash_out' ? activeCashSession.totalCashOut + amount : activeCashSession.totalCashOut,
      expectedCashInDrawer: type === 'cash_in'
        ? activeCashSession.expectedCashInDrawer + amount
        : Math.max(0, activeCashSession.expectedCashInDrawer - amount),
      closingNotes: activeCashSession.closingNotes 
        ? `${activeCashSession.closingNotes} | ${type === 'cash_in' ? '+Entrée' : '-Sortie'}: ${amount} FCFA (${reason})`
        : `${type === 'cash_in' ? '+Entrée' : '-Sortie'}: ${amount} FCFA (${reason})`,
    };

    setCashSessions(prev => prev.map(cs => cs.id === activeCashSession.id ? updatedSession : cs));
    await syncMutation('cash_sessions', activeCashSession.id, 'update', updatedSession, `Mouvement caisse ${type}`);
  }, [activeCashSession, syncMutation]);

  // Avoirs Module Methods
  const getAvoirByNumero = useCallback((rawNumero: string): Avoir | undefined => {
    if (!rawNumero) return undefined;
    const clean = rawNumero.trim().toUpperCase();
    return avoirs.find(a => 
      (a.businessId === business.id || a.commerceId === business.id) &&
      a.numero.toUpperCase() === clean
    );
  }, [avoirs, business.id]);

  const createAvoir = useCallback(async (params: {
    venteId: string;
    venteReceiptNumber?: string;
    montant: number;
    clientNom?: string;
    clientTel?: string;
    notes?: string;
  }): Promise<Avoir> => {
    let maxSeq = 0;
    avoirs.forEach(a => {
      const match = a.numero?.match(/AV-(\d+)/i);
      if (match) {
        const val = parseInt(match[1], 10);
        if (!isNaN(val) && val > maxSeq) maxSeq = val;
      }
    });
    const nextSeq = maxSeq + 1;
    const numero = `AV-${String(nextSeq).padStart(4, '0')}`;
    const nowIso = new Date().toISOString();
    const id = `av_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;

    const newAvoir: Avoir = {
      id,
      numero,
      commerceId: business.id,
      businessId: business.id,
      venteId: params.venteId,
      venteReceiptNumber: params.venteReceiptNumber,
      clientNom: params.clientNom?.trim() || undefined,
      clientTel: params.clientTel?.trim() || undefined,
      montant: Math.round(params.montant),
      dateCreation: nowIso,
      statut: 'actif',
      caissierId: currentUser.id,
      caissierNom: currentUser.name,
      notes: params.notes?.trim() || undefined
    };

    setAvoirs(prev => [newAvoir, ...prev]);

    await syncMutation(
      'avoirs',
      newAvoir.id,
      'set',
      newAvoir,
      `Création Avoir ${newAvoir.numero} (${newAvoir.montant} FCFA)`
    );

    return newAvoir;
  }, [avoirs, business.id, currentUser.id, currentUser.name, syncMutation]);

  const useAvoirOnSale = useCallback(async (
    avoirIdOrNumero: string,
    venteId: string,
    venteReceiptNumber?: string
  ): Promise<Avoir> => {
    const clean = avoirIdOrNumero.trim().toUpperCase();
    const target = avoirs.find(a => a.id === avoirIdOrNumero || a.numero.toUpperCase() === clean);
    if (!target) {
      throw new Error(`Avoir introuvable (${avoirIdOrNumero}).`);
    }
    if (target.statut !== 'actif') {
      throw new Error(`Cet avoir (${target.numero}) n'est plus actif (statut: ${target.statut}).`);
    }

    const nowIso = new Date().toISOString();
    const updated: Avoir = {
      ...target,
      statut: 'utilise',
      venteUtilisationId: venteId,
      venteUtilisationReceiptNumber: venteReceiptNumber,
      dateUtilisation: nowIso
    };

    setAvoirs(prev => prev.map(a => a.id === target.id ? updated : a));

    await syncMutation(
      'avoirs',
      target.id,
      'update',
      {
        statut: 'utilise',
        venteUtilisationId: venteId,
        venteUtilisationReceiptNumber: venteReceiptNumber,
        dateUtilisation: nowIso
      },
      `Utilisation Avoir ${target.numero}`
    );

    return updated;
  }, [avoirs, syncMutation]);

  const refundAvoirInCash = useCallback(async (
    avoirIdOrNumero: string,
    notes?: string
  ): Promise<Avoir> => {
    const clean = avoirIdOrNumero.trim().toUpperCase();
    const target = avoirs.find(a => a.id === avoirIdOrNumero || a.numero.toUpperCase() === clean);
    if (!target) {
      throw new Error(`Avoir introuvable (${avoirIdOrNumero}).`);
    }
    if (target.statut !== 'actif') {
      throw new Error(`Cet avoir (${target.numero}) ne peut pas être remboursé car son statut est "${target.statut}".`);
    }

    const nowIso = new Date().toISOString();
    const updated: Avoir = {
      ...target,
      statut: 'rembourse',
      dateRemboursement: nowIso,
      rembourseParId: currentUser.id,
      rembourseParNom: currentUser.name,
      notes: notes ? `${target.notes ? target.notes + ' | ' : ''}${notes}` : target.notes
    };

    setAvoirs(prev => prev.map(a => a.id === target.id ? updated : a));

    await syncMutation(
      'avoirs',
      target.id,
      'update',
      {
        statut: 'rembourse',
        dateRemboursement: nowIso,
        rembourseParId: currentUser.id,
        rembourseParNom: currentUser.name,
        notes: updated.notes
      },
      `Remboursement Avoir ${target.numero}`
    );

    // Auto cash out if session is open
    if (activeCashSession && activeCashSession.status === 'open') {
      try {
        await recordCashMovement(
          'cash_out',
          target.montant,
          `Remboursement Avoir ${target.numero} (${target.clientNom || 'Client'})`
        );
      } catch (err) {
        console.warn('Auto cash out on avoir refund:', err);
      }
    }

    return updated;
  }, [avoirs, currentUser.id, currentUser.name, activeCashSession, recordCashMovement, syncMutation]);

  // Quotation / Proforma Operations
  const addQuotation = async (
    quotationData: Omit<Quotation, 'id' | 'businessId' | 'quotationNumber' | 'createdBy' | 'createdByName' | 'createdAt'>
  ): Promise<Quotation> => {
    const id = `quot_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const nowIso = new Date().toISOString();
    const quotationNumber = `DEV-${business.name.slice(0, 3).toUpperCase()}-${new Date().getFullYear()}-${String(scopedQuotations.length + 1).padStart(2, '0')}`;

    const newQuotation: Quotation = {
      ...quotationData,
      id,
      businessId: business.id,
      quotationNumber,
      createdBy: currentUser.id,
      createdByName: currentUser.name,
      createdAt: nowIso,
    };

    setQuotations(prev => [newQuotation, ...prev]);
    await syncMutation('quotations', id, 'set', newQuotation, `Nouveau devis #${quotationNumber}`);

    return newQuotation;
  };

  const updateQuotationStatus = async (id: string, status: Quotation['status']) => {
    setQuotations(prev => prev.map(q => q.id === id ? { ...q, status } : q));
    await syncMutation('quotations', id, 'update', { status }, `Statut devis ${id}`);
  };

  const deleteQuotation = async (id: string) => {
    setQuotations(prev => prev.filter(q => q.id !== id));
    await syncMutation('quotations', id, 'delete', undefined, `Suppression devis ${id}`);
  };

  // INVOICES

  const addInvoice = async (
    invoiceData: Omit<Invoice, 'id' | 'businessId' | 'invoiceNumber' | 'createdBy' | 'createdByName' | 'createdAt'>
  ): Promise<Invoice> => {
    const id = `inv_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const nowIso = new Date().toISOString();
    const invoiceNumber = `FAC-${business.name.slice(0, 3).toUpperCase()}-${new Date().getFullYear()}-${String(invoices.filter(i => i.businessId === business.id).length + 1).padStart(2, '0')}`;

    const newInvoice: Invoice = {
      ...invoiceData,
      id,
      businessId: business.id,
      invoiceNumber,
      createdBy: currentUser.id,
      createdByName: currentUser.name,
      createdAt: nowIso,
    };

    setInvoices(prev => [newInvoice, ...prev]);
    await syncMutation('invoices', id, 'set', newInvoice, `Nouvelle facture #${invoiceNumber}`);

    return newInvoice;
  };

  const updateInvoiceStatus = async (id: string, status: Invoice['status'], amountPaid?: number) => {
    setInvoices(prev => prev.map(inv => {
      if (inv.id === id) {
        return { 
          ...inv, 
          status, 
          amountPaid: amountPaid !== undefined ? amountPaid : inv.amountPaid 
        };
      }
      return inv;
    }));

    const updates: any = { status };
    if (amountPaid !== undefined) {
      updates.amountPaid = amountPaid;
    }
    await syncMutation('invoices', id, 'update', updates, `Statut facture ${id}`);
  };

  const loadQuotationToCart = (quotation: Quotation) => {
    const itemsToLoad: CartItem[] = quotation.items.map(it => {
      const prod = products.find(p => p.id === it.productId) || {
        id: it.productId,
        businessId: business.id,
        name: it.productName,
        sku: 'DEV-ITEM',
        category: 'Général',
        unit: 'Pièce',
        purchasePrice: Math.round(it.unitPrice * 0.7),
        salePrice: it.unitPrice,
        currentStock: 99,
        alertThreshold: 5,
        archived: false,
        createdAt: new Date().toISOString(),
      };
      return {
        product: prod,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        discount: 0,
      };
    });

    setCart(itemsToLoad);
    setActiveTab('pos');
  };

  const convertQuotationToSale = async (quotationId: string, paymentMethod: PaymentMethod): Promise<Sale> => {
    const quotation = quotations.find(q => q.id === quotationId);
    if (!quotation) {
      throw new Error('Devis introuvable');
    }

    loadQuotationToCart(quotation);
    const sale = await completeSale(
      paymentMethod,
      quotation.customerId,
      quotation.customerName,
      quotation.discount,
      undefined,
      `Converti depuis Devis #${quotation.quotationNumber}`
    );

    await updateQuotationStatus(quotationId, 'converted');
    return sale;
  };

  const markNotificationAsRead = (id: string) => {
    setNotifications(prev =>
      prev.map(n => (n.id === id ? { ...n, read: true } : n))
    );
  };

  const clearAllNotifications = () => {
    setNotifications([]);
  };

  // Reset to sample Boutique Maëlys demo dataset
  const resetToDemoData = async () => {
    setAllBusinesses(initialBusinesses);
    setBusiness(initialBusinesses[0]);
    setIsBusinessAuthenticated(true);
    setAllUsers(initialUsers);
    setCurrentUser(initialUsers[0]);
    setProducts(initialProducts);
    setSales(initialSales);
    setCustomers(initialCustomers);
    setExpenses(initialExpenses);
    setStockMovements(initialStockMovements);
    setCashSessions(initialCashSessions);
    setQuotations(initialQuotations);
    setAvoirs(initialAvoirs);
    setCustomerPayments([]);
    setCart([]);
    localStorage.removeItem(LOCAL_STORAGE_KEY);

    try {
      const batch = writeBatch(db);
      initialBusinesses.forEach(b => batch.set(doc(db, 'businesses', b.id), sanitizeForFirestore(b)));
      initialUsers.forEach(u => batch.set(doc(db, 'users', u.id), sanitizeForFirestore(u)));
      initialProducts.forEach(p => batch.set(doc(db, 'products', p.id), sanitizeForFirestore(p)));
      initialCustomers.forEach(c => batch.set(doc(db, 'customers', c.id), sanitizeForFirestore(c)));
      initialExpenses.forEach(e => batch.set(doc(db, 'expenses', e.id), sanitizeForFirestore(e)));
      initialSales.forEach(s => batch.set(doc(db, 'sales', s.id), sanitizeForFirestore(s)));
      initialStockMovements.forEach(sm => batch.set(doc(db, 'stock_movements', sm.id), sanitizeForFirestore(sm)));
      initialCashSessions.forEach(cs => batch.set(doc(db, 'cash_sessions', cs.id), sanitizeForFirestore(cs)));
      initialQuotations.forEach(q => batch.set(doc(db, 'quotations', q.id), sanitizeForFirestore(q)));
      initialAvoirs.forEach(a => batch.set(doc(db, 'avoirs', a.id), sanitizeForFirestore(a)));
      await batch.commit();
    } catch (e) {
      console.warn('Reset demo batch error:', e);
    }
  };

  // Compute live Business Summary for current scoped business
  const summary: BusinessSummary = useMemo(() => {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    let todaySales = 0;
    let todaySalesCount = 0;
    let todayProfit = 0;
    let weekSales = 0;
    let monthSales = 0;
    let monthProfit = 0;
    let cancelledSalesCount = 0;
    let cancelledSalesAmount = 0;

    scopedSales.forEach(sale => {
      if (sale.status === 'cancelled') {
        cancelledSalesCount += 1;
        cancelledSalesAmount += (sale.total || 0);
        return;
      }

      const saleDate = getSafeDate(sale.createdAt);

      if (isToday(sale.createdAt)) {
        todaySales += (sale.total || 0);
        todaySalesCount += 1;
        todayProfit += (sale.profit || 0);
      }
      if (saleDate >= sevenDaysAgo) {
        weekSales += (sale.total || 0);
      }
      if (saleDate >= thirtyDaysAgo) {
        monthSales += (sale.total || 0);
        monthProfit += (sale.profit || 0);
      }
    });

    let todayExpenses = 0;
    let monthExpenses = 0;
    scopedExpenses.forEach(exp => {
      const expDateVal = exp.createdAt || (exp as any).date;
      const expDate = getSafeDate(expDateVal);
      if (isToday(expDateVal)) {
        todayExpenses += (exp.amount || 0);
      }
      if (expDate >= thirtyDaysAgo) {
        monthExpenses += (exp.amount || 0);
      }
    });

    const totalPendingDebts = scopedCustomers.reduce((acc, c) => acc + (c.totalDebt || 0), 0);
    const lowStockCount = scopedProducts.filter(p => !p.archived && p.currentStock > 0 && p.currentStock <= p.alertThreshold).length;
    const outOfStockCount = scopedProducts.filter(p => !p.archived && p.currentStock <= 0).length;

    const expiringProductsCount = scopedProducts.filter(p => {
      if (!p.expiryDate || p.archived) return false;
      const exp = new Date(p.expiryDate);
      const diff = (exp.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24);
      return diff <= 30;
    }).length;

    const totalAvoirsActifs = scopedAvoirs
      .filter(a => a.statut === 'actif')
      .reduce((sum, a) => sum + (a.montant || 0), 0);
    const countAvoirsActifs = scopedAvoirs.filter(a => a.statut === 'actif').length;

    return {
      todaySales,
      todaySalesCount,
      todayProfit: todayProfit - todayExpenses,
      todayExpenses,
      weekSales,
      monthSales,
      monthProfit: monthProfit - monthExpenses,
      monthExpenses,
      totalPendingDebts,
      lowStockCount,
      outOfStockCount,
      expiringProductsCount,
      cancelledSalesCount,
      cancelledSalesAmount,
      activeCashSession,
      totalAvoirsActifs,
      countAvoirsActifs,
    };
  }, [scopedSales, scopedExpenses, scopedCustomers, scopedProducts, activeCashSession, scopedAvoirs]);

  return (
    <AppContext.Provider
      value={{
        allBusinesses,
        business,
        isBusinessAuthenticated,
        isUserAuthenticated,
        authenticateBusiness,
        logoutBusiness,
        lockUserSession,
        loginUser,
        createBusiness,
        updateBusiness,
        deleteBusiness,
        regenerateAccessCode,
        switchBusiness,
        updateBusinessProfile,
        currentUser,
        allUsers: scopedUsers,
        switchUser,
        userToSwitchWithPin,
        setUserToSwitchWithPin,
        requestUserSwitch,
        addUser,
        updateUser,
        updateUserPin,
        toggleUserStatus,
        deleteUser,
        verifyUserPin,
        products: scopedProducts,
        sales: scopedSales,
        customers: scopedCustomers,
        customerPayments: scopedCustomerPayments,
        expenses: scopedExpenses,
        stockMovements: scopedStockMovements,
        inventorySessions: scopedInventorySessions,
        createInventorySession,
        saveInventorySessionDraft,
        validateInventorySession,
        cancelInventorySession,
        cashSessions: scopedCashSessions,
        activeCashSession,
        openCashSession,
        closeCashSession,
        recordCashMovement,
        quotations: scopedQuotations,
        addQuotation,
        updateQuotationStatus,
        deleteQuotation,
        convertQuotationToSale,
        loadQuotationToCart,
        invoices: invoices.filter(i => i.businessId === business.id),
        addInvoice,
        updateInvoiceStatus,
        avoirs: scopedAvoirs,
        createAvoir,
        useAvoirOnSale,
        refundAvoirInCash,
        getAvoirByNumero,
        applyExpiryDiscount,
        declareDamagedLoss,
        addLoyaltyPoints,
        notifications,
        cart,
        isOnline,
        isSyncing,
        lastSyncedAt,
        cloudSyncError,
        hasFirebaseSession: Boolean(firebaseAuthUid),
        firebaseAuthEmail,
        isFirebaseAnonymous,
        confirmedCloudBizIds,
        connectGoogleAdminSync,
        forceSyncCloudData,
        importBackupData,
        generateBusinessesTransferCode,
        generateBusinessesTransferLink,
        importBusinessesTransferToken,
        pendingSyncCount: offlineQueue.length,
        offlineQueue,
        processOfflineQueue,
        activeTab,
        setActiveTab,
        isMobileDrawerOpen,
        setIsMobileDrawerOpen,
        isPlatformAdminUnlocked,
        showAdminPinModal,
        setShowAdminPinModal,
        unlockPlatformAdmin,
        lockPlatformAdmin,
        handleLogoClick,
        addToCart,
        updateCartQuantity,
        updateCartItemDiscount,
        updateCartItemPriceType,
        removeFromCart,
        clearCart,
        completeSale,
        completeDirectSale,
        cancelSale,
        addProduct,
        updateProduct,
        batchUpdateProducts,
        archiveProduct,
        recordStockMovement,
        addCustomer,
        updateCustomer,
        recordCustomerPayment,
        addExpense,
        summary,
        markNotificationAsRead,
        clearAllNotifications,
        resetToDemoData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
