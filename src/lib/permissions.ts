import { AppUser } from '../types';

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

export function canManageTeam(user?: AppUser | null): boolean {
  if (!user) return false;
  return isOwnerRole(user) || Boolean(user.permissions?.canManageUsers);
}

export function canAccessSettings(user?: AppUser | null): boolean {
  if (!user) return false;
  return isManagerOrOwner(user) || Boolean(user.permissions?.canManageUsers);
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
