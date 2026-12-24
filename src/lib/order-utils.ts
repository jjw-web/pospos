import type { OrderItem, MenuCategory } from '../types';

export interface OrderCounts {
  mainCount: number;
  toppingCount: number;
  snackCount: number;
  shipCount: number;
  otherCount: number;
}

/**
 * Build a map from menuItem.id -> category name.
 * Used by both countOrderItems and groupItemsByCategory to avoid duplication.
 * @param menuCategories - Danh sách category
 * @returns Map từ item ID sang category name
 */
function buildItemCategoryMap(menuCategories: MenuCategory[]): Map<number, string> {
  const map = new Map<number, string>();
  menuCategories.forEach((cat) => {
    cat.items.forEach((item) => map.set(item.id, cat.name));
  });
  return map;
}

/**
 * Tính tổng tiền của một order item bao gồm toppings.
 * @param item - OrderItem cần tính
 * @returns Tổng tiền tính bằng VND
 */
export function calcItemTotal(item: OrderItem): number {
  const toppingsTotal = item.toppings?.reduce((sum, t) => sum + t.price * t.quantity, 0) ?? 0;
  return item.menuItem.price * item.quantity + toppingsTotal;
}

/**
 * Tính tổng tiền toàn bộ order.
 * @param items - Danh sách OrderItem
 * @returns Tổng tiền tính bằng VND
 */
export function calcOrderTotal(items: OrderItem[]): number {
  return (items ?? []).reduce((sum, item) => sum + calcItemTotal(item), 0);
}

/**
 * Phân loại và đếm số lượng món theo nhóm:
 * đồ uống chính, topping, snack.
 * @param items - Danh sách OrderItem
 * @param menuCategories - Danh sách category để xác định loại
 * @returns OrderCounts
 */
export function countOrderItems(items: OrderItem[], menuCategories: MenuCategory[]): OrderCounts {
  const safeItems = items ?? [];
  const itemToCategoryMap = buildItemCategoryMap(menuCategories);

  let mainCount = 0;
  let toppingCount = 0;
  let snackCount = 0;
  let shipCount = 0;
  let otherCount = 0;

  safeItems.forEach((item) => {
    // Ưu tiên category snapshot đóng dấu lúc thêm món: món đã bị xóa khỏi
    // menu hiện tại (kể cả trong bill cũ) vẫn được phân loại đúng thay vì
    // rơi vào "Khác" rồi bị tính thành đồ uống.
    const categoryName = item.menuItem.category ?? itemToCategoryMap.get(item.menuItem.id);
    const lower = categoryName?.toLowerCase() ?? '';
    const qty = item.quantity;
    const extraToppings = item.toppings?.reduce((s, t) => s + t.quantity, 0) ?? 0;

    if (!categoryName) {
      otherCount += qty;
    } else if (lower.includes('topping')) {
      toppingCount += qty;
    } else if (lower.includes('snack') || lower.includes('khai vị')) {
      snackCount += qty;
    } else if (lower.includes('ship')) {
      shipCount += qty;
    } else {
      mainCount += qty;
    }
    toppingCount += extraToppings;
  });

  return { mainCount, toppingCount, snackCount, shipCount, otherCount };
}

/**
 * Group order items theo tên category.
 * Items không có category sẽ vào nhóm 'Khác'.
 * @param items - Danh sách OrderItem
 * @param menuCategories - Danh sách category
 * @returns Object với key là tên category, value là mảng OrderItem
 */
export function groupItemsByCategory(
  items: OrderItem[],
  menuCategories: MenuCategory[]
): Record<string, OrderItem[]> {
  const safeItems = items ?? [];
  const itemToCategoryMap = buildItemCategoryMap(menuCategories);

  return safeItems.reduce<Record<string, OrderItem[]>>((acc, item) => {
    const cat = item.menuItem.category ?? itemToCategoryMap.get(item.menuItem.id) ?? 'Khác';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {});
}