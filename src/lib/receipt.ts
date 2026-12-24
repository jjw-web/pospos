import type { MenuCategory, OrderItem } from '../types';
import { groupItemsByCategory } from './order-utils';

const LINE = '────────────────';

/**
 * Format hóa đơn thành text để hiển thị hoặc chia sẻ.
 * Các món được gom theo nhóm (ưu tiên category snapshot đóng dấu lúc thêm
 * món, thiếu thì tra menu hiện tại) với tiêu đề nhóm in hoa.
 * @param params - Các tham số bao gồm shopName, tableLabel, items, total, menuCategories
 * @returns Text hóa đơn đã format
 */
export function formatReceiptText(params: {
  shopName?: string;
  tableLabel: string;
  items: OrderItem[];
  total: number;
  menuCategories?: MenuCategory[];
}): string {
  const { shopName = 'Bống Cà Phê', tableLabel, items, total, menuCategories } = params;
  const lines: string[] = [`🧾 ${shopName}`, LINE, `Bàn: ${tableLabel}`, ''];

  const grouped = groupItemsByCategory(items, menuCategories ?? []);
  const groupEntries = Object.entries(grouped);
  // Chỉ một nhóm "Khác" (món cũ chưa có snapshot + không tra được menu)
  // thì giữ định dạng phẳng như trước, khỏi hiện tiêu đề KHÁC vô nghĩa.
  const showHeadings = !(groupEntries.length === 1 && groupEntries[0][0] === 'Khác');

  for (const [category, rows] of groupEntries) {
    if (showHeadings) lines.push(category.toUpperCase());
    rows.forEach((row) => {
      const mainTotal = row.menuItem.price * row.quantity;
      const trimmedNote = row.note?.trim();
      const note = trimmedNote ? `  (Ghi chú: ${trimmedNote})` : '';
      lines.push(
        `• ${row.menuItem.name} × ${row.quantity} — ${mainTotal.toLocaleString('vi-VN')}đ${note}`
      );
      if (row.toppings && row.toppings.length > 0) {
        row.toppings.forEach((topping) => {
          lines.push(
            `   + ${topping.name} × ${topping.quantity} — ${(topping.price * topping.quantity).toLocaleString('vi-VN')}đ`
          );
        });
      }
    });
    if (showHeadings) lines.push('');
  }

  if (!showHeadings) lines.push('');
  lines.push(
    LINE,
    `Tổng cộng: ${total.toLocaleString('vi-VN')}đ`,
    '',
    'Cảm ơn quý khách! 💚'
  );

  return lines.join('\n');
}

/**
 * Copy text vào clipboard.
 * @param text - Text cần copy
 * @returns true nếu thành công
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

