import { useState, useCallback, useEffect, useRef } from 'react';
import type { MenuCategory } from '../types';
import { mergeMenuWithDefaults } from '../lib/merge-menu-defaults';
import { DB_KEYS } from '../lib/db';
import {
  isMenuCategoryArray,
  isNumberArray,
  isStringArray,
  persistWithBackup,
  readWithFallbackValidated,
} from '../lib/safe-storage';
import { ensureStorageReady } from '../lib/version-manager';

interface LoadedMenu {
  menuCategories: MenuCategory[];
  deletedItemIds: number[];
  deletedCategoryNames: string[];
}

/**
 * Load menu: đọc bản MỚI NHẤT trong 3 lớp, kèm validate shape,
 * rồi merge với defaults. Nâng cấp dữ liệu luôn chạy trước qua ensureStorageReady.
 * Danh sách món/nhóm đã xóa (deleted_menu_items / deleted_menu_categories)
 * được đọc trước để merge không hồi sinh món/nhóm gốc người dùng đã
 * xóa hoặc đổi tên trong Quản Lý Menu.
 * Thiết bị cũ chưa có các key này → coi như chưa xóa gì.
 */
async function loadMenuFromDB(): Promise<LoadedMenu> {
  await ensureStorageReady();

  const deletedItemsResult = await readWithFallbackValidated(
    DB_KEYS.DELETED_MENU_ITEMS,
    isNumberArray
  );
  const deletedItemIds = deletedItemsResult?.value ?? [];

  const deletedCatsResult = await readWithFallbackValidated(
    DB_KEYS.DELETED_MENU_CATEGORIES,
    isStringArray
  );
  const deletedCategoryNames = deletedCatsResult?.value ?? [];

  const result = await readWithFallbackValidated(DB_KEYS.MENU_CATEGORIES, isMenuCategoryArray);
  if (!result) {
    console.error('[useMenuManager] Khong co ban ghi menu hop le, dung menu mac dinh.');
    return {
      menuCategories: mergeMenuWithDefaults([], deletedItemIds, deletedCategoryNames),
      deletedItemIds,
      deletedCategoryNames,
    };
  }
  return {
    menuCategories: mergeMenuWithDefaults(result.value, deletedItemIds, deletedCategoryNames),
    deletedItemIds,
    deletedCategoryNames,
  };
}

export function useMenuManager() {
  const [menuCategories, setMenuCategories] = useState<MenuCategory[]>([]);
  const [deletedMenuItemIds, setDeletedMenuItemIds] = useState<number[]>([]);
  const [deletedMenuCategoryNames, setDeletedMenuCategoryNames] = useState<string[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const lastPersistedMenuRef = useRef<string | null>(null);
  const lastPersistedDeletedItemsRef = useRef<string | null>(null);
  const lastPersistedDeletedCatsRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadMenuFromDB()
      .then(({ menuCategories: dbMenu, deletedItemIds, deletedCategoryNames }) => {
        if (cancelled) return;
        // Ref ghi nho menu DA merge (khong phai chuoi tho), tranh ghi thua sau load
        lastPersistedMenuRef.current = JSON.stringify(dbMenu);
        lastPersistedDeletedItemsRef.current = JSON.stringify(deletedItemIds);
        lastPersistedDeletedCatsRef.current = JSON.stringify(deletedCategoryNames);
        setMenuCategories(dbMenu);
        setDeletedMenuItemIds(deletedItemIds);
        setDeletedMenuCategoryNames(deletedCategoryNames);
        setIsLoaded(true);
      })
      .catch((err) => {
        // Tải hỏng → menu mặc định (đã lọc tombstone rỗng) + neo ref để
        // không ghi đè dữ liệu thật chỉ vì lần đọc này lỗi.
        if (cancelled) return;
        console.error('[useMenuManager] Load menu that bai, dung menu mac dinh:', err);
        const fallback = mergeMenuWithDefaults([], [], []);
        lastPersistedMenuRef.current = JSON.stringify(fallback);
        lastPersistedDeletedItemsRef.current = JSON.stringify([]);
        lastPersistedDeletedCatsRef.current = JSON.stringify([]);
        setMenuCategories(fallback);
        setDeletedMenuItemIds([]);
        setDeletedMenuCategoryNames([]);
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
    if (serialized === lastPersistedDeletedItemsRef.current) return;
    lastPersistedDeletedItemsRef.current = serialized;
    void persistWithBackup(DB_KEYS.DELETED_MENU_ITEMS, serialized);
  }, [deletedMenuItemIds, isLoaded]);

  useEffect(() => {
    if (!isLoaded) return;
    const serialized = JSON.stringify(deletedMenuCategoryNames);
    if (serialized === lastPersistedDeletedCatsRef.current) return;
    lastPersistedDeletedCatsRef.current = serialized;
    void persistWithBackup(DB_KEYS.DELETED_MENU_CATEGORIES, serialized);
  }, [deletedMenuCategoryNames, isLoaded]);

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
   * Ghi nhận tên nhóm gốc vừa bị xóa hoặc đổi tên (gọi với tên CŨ khi đổi tên).
   * @param categoryName - Tên nhóm vừa xóa/đổi tên
   */
  const markMenuCategoryDeleted = useCallback((categoryName: string) => {
    setDeletedMenuCategoryNames((prev) =>
      prev.includes(categoryName) ? prev : [...prev, categoryName]
    );
  }, []);

  /**
   * Bỏ ghi nhận đã xóa cho một tên nhóm — dùng khi tạo lại nhóm trùng tên
   * một nhóm mặc định đã xóa/đổi tên trước đó.
   * @param categoryName - Tên nhóm vừa tạo/đổi tên đến
   */
  const restoreMenuCategory = useCallback((categoryName: string) => {
    setDeletedMenuCategoryNames((prev) =>
      prev.includes(categoryName) ? prev.filter((n) => n !== categoryName) : prev
    );
  }, []);

  return {
    menuCategories,
    deletedMenuItemIds,
    isLoaded,
    updateMenuCategories,
    markMenuItemsDeleted,
    markMenuCategoryDeleted,
    restoreMenuCategory,
  };
}
