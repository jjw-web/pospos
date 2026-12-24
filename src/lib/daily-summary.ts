import type { Bill, PaymentMethod } from '../types';

/**
 * Chuyển ISO date string thành key dạng YYYY-MM-DD theo giờ local.
 * @param isoDate - ISO date string (e.g. "2024-01-15T10:30:00.000Z")
 * @returns Key dạng "2024-01-15"
 */
export function billDateKey(isoDate: string): string {
  const d = new Date(isoDate);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Trả về key của ngày hôm nay theo giờ local.
 * @returns Key dạng "YYYY-MM-DD"
 */
export function todayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Kiểm tra phương thức thanh toán có phải tiền mặt không.
 * @param m - PaymentMethod hoặc undefined
 * @returns true nếu là Cash
 */
export function isCash(m?: PaymentMethod): boolean {
  return m === 'Cash';
}

/**
 * Kiểm tra phương thức thanh toán có phải chuyển khoản không.
 * BIDV và JJW đều được tính là chuyển khoản.
 * @param m - PaymentMethod hoặc undefined
 * @returns true nếu là BIDV hoặc JJW
 */
export function isTransfer(m?: PaymentMethod): boolean {
  return m === 'BIDV' || m === 'JJW';
}

export interface DailySummaryResult {
  dateKey: string;
  bills: Bill[];
  totalRevenue: number;
  cashTotal: number;
  transferTotal: number;
  otherTotal: number;
  /** tổng số lượng sản phẩm, bao gồm cả topping */
  totalItemsSold: number;
  /**
   * Doanh số theo món: key = `${loại}:${id}:${giá}` để món chính và topping
   * trùng tên (vd "Chanh leo"), hoặc hai món trùng tên khác giá, không bị
   * gộp nhầm. Value gồm tên hiển thị và tổng số lượng.
   */
  itemSales: Map<string, { name: string; qty: number }>;
}

/** Một mục trong bảng món bán chạy nhất. */
export interface TopSellingItem {
  /** Key ổn định để render list (loại:id:giá) */
  key: string;
  name: string;
  qty: number;
}

/**
 * Tính tổng kết doanh thu và số liệu bán hàng cho một ngày cụ thể.
 * @param history - Toàn bộ lịch sử hóa đơn
 * @param dateKey - Ngày cần tổng kết, dạng "YYYY-MM-DD"
 * @returns DailySummaryResult chứa doanh thu, số món, top items
 */
export function computeDailySummary(history: Bill[], dateKey: string): DailySummaryResult {
  const bills = history.filter((b) => billDateKey(b.date) === dateKey);
  let totalRevenue = 0;
  let cashTotal = 0;
  let transferTotal = 0;
  let otherTotal = 0;
  let totalItemsSold = 0;
  const itemSales = new Map<string, { name: string; qty: number }>();
  const addSale = (key: string, name: string, qty: number) => {
    const existing = itemSales.get(key);
    if (existing) existing.qty += qty;
    else itemSales.set(key, { name, qty });
  };

  for (const bill of bills) {
    totalRevenue += bill.total;
    const m = bill.paymentMethod;
    if (isCash(m)) cashTotal += bill.total;
    else if (isTransfer(m)) transferTotal += bill.total;
    else otherTotal += bill.total;

    for (const line of bill.items) {
      addSale(`main:${line.menuItem.id}:${line.menuItem.price}`, line.menuItem.name, line.quantity);
      totalItemsSold += line.quantity;

      if (line.toppings) {
        for (const topping of line.toppings) {
          addSale(`topping:${topping.id}:${topping.price}`, topping.name, topping.quantity);
          totalItemsSold += topping.quantity;
        }
      }
    }
  }

  return {
    dateKey,
    bills,
    totalRevenue,
    cashTotal,
    transferTotal,
    otherTotal,
    totalItemsSold,
    itemSales,
  };
}

/**
 * Lấy danh sách top món bán chạy trong ngày, đã sort giảm dần.
 * @param history - Toàn bộ lịch sử hóa đơn
 * @param dateKey - Ngày cần thống kê, dạng "YYYY-MM-DD"
 * @param limit - Số lượng tối đa, mặc định 10
 * @returns Mảng { name, qty } đã sort giảm dần theo qty
 */
export function getTopSellingItems(
  history: Bill[],
  dateKey: string,
  limit = 10
): TopSellingItem[] {
  const { itemSales } = computeDailySummary(history, dateKey);
  return Array.from(itemSales.entries())
    .map(([key, { name, qty }]) => ({ key, name, qty }))
    .sort((a, b) => b.qty - a.qty)
    .slice(0, limit);
}
