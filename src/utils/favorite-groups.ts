import type { FavoriteGroup } from '../types';

export const ALL_FAVORITES_LABEL = 'All favorites';
export const NO_GROUP_LABEL = 'No group';
export const MAX_GROUP_NAME_LENGTH = 40;

export function isFavoriteGroupName(name: string): boolean {
  const lower = name.toLowerCase();
  return name.length > 0 && name.length <= MAX_GROUP_NAME_LENGTH &&
    lower !== ALL_FAVORITES_LABEL.toLowerCase() && lower !== NO_GROUP_LABEL.toLowerCase();
}

export function getFavoriteGroup(groups: readonly FavoriteGroup[], id?: string): FavoriteGroup | undefined {
  return groups.find((group) => group.id === id);
}
