import { useState, useCallback, useEffect, useRef } from 'react';
import type { MenuCategory } from '../types';
import { mergeMenuWithDefaults } from '../lib/merge-menu-defaults';
import { DB_KEYS } from '../lib/db';
import {
  isMenuCategoryArray,
  isNumberArray,
  persistWithBackup,
  readWithFallbackValidated,
} from '../lib/safe-storage';
import { ensureStorageReady } from '../lib/version-manager';

interface LoadedMenu {
  menuCategories: MenuCategory[];
  deletedItemIds: number[];
}

/**
 * Load menu: đọc bản MỚI NHẤT trong 3 lớp, kèm validate shape,
 * rồi merge với defaults. Nâng cấp dữ liệu luôn chạy trước qua ensureStorageReady.
 * Danh sách món đã xóa (deleted_menu_items) được đọc trước để merge
 * không hồi sinh món gốc người dùng đã xóa trong Quản Lý Menu.
 * Thiết bị cũ chưa có key này → coi như chưa xóa món nào.
 */
async function loadMenuFromDB(): Promise<LoadedMenu> {
  await ensureStorageReady();

  const deletedResult = await readWithFallbackValidated(
    DB_KEYS.DELETED_MENU_ITEMS,
    isNumberArray
  );
  const deletedItemIds = deletedResult?.value ?? [];

  const result = await readWithFallbackValidated(DB_KEYS.MENU_CATEGORIES, isMenuCategoryArray);
  if (!result) {
    console.error('[useMenuManager] Khong co ban ghi menu hop le, dung menu mac dinh.');
    return { menuCategories: mergeMenuWithDefaults([], deletedItemIds), deletedItemIds };
  }
  return {
    menuCategories: mergeMenuWithDefaults(result.value, deletedItemIds),
    deletedItemIds,
  };
}

export function useMenuManager() {
  const [menuCategories, setMenuCategories] = useState<MenuCategory[]>([]);
  const [deletedMenuItemIds, setDeletedMenuItemIds] = useState<number[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const lastPersistedMenuRef = useRef<string | null>(null);
  const lastPersistedDeletedRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadMenuFromDB().then(({ menuCategories: dbMenu, deletedItemIds }) => {
      if (cancelled) return;
      // Ref ghi nho menu DA merge (khong phai chuoi tho), tranh ghi thua sau load
      lastPersistedMenuRef.current = JSON.stringify(dbMenu);
      lastPersistedDeletedRef.current = JSON.stringify(deletedItemIds);
      setMenuCategories(dbMenu);
      setDeletedMenuItemIds(deletedItemIds);
      setIsLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist TAP TRUNG tai day — updater ben duoi phai thuan (pure)
  useEffect(() => {
    if (!isLoaded) return;
    const serialized = JSON.stringify(menuCategories);
    if (serialized === lastPersistedMenuRef.current) return;
    lastPersistedMenuRef.current = serialized;
    void persistWithBackup(DB_KEYS.MENU_CATEGORIES, serialized);
  }, [menuCategories, isLoaded]);

  useEffect(() => {
    if (!isLoaded) return;
    const serialized = JSON.stringify(deletedMenuItemIds);
    if (serialized === lastPersistedDeletedRef.current) return;
    lastPersistedDeletedRef.current = serialized;
    void persistWithBackup(DB_KEYS.DELETED_MENU_ITEMS, serialized);
  }, [deletedMenuItemIds, isLoaded]);

  const updateMenuCategories = useCallback((categories: MenuCategory[]) => {
    setMenuCategories(categories); // persist do effect o tren dam nhiem
  }, []);

  /**
   * Ghi nhận món người dùng vừa xóa để các lần tải sau không hồi sinh
   * (chỉ cần với món gốc; món tự thêm đã không còn trong bản lưu thì
   * không tự quay lại, ghi thêm cũng vô hại).
   * @param itemIds - Id các món vừa xóa
   */
  const markMenuItemsDeleted = useCallback((itemIds: number[]) => {
    setDeletedMenuItemIds((prev) => {
      const next = [...new Set([...prev, ...itemIds])];
      return next.length === prev.length ? prev : next;
    });
  }, []);

  /**
   * Bỏ ghi nhận đã xóa cho một id — dùng khi thêm món mới trùng id
   * với món đã xóa (MenuView cấp id = maxId hiện tại + 1 có thể tái dùng).
   * @param itemId - Id món vừa thêm
   */
  const restoreMenuItem = useCallback((itemId: number) => {
    setDeletedMenuItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : prev
    );
  }, []);

  return {
    menuCategories,
    deletedMenuItemIds,
    isLoaded,
    updateMenuCategories,
    markMenuItemsDeleted,
    restoreMenuItem,
  };
}
