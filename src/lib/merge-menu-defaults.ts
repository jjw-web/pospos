import { MENU_CATEGORIES } from '../../constants';
import type { MenuCategory, MenuItem } from '../types';

/**
 * Gộp menu đã lưu (localStorage) với MENU_CATEGORIES trong code:
 * - Cùng `id` → cập nhật giá và tên theo bản mặc định
 * - Thứ tự món theo MENU_CATEGORIES; món chỉ có trong bản lưu nối ở cuối
 * - `deletedItemIds` là danh sách món gốc người dùng đã xóa trong Quản Lý
 *   Menu: không có danh sách này, món mặc định bị xóa sẽ bị hồi sinh ở
 *   mỗi lần tải lại vì vòng lặp dưới luôn nạp đủ món mặc định theo id.
 * @param saved - Menu đã lưu trên thiết bị
 * @param deletedItemIds - Id món người dùng đã xóa (tombstones)
 * @returns Menu sau khi gộp, đã loại các món trong danh sách đã xóa
 */
export function mergeMenuWithDefaults(
  saved: MenuCategory[],
  deletedItemIds: Iterable<number> = []
): MenuCategory[] {
  const deletedIds = new Set(deletedItemIds);
  if (!Array.isArray(saved)) {
    return MENU_CATEGORIES.map((cat) => ({
      name: cat.name,
      items: cat.items.filter((i) => !deletedIds.has(i.id)),
    }));
  }
  const defaultItemsByCategory = new Map<string, MenuItem[]>();
  MENU_CATEGORIES.forEach((cat) => defaultItemsByCategory.set(cat.name, cat.items));

  const merged: MenuCategory[] = [];
  const savedByName = new Map(saved.map((c) => [c.name, c] as const));

  for (const defCat of MENU_CATEGORIES) {
    const savedCat = savedByName.get(defCat.name);
    const defaultItems = defCat.items.filter((i) => !deletedIds.has(i.id));

    if (!savedCat) {
      merged.push({ name: defCat.name, items: [...defaultItems] });
      continue;
    }

    const savedById = new Map(savedCat.items.map((i: MenuItem) => [i.id, i] as const));
    const defaultIds = new Set(defCat.items.map((i: MenuItem) => i.id));

    const nextItems: MenuItem[] = defaultItems.map((d: MenuItem) => {
      const existing = savedById.get(d.id);
      if (existing) return { ...existing, price: d.price, name: d.name };
      return { ...d };
    });

    for (const item of savedCat.items) {
      if (!defaultIds.has(item.id) && !deletedIds.has(item.id)) {
        nextItems.push(item);
      }
    }

    merged.push({ name: savedCat.name, items: nextItems });
  }

  for (const savedCat of saved) {
    if (!defaultItemsByCategory.has(savedCat.name)) {
      merged.push({
        name: savedCat.name,
        items: savedCat.items.filter((i) => !deletedIds.has(i.id)),
      });
    }
  }

  return merged;
}
