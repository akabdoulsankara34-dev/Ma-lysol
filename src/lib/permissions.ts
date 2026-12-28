import { AppUser, NavigationTab, UserPermissions } from '../types';

export function normalizeRole(role?: string): string {
  return String(role || '').trim().toLowerCase();
}

export function isOwnerRole(user?: AppUser | null): boolean {
  if (!user) return false;
  const r = normalizeRole(user.role);
  return r === 'owner' || r === 'admin' || r === 'propriétaire' || r === 'proprietaire';
}

export function isManagerOrOwner(user?: AppUser | null): boolean {
  if (!user) return false;
  const r = normalizeRole(user.role);
  return isOwnerRole(user) || r === 'manager' || r === 'gérant' || r === 'gerant';
}

export function isStockManagerOrAbove(user?: AppUser | null): boolean {
  if (!user) return false;
  const r = normalizeRole(user.role);
  return isManagerOrOwner(user) || r === 'stock_manager' || r === 'stock';
}

export function getDefaultPermissionsForRole(role?: string): Required<UserPermissions> {
  const r = normalizeRole(role);
  if (r === 'owner' || r === 'admin' || r === 'propriétaire' || r === 'proprietaire') {
    return {
      canAccessPos: true,
      canAccessStock: true,
      canAccessCustomers: true,
      canAccessExpenses: true,
      canAccessReports: true,
      canGiveDiscount: true,
      canManageUsers: true,
    };
  }
  if (r === 'manager' || r === 'gérant' || r === 'gerant') {
    return {
      canAccessPos: true,
      canAccessStock: true,
      canAccessCustomers: true,
      canAccessExpenses: true,
      canAccessReports: false,
      canGiveDiscount: true,
      canManageUsers: false,
    };
  }
  if (r === 'stock_manager' || r === 'stock') {
    return {
      canAccessPos: false,
      canAccessStock: true,
      canAccessCustomers: false,
      canAccessExpenses: false,
      canAccessReports: false,
      canGiveDiscount: false,
      canManageUsers: false,
    };
  }
  return {
    canAccessPos: true,
    canAccessStock: false,
    canAccessCustomers: true,
    canAccessExpenses: false,
    canAccessReports: false,
    canGiveDiscount: false,
    canManageUsers: false,
  };
}

export function getEffectivePermissions(user?: AppUser | null): Required<UserPermissions> {
  if (!user) {
    return {
      canAccessPos: false,
      canAccessStock: false,
      canAccessCustomers: false,
      canAccessExpenses: false,
      canAccessReports: false,
      canGiveDiscount: false,
      canManageUsers: false,
    };
  }

  if (isOwnerRole(user)) {
    return getDefaultPermissionsForRole('owner');
  }

  const defaults = getDefaultPermissionsForRole(user.role);
  const p = user.permissions || {};

  return {
    canAccessPos: p.canAccessPos ?? defaults.canAccessPos,
    canAccessStock: p.canAccessStock ?? defaults.canAccessStock,
    canAccessCustomers: p.canAccessCustomers ?? defaults.canAccessCustomers,
    canAccessExpenses: p.canAccessExpenses ?? defaults.canAccessExpenses,
    canAccessReports: false,
    canGiveDiscount: p.canGiveDiscount ?? defaults.canGiveDiscount,
    canManageUsers: false,
  };
}

export function canManageTeam(user?: AppUser | null): boolean {
  return isOwnerRole(user);
}

export function canAccessSettings(user?: AppUser | null): boolean {
  return isOwnerRole(user);
}

export function canAccessTab(
  user: AppUser | null | undefined,
  tab: NavigationTab,
  isPlatformAdminUnlocked = false
): boolean {
  if (tab === 'admin' || tab === 'daf_admin') {
    return isPlatformAdminUnlocked;
  }
  if (!user) return false;
  if (isOwnerRole(user)) return true;

  const perms = getEffectivePermissions(user);

  switch (tab) {
    case 'settings':
    case 'dashboard':
      return false;
    case 'expenses':
      return perms.canAccessExpenses;
    case 'stock':
    case 'expiry':
    case 'labels':
      return perms.canAccessStock;
    case 'pos':
    case 'customer_display':
    case 'cash_register':
    case 'proformas':
    case 'invoices':
    case 'avoirs':
      return perms.canAccessPos;
    case 'customers':
      return perms.canAccessCustomers;
    case 'products':
    case 'assistant':
    case 'how_to_use':
    case 'daf_home':
    case 'daf_presentation':
    case 'daf_support':
    case 'daf_feedback':
    case 'daf_profile':
    case 'daf_settings':
    case 'daf_about':
      return true;
    default:
      return false;
  }
}

export function getDefaultTabForUser(user?: AppUser | null): NavigationTab {
  if (!user) return 'products';
  if (isOwnerRole(user)) {
    return 'dashboard';
  }
  const perms = getEffectivePermissions(user);
  if (perms.canAccessPos) return 'pos';
  if (perms.canAccessStock) return 'stock';
  if (perms.canAccessCustomers) return 'customers';
  if (perms.canAccessExpenses) return 'expenses';
  return 'products';
}

export function getRoleLabel(role?: string): string {
  const r = normalizeRole(role);
  switch (r) {
    case 'owner':
    case 'propriétaire':
    case 'proprietaire':
      return 'Propriétaire';
    case 'admin':
      return 'Administrateur';
    case 'manager':
    case 'gérant':
    case 'gerant':
      return 'Gérant';
    case 'cashier':
      return 'Caissier';
    case 'stock_manager':
    case 'stock':
      return 'Stock';
    default:
      return role || 'Utilisateur';
  }
}
