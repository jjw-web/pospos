import type { OrderItem, ToppingItem } from '../types';

/**
 * Gộp toppings của hai order items cùng món.
 * Cùng topping id → cộng số lượng.
 * Khác id → thêm mới.
 */
function mergeToppings(toppingsA: ToppingItem[], toppingsB: ToppingItem[]): ToppingItem[] {
  const map = new Map<number, ToppingItem>();
  for (const t of toppingsA) {
    map.set(t.id, { ...t });
  }
  for (const t of toppingsB) {
    const existing = map.get(t.id);
    if (existing) {
      map.set(t.id, { ...existing, quantity: existing.quantity + t.quantity });
    } else {
      map.set(t.id, { ...t });
    }
  }
  return Array.from(map.values());
}

/**
 * Gộp một order item vào map theo menuItem.id (cộng số lượng, nối ghi chú,
 * merge toppings). Dùng chung cho cả hai danh sách để dòng trùng id nằm
 * sẵn trong một danh sách cũng được gộp thay vì bị ghi đè mất số lượng —
 * toàn bộ app giả định bất biến "một id = một dòng" (key React, thao tác
 * theo id), nên dữ liệu cũ có dòng trùng phải được hợp nhất ở đây.
 * Giá món giữ theo dòng đầu tiên gặp.
 */
function mergeInto(map: Map<number, OrderItem>, o: OrderItem): void {
  // Bỏ qua dòng hỏng (thiếu menuItem/id) thay vì crash cả lần tải/gộp
  if (!o?.menuItem || typeof o.menuItem.id !== 'number') return;
  const existing = map.get(o.menuItem.id);
  if (!existing) {
    map.set(o.menuItem.id, {
      ...o,
      menuItem: { ...o.menuItem },
      toppings: [...(o.toppings ?? [])],
    });
    return;
  }

  const noteA = existing.note?.trim();
  const noteB = o.note?.trim();
  let note: string | undefined;
  if (noteA && noteB) note = noteA === noteB ? noteA : `${noteA}; ${noteB}`;
  else note = noteA || noteB;

  map.set(o.menuItem.id, {
    menuItem: { ...existing.menuItem },
    quantity: existing.quantity + o.quantity,
    note,
    toppings: mergeToppings(existing.toppings ?? [], o.toppings ?? []),
  });
}

/**
 * Gộp hai danh sách order items.
 * Cùng món (id) → cộng số lượng, nối ghi chú, merge toppings.
 * Khác món → thêm mới.
 */
export function mergeOrderItems(primary: OrderItem[], secondary: OrderItem[]): OrderItem[] {
  const map = new Map<number, OrderItem>();
  for (const o of primary) mergeInto(map, o);
  for (const o of secondary) mergeInto(map, o);
  return Array.from(map.values());
}
