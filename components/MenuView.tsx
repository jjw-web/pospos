import React, { useState, useCallback } from 'react';
import type { MenuItem, MenuCategory, PendingMenuLog } from '../src/types';
import { MENU_CATEGORIES } from '../constants';
import { normalizeVietnamese } from '../src/lib/string-utils';
import Toast from './Toast';
import ConfirmDialog from './ConfirmDialog';

interface MenuViewProps {
  onBack: () => void;
  menuCategories: MenuCategory[];
  onUpdateMenuCategories: (categories: MenuCategory[]) => void;
  // Id món đã xóa: dùng để cấp id mới không bao giờ tái dùng id cũ
  deletedMenuItemIds?: number[];
  // Ghi nhận món đã xóa để merge không hồi sinh món gốc ở lần tải sau
  onDeleteMenuItems?: (itemIds: number[]) => void;
  // Ghi nhận nhóm gốc đã xóa/đổi tên (tên CŨ) để không hồi sinh/nhân đôi
  onDeleteCategory?: (categoryName: string) => void;
  // Bỏ ghi nhận đã xóa khi tạo lại nhóm trùng tên nhóm gốc đã xóa
  onRestoreCategory?: (categoryName: string) => void;
}

const LOG_STORAGE_KEY = 'pending_menu_changes';

type LegacyPendingMenuLog = {
  id?: number;
  category: string;
  name: string;
  price: number;
  addedAt?: string;
  type?: PendingMenuLog['type'];
  itemId?: number;
  oldPrice?: number;
  updatedAt?: string;
};

function normalizePendingLog(entry: LegacyPendingMenuLog): PendingMenuLog | null {
  // New format already
  if (entry.type === 'ADD_ITEM' || entry.type === 'UPDATE_PRICE') {
    if (!entry.category || !entry.name || typeof entry.price !== 'number' || !entry.updatedAt) {
      return null;
    }
    return {
      type: entry.type,
      category: entry.category,
      itemId: entry.itemId ?? entry.id,
      name: entry.name,
      oldPrice: entry.oldPrice,
      price: entry.price,
      updatedAt: entry.updatedAt,
    };
  }
  // Legacy format: {id, category, name, price, addedAt}
  if (typeof entry.id === 'number' && entry.category && entry.name && typeof entry.price === 'number') {
    return {
      type: 'ADD_ITEM',
      category: entry.category,
      itemId: entry.id,
      name: entry.name,
      price: entry.price,
      updatedAt: entry.addedAt || entry.updatedAt || new Date().toISOString(),
    };
  }
  return null;
}

function loadPendingLogs(): PendingMenuLog[] {
  try {
    const raw = localStorage.getItem(LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const normalized = (parsed as LegacyPendingMenuLog[]).map(normalizePendingLog).filter((x): x is PendingMenuLog => x !== null);
    // Auto-migrate nếu phát hiện legacy: ghi lại normalized để lần sau không phải convert
    if (normalized.length !== parsed.length || parsed.some((e) => (e as LegacyPendingMenuLog).addedAt || (e as LegacyPendingMenuLog).id !== undefined)) {
      try {
        // Chỉ migrate khi có legacy entries, tránh ghi đè liên tục
        const hasLegacy = (parsed as LegacyPendingMenuLog[]).some((e) => e.addedAt !== undefined || (e.id !== undefined && e.type === undefined));
        if (hasLegacy) {
          localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(normalized));
        }
      } catch {
        // ignore migration write failure
      }
    }
    return normalized;
  } catch {
    return [];
  }
}

function savePendingLogs(logs: PendingMenuLog[]): void {
  try {
    localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(logs));
  } catch (err) {
    console.error('[MenuView] Failed to save pending_menu_changes:', err);
  }
}

function downloadJson(data: unknown, filename: string): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback cho iOS WKWebView / HTTP
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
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

async function tryShareJson(json: string, filename: string, title: string): Promise<boolean> {
  try {
    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[]; title?: string; text?: string }) => boolean;
      share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
    };
    if (!nav.share) return false;
    // Thử share file nếu trình duyệt hỗ trợ (iOS 16+)
    if (nav.canShare) {
      try {
        const file = new File([json], filename, { type: 'application/json' });
        if (nav.canShare({ files: [file] })) {
          await nav.share({ files: [file], title, text: title });
          return true;
        }
      } catch {
        // fallback sang share text
      }
    }
    await nav.share({ title, text: json });
    return true;
  } catch (err) {
    // AbortError = user cancelled -> coi như đã xử lý
    if ((err as Error)?.name === 'AbortError') return true;
    return false;
  }
}

function isIOSDevice(): boolean {
  try {
    const ua = navigator.userAgent;
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  } catch {
    return false;
  }
}

const MenuView: React.FC<MenuViewProps> = ({
  onBack,
  menuCategories,
  onUpdateMenuCategories,
  deletedMenuItemIds = [],
  onDeleteMenuItems,
  onDeleteCategory,
  onRestoreCategory,
}) => {
  const [localMenuCategories, setLocalMenuCategories] = useState<MenuCategory[]>(menuCategories);
  const [selectedCategory, setSelectedCategory] = useState<string>(
    localMenuCategories[0]?.name || ''
  );
  const [newItem, setNewItem] = useState<Partial<MenuItem>>({
    name: '',
    price: 0,
  });
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [editingPriceItem, setEditingPriceItem] = useState<{
    categoryName: string;
    itemId: number;
  } | null>(null);
  const [editingPrice, setEditingPrice] = useState<number>(0);

  // Log & Export state
  const [pendingLogs, setPendingLogs] = useState<PendingMenuLog[]>(() => loadPendingLogs());
  const [showLogModal, setShowLogModal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  // Xác nhận xóa dùng ConfirmDialog của app — window.confirm bị nuốt trên iOS WKWebView
  const [confirmAction, setConfirmAction] = useState<{ message: string; onConfirm: () => void } | null>(
    null
  );
  const [itemSearch, setItemSearch] = useState('');

  const refreshPendingLogs = useCallback(() => {
    setPendingLogs(loadPendingLogs());
  }, []);

  const containerStyle: React.CSSProperties = {
    width: '100%',
    height: '100dvh',
    overflowY: 'auto',
    WebkitOverflowScrolling: 'touch',
    backgroundColor: 'var(--bg-page)',
    color: 'var(--text-main)',
    padding: '16px',
    paddingTop: 'calc(16px + env(safe-area-inset-top, 0px))',
    paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
    boxSizing: 'border-box',
  };

  const wrapperStyle: React.CSSProperties = {
    maxWidth: '720px',
    margin: '0 auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  };

  const headerStyle: React.CSSProperties = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: '12px',
  };

  const titleStyle: React.CSSProperties = {
    fontSize: '22px',
    fontWeight: 800,
    margin: 0,
    color: 'var(--text-main)',
  };

  const subtitleStyle: React.CSSProperties = {
    fontSize: '13px',
    color: 'var(--text-muted)',
    marginTop: '3px',
  };

  const backBtnStyle: React.CSSProperties = {
    padding: '10px 16px',
    borderRadius: '999px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    flexShrink: 0,
  };

  const toolbarStyle: React.CSSProperties = {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
  };

  const toolBtnStyle: React.CSSProperties = {
    flex: '1 1 170px',
    padding: '12px 14px',
    borderRadius: '12px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    textAlign: 'center',
  };

  const searchWrapStyle: React.CSSProperties = {
    position: 'relative',
  };

  const searchInputStyle: React.CSSProperties = {
    width: '100%',
    padding: '13px 44px 13px 16px',
    borderRadius: '14px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    fontSize: '16px',
    boxSizing: 'border-box',
    outline: 'none',
  };

  const searchClearBtnStyle: React.CSSProperties = {
    position: 'absolute',
    right: '8px',
    top: '50%',
    transform: 'translateY(-50%)',
    width: '30px',
    height: '30px',
    borderRadius: '50%',
    border: 'none',
    backgroundColor: 'transparent',
    color: 'var(--text-muted)',
    fontSize: '18px',
    lineHeight: 1,
    cursor: 'pointer',
  };

  const labelStyle: React.CSSProperties = {
    fontSize: '12px',
    fontWeight: 700,
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.4px',
  };

  const chipsRowStyle: React.CSSProperties = {
    display: 'flex',
    gap: '8px',
    overflowX: 'auto',
    paddingBottom: '4px',
    WebkitOverflowScrolling: 'touch',
  };

  const chipBaseStyle: React.CSSProperties = {
    flexShrink: 0,
    padding: '9px 14px',
    borderRadius: '999px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };

  const chipActiveStyle: React.CSSProperties = {
    ...chipBaseStyle,
    backgroundColor: '#10b981',
    borderColor: 'transparent',
    color: '#ffffff',
  };

  const sectionActionsStyle: React.CSSProperties = {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
    alignItems: 'center',
  };

  const smallBtnStyle: React.CSSProperties = {
    padding: '9px 13px',
    borderRadius: '10px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
  };

  const smallDangerBtnStyle: React.CSSProperties = {
    ...smallBtnStyle,
    backgroundColor: '#ef4444',
    borderColor: 'transparent',
    color: '#ffffff',
  };

  const formCardStyle: React.CSSProperties = {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
    padding: '14px',
    borderRadius: '16px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-surface)',
  };

  const inputStyle: React.CSSProperties = {
    flex: '1 1 160px',
    minWidth: '140px',
    padding: '11px 12px',
    borderRadius: '10px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-page)',
    color: 'var(--text-main)',
    fontSize: '15px',
    boxSizing: 'border-box',
    outline: 'none',
  };

  const addBtnStyle: React.CSSProperties = {
    padding: '11px 18px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#10b981',
    color: '#ffffff',
    fontSize: '15px',
    fontWeight: 700,
    cursor: 'pointer',
  };

  const listStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  };

  const itemCardStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '13px 14px',
    borderRadius: '14px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-surface)',
  };

  const itemInfoStyle: React.CSSProperties = {
    flex: 1,
    minWidth: 0,
  };

  const itemNameStyle: React.CSSProperties = {
    fontSize: '16px',
    fontWeight: 600,
    color: 'var(--text-main)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  };

  const itemMetaStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
    marginTop: '3px',
  };

  const catTagStyle: React.CSSProperties = {
    padding: '2px 8px',
    borderRadius: '999px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-page)',
    fontSize: '11px',
    fontWeight: 600,
    color: 'var(--text-muted)',
  };

  const priceStyle: React.CSSProperties = {
    fontSize: '15px',
    fontWeight: 700,
    color: '#3498db',
  };

  const rowBtnsStyle: React.CSSProperties = {
    display: 'flex',
    gap: '8px',
    flexShrink: 0,
  };

  const editBtnStyle: React.CSSProperties = {
    padding: '9px 12px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#3b82f6',
    color: '#ffffff',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };

  const deleteBtnStyle: React.CSSProperties = {
    ...editBtnStyle,
    backgroundColor: '#ef4444',
  };

  const saveBtnStyle: React.CSSProperties = {
    ...editBtnStyle,
    backgroundColor: '#10b981',
  };

  const cancelBtnStyle: React.CSSProperties = {
    padding: '9px 12px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#6b7280',
    color: '#ffffff',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };

  const priceInputStyle: React.CSSProperties = {
    width: '130px',
    padding: '9px 10px',
    borderRadius: '10px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-page)',
    color: 'var(--text-main)',
    fontSize: '15px',
    boxSizing: 'border-box',
    outline: 'none',
  };

  const emptyStyle: React.CSSProperties = {
    textAlign: 'center',
    padding: '28px 12px',
    color: 'var(--text-muted)',
    fontSize: '14px',
    border: '1px dashed var(--border)',
    borderRadius: '14px',
  };


  const handleAddItem = () => {
    const cleanName = newItem.name?.trim() ?? '';
    const price = Number(newItem.price);
    if (!cleanName || !Number.isInteger(price) || price <= 0) {
      setToastMessage('Nhập tên món và giá là số nguyên lớn hơn 0.');
      return;
    }
    const isDuplicateName = localMenuCategories
      .find((c) => c.name === selectedCategory)
      ?.items.some((i) => i.name.trim().toLowerCase() === cleanName.toLowerCase());
    if (isDuplicateName) {
      setToastMessage('Món này đã có trong nhóm rồi.');
      return;
    }
    {
      // Không bao giờ tái dùng id: xét cả món mặc định trong code lẫn món
      // đã xóa (tombstone). Tái dùng id đã xóa sẽ làm merge hồi sinh bản
      // gốc trùng id với món mới.
      const maxId = [
        ...localMenuCategories.flatMap((category) => category.items.map((item) => item.id)),
        ...MENU_CATEGORIES.flatMap((category) => category.items.map((item) => item.id)),
        ...deletedMenuItemIds,
      ].reduce((max, id) => Math.max(max, id), 0);

      const item: MenuItem = {
        id: maxId + 1,
        name: cleanName,
        price,
      };

      const updatedCategories = localMenuCategories.map((category) =>
        category.name === selectedCategory
          ? { ...category, items: [...category.items, item] }
          : category
      );

      setLocalMenuCategories(updatedCategories);
      setNewItem({ name: '', price: 0 });

      // Tự động ghi log THÊM MÓN MỚI
      const newLog: PendingMenuLog = {
        type: 'ADD_ITEM',
        category: selectedCategory,
        itemId: item.id,
        name: item.name,
        price: item.price,
        updatedAt: new Date().toISOString(),
      };
      const existingLogs = loadPendingLogs();
      const nextLogs = [...existingLogs, newLog];
      savePendingLogs(nextLogs);
      setPendingLogs(nextLogs);

      // Gọi callback để cập nhật menu ở cấp ứng dụng
      onUpdateMenuCategories(updatedCategories);
    }
  };

  const handleDeleteItem = (categoryName: string, itemId: number) => {
    const targetItem = localMenuCategories
      .find((c) => c.name === categoryName)
      ?.items.find((i) => i.id === itemId);
    setConfirmAction({
      message: `Xóa món "${targetItem?.name ?? itemId}" khỏi menu?`,
      onConfirm: () => performDeleteItem(categoryName, itemId),
    });
  };

  const performDeleteItem = (categoryName: string, itemId: number) => {
    const updatedCategories = localMenuCategories.map((category) =>
      category.name === categoryName
        ? { ...category, items: category.items.filter((item) => item.id !== itemId) }
        : category
    );

    setLocalMenuCategories(updatedCategories);

    // Gọi callback để cập nhật menu ở cấp ứng dụng
    onUpdateMenuCategories(updatedCategories);
    // Ghi nhận đã xóa: không có dòng này, merge với menu mặc định sẽ
    // hồi sinh món gốc ở lần mở app sau
    onDeleteMenuItems?.([itemId]);
  };

  const handleStartEditPrice = (categoryName: string, itemId: number, currentPrice: number) => {
    setEditingPriceItem({ categoryName, itemId });
    setEditingPrice(currentPrice);
  };

  const handleSavePrice = () => {
    if (editingPriceItem && (!Number.isInteger(editingPrice) || editingPrice <= 0)) {
      setToastMessage('Giá phải là số nguyên lớn hơn 0.');
      return;
    }
    if (editingPriceItem && editingPrice > 0) {
      // Lấy thông tin món trước khi cập nhật để ghi log UPDATE_PRICE
      const targetCategory = localMenuCategories.find((c) => c.name === editingPriceItem.categoryName);
      const targetItem = targetCategory?.items.find((i) => i.id === editingPriceItem.itemId);
      const oldPrice = targetItem?.price;
      const itemName = targetItem?.name ?? '';

      const updatedCategories = localMenuCategories.map((category) =>
        category.name === editingPriceItem.categoryName
          ? {
              ...category,
              items: category.items.map((item) =>
                item.id === editingPriceItem.itemId ? { ...item, price: editingPrice } : item
              ),
            }
          : category
      );

      setLocalMenuCategories(updatedCategories);
      setEditingPriceItem(null);
      setEditingPrice(0);

      // Tự động ghi log SỬA GIÁ (chỉ ghi khi giá thực sự thay đổi)
      if (targetItem && oldPrice !== undefined && oldPrice !== editingPrice) {
        const priceLog: PendingMenuLog = {
          type: 'UPDATE_PRICE',
          category: editingPriceItem.categoryName,
          itemId: editingPriceItem.itemId,
          name: itemName,
          oldPrice,
          price: editingPrice,
          updatedAt: new Date().toISOString(),
        };
        const existingLogs = loadPendingLogs();
        const nextLogs = [...existingLogs, priceLog];
        savePendingLogs(nextLogs);
        setPendingLogs(nextLogs);
      }

      // Gọi callback để cập nhật menu ở cấp ứng dụng
      onUpdateMenuCategories(updatedCategories);

      // Giá món gốc luôn bị merge ghi đè về giá trong code khi tải lại —
      // giá sửa trên máy chỉ bền sau khi đồng bộ log vào code gốc.
      const isDefaultItem = MENU_CATEGORIES.some((c) =>
        c.items.some((i) => i.id === editingPriceItem.itemId)
      );
      if (isDefaultItem && targetItem && oldPrice !== editingPrice) {
        setToastMessage('Đã lưu tạm — xuất Log để đồng bộ giá vào code gốc.');
      }
    }
  };

  const handleCancelEditPrice = () => {
    setEditingPriceItem(null);
    setEditingPrice(0);
  };

  const handleAddCategory = () => {
    if (newCategory && !localMenuCategories.some((cat) => cat.name === newCategory)) {
      const newCategoryObj: MenuCategory = {
        name: newCategory,
        items: [],
      };
      const updatedCategories = [...localMenuCategories, newCategoryObj];
      setLocalMenuCategories(updatedCategories);
      setSelectedCategory(newCategory);
      setNewCategory('');
      setShowCategoryForm(false);

      // Gọi callback để cập nhật menu ở cấp ứng dụng
      onUpdateMenuCategories(updatedCategories);
      // Tạo lại nhóm trùng tên nhóm gốc đã xóa → gỡ tombstone tên nhóm
      onRestoreCategory?.(newCategory);
    }
  };

  const handleEditCategory = (oldName: string) => {
    if (newCategory && !localMenuCategories.some((cat) => cat.name === newCategory)) {
      const updatedCategories = localMenuCategories.map((category) =>
        category.name === oldName ? { ...category, name: newCategory } : category
      );
      setLocalMenuCategories(updatedCategories);
      setSelectedCategory(newCategory);
      setNewCategory('');
      setEditingCategory(null);

      // Gọi callback để cập nhật menu ở cấp ứng dụng
      onUpdateMenuCategories(updatedCategories);
      // Đổi tên nhóm gốc: tombstone tên cũ để merge không hồi sinh bản gốc
      // bên cạnh bản đã đổi tên; gỡ tombstone tên mới nếu trùng nhóm đã xóa
      onDeleteCategory?.(oldName);
      onRestoreCategory?.(newCategory);
    }
  };

  const handleDeleteCategory = (categoryName: string) => {
    if (localMenuCategories.length <= 1) return;
    const targetCategory = localMenuCategories.find((c) => c.name === categoryName);
    setConfirmAction({
      message: `Xóa nhóm "${categoryName}" (${targetCategory?.items.length ?? 0} món)?`,
      onConfirm: () => performDeleteCategory(categoryName),
    });
  };

  const performDeleteCategory = (categoryName: string) => {
    const updatedCategories = localMenuCategories.filter((cat) => cat.name !== categoryName);
    setLocalMenuCategories(updatedCategories);
    setSelectedCategory(updatedCategories[0].name);

    // Gọi callback để cập nhật menu ở cấp ứng dụng
    onUpdateMenuCategories(updatedCategories);
    // Tombstone tên nhóm: không có dòng này, merge sẽ hồi sinh nhóm gốc
    onDeleteCategory?.(categoryName);
  };

  const handleCopyLogJson = async () => {
    const json = JSON.stringify(pendingLogs, null, 2);
    const ok = await copyTextToClipboard(json);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      setToastMessage('📋 Đã sao chép JSON log vào bộ nhớ tạm!');
    } else {
      // Fallback: thử share
      const ts = new Date().toISOString().slice(0, 10);
      const shared = await tryShareJson(json, `pending-menu-log-${ts}.json`, 'Pending Menu Log');
      if (shared) setToastMessage('📤 Đã mở menu chia sẻ');
      else setToastMessage('❌ Không thể sao chép, vui lòng thử lại');
    }
  };

  const handleDownloadLogJson = async () => {
    const json = JSON.stringify(pendingLogs, null, 2);
    const ts = new Date().toISOString().slice(0, 10);
    const filename = `pending-menu-log-${ts}.json`;
    // Ưu tiên Share trên iOS WKWebView
    if (await tryShareJson(json, filename, 'Pending Menu Log')) {
      setToastMessage('📤 Đã mở menu chia sẻ iOS');
      return;
    }
    if (isIOSDevice()) {
      const ok = await copyTextToClipboard(json);
      if (ok) {
        setToastMessage('📋 Đã sao chép dữ liệu Log vào bộ nhớ tạm! (iOS không hỗ trợ tải file trực tiếp)');
        return;
      }
    }
    downloadJson(pendingLogs, filename);
    setToastMessage('📥 Đã tải file JSON');
  };

  const handleClearLog = () => {
    if (pendingLogs.length === 0) return;
    // Dùng ConfirmDialog của app: window.confirm bị nuốt trên iOS WKWebView
    setConfirmAction({
      message: `Xóa toàn bộ ${pendingLogs.length} log thay đổi? Chỉ xóa sau khi đã đồng bộ vào code gốc.`,
      onConfirm: () => {
        try {
          localStorage.removeItem(LOG_STORAGE_KEY);
        } catch (err) {
          console.error('[MenuView] Failed to clear log:', err);
        }
        setPendingLogs([]);
        setShowLogModal(false);
      },
    });
  };

  const handleExportFullMenu = async () => {
    const json = JSON.stringify(localMenuCategories, null, 2);
    const ts = Date.now();
    const filename = `menu-backup-${ts}.json`;
    // Ưu tiên Share trên iOS WKWebView
    if (await tryShareJson(json, filename, 'Full Menu Backup')) {
      setToastMessage('📤 Đã mở menu chia sẻ iOS');
      return;
    }
    if (isIOSDevice()) {
      const ok = await copyTextToClipboard(json);
      if (ok) {
        setToastMessage('📋 Đã sao chép dữ liệu Menu vào bộ nhớ tạm! (iOS không hỗ trợ tải file trực tiếp)');
        return;
      }
      setToastMessage('❌ Không thể xuất, vui lòng thử lại');
      return;
    }
    downloadJson(localMenuCategories, filename);
    setToastMessage('📥 Đã tải file JSON');
  };

  const handleOpenLogModal = () => {
    refreshPendingLogs();
    setShowLogModal(true);
  };

  // Tìm kiếm thông minh: không dấu, sai thứ tự từ vẫn khớp, khớp cả tên nhóm.
  const searchTokens = normalizeVietnamese(itemSearch.trim()).split(/\s+/).filter(Boolean);
  const isItemSearching = searchTokens.length > 0;
  const visibleItems = isItemSearching
    ? localMenuCategories
        .flatMap((cat) => cat.items.map((item) => ({ item, categoryName: cat.name })))
        .filter(({ item, categoryName }) => {
          const haystack = normalizeVietnamese(categoryName + ' ' + item.name);
          return searchTokens.every((token) => haystack.includes(token));
        })
        .map(({ item, categoryName }) => {
          const normalizedName = normalizeVietnamese(item.name);
          const query = searchTokens.join(' ');
          const rank = normalizedName === query ? 0 : normalizedName.startsWith(query) ? 1 : 2;
          return { item, categoryName, rank };
        })
        .sort((a, b) => a.rank - b.rank)
    : (localMenuCategories
        .find((c) => c.name === selectedCategory)
        ?.items.map((item) => ({ item, categoryName: selectedCategory })) ?? []);
  const totalItemCount = localMenuCategories.reduce((sum, c) => sum + c.items.length, 0);
  const selectedCategoryObj = localMenuCategories.find((c) => c.name === selectedCategory);

  return (
    <div style={containerStyle}>
      <div style={wrapperStyle}>
        <div style={headerStyle}>
          <div>
            <h1 style={titleStyle}>Quản Lý Menu</h1>
            <div style={subtitleStyle}>
              {totalItemCount} món · {localMenuCategories.length} nhóm
            </div>
          </div>
          <button type="button" style={backBtnStyle} onClick={onBack}>
            ← Quay lại
          </button>
        </div>

        <div style={toolbarStyle}>
          <button type="button" style={toolBtnStyle} onClick={handleOpenLogModal}>
            📋 Log Thay Đổi ({pendingLogs.length})
          </button>
          <button type="button" style={toolBtnStyle} onClick={() => void handleExportFullMenu()}>
            📤 Xuất Full Menu Thiết Bị
          </button>
        </div>

        <div style={searchWrapStyle}>
          <input
            value={itemSearch}
            onChange={(e) => setItemSearch(e.target.value)}
            placeholder="Tìm món theo tên hoặc nhóm… (vd: sinh tố, kem bo)"
            style={searchInputStyle}
            aria-label="Tìm kiếm món trong menu"
          />
          {itemSearch && (
            <button
              type="button"
              style={searchClearBtnStyle}
              onClick={() => setItemSearch('')}
              aria-label="Xóa tìm kiếm"
            >
              ×
            </button>
          )}
        </div>

        <div>
          <div style={labelStyle}>Nhóm món</div>
          <div style={{ ...chipsRowStyle, marginTop: '8px' }}>
            {localMenuCategories.map((category) => (
              <button
                key={category.name}
                type="button"
                style={
                  category.name === selectedCategory && !isItemSearching
                    ? chipActiveStyle
                    : chipBaseStyle
                }
                onClick={() => {
                  setSelectedCategory(category.name);
                  setItemSearch('');
                }}
              >
                {category.name}
                <span style={{ opacity: 0.75, marginLeft: '6px', fontSize: '12px' }}>
                  {category.items.length}
                </span>
              </button>
            ))}
          </div>
        </div>

        {showCategoryForm ? (
          <div style={formCardStyle}>
            <input
              style={inputStyle}
              type="text"
              placeholder="Tên nhóm mới"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
            />
            <button type="button" style={addBtnStyle} onClick={handleAddCategory}>
              Thêm nhóm
            </button>
            <button
              type="button"
              style={smallBtnStyle}
              onClick={() => {
                setShowCategoryForm(false);
                setNewCategory('');
              }}
            >
              Hủy
            </button>
          </div>
        ) : editingCategory === selectedCategory ? (
          <div style={formCardStyle}>
            <input
              style={inputStyle}
              type="text"
              placeholder="Tên nhóm mới"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
            />
            <button
              type="button"
              style={addBtnStyle}
              onClick={() => handleEditCategory(selectedCategory)}
            >
              Lưu tên nhóm
            </button>
            <button
              type="button"
              style={smallBtnStyle}
              onClick={() => {
                setEditingCategory(null);
                setNewCategory('');
              }}
            >
              Hủy
            </button>
          </div>
        ) : (
          <div style={sectionActionsStyle}>
            <button type="button" style={smallBtnStyle} onClick={() => setShowCategoryForm(true)}>
              + Thêm nhóm mới
            </button>
            <button
              type="button"
              style={smallBtnStyle}
              onClick={() => {
                setEditingCategory(selectedCategory);
                setNewCategory('');
              }}
            >
              Sửa tên nhóm
            </button>
            <button
              type="button"
              style={{
                ...smallDangerBtnStyle,
                opacity: localMenuCategories.length <= 1 ? 0.45 : 1,
                cursor: localMenuCategories.length <= 1 ? 'not-allowed' : 'pointer',
              }}
              disabled={localMenuCategories.length <= 1}
              onClick={() => handleDeleteCategory(selectedCategory)}
            >
              Xóa nhóm ({selectedCategoryObj?.items.length ?? 0} món)
            </button>
          </div>
        )}

        <div>
          <div style={labelStyle}>Thêm món vào “{selectedCategory}”</div>
          <form
            style={{ ...formCardStyle, marginTop: '8px' }}
            onSubmit={(e) => {
              e.preventDefault();
              handleAddItem();
            }}
          >
            <input
              style={inputStyle}
              type="text"
              placeholder="Tên món"
              value={newItem.name}
              onChange={(e) => setNewItem({ ...newItem, name: e.target.value })}
            />
            <input
              style={inputStyle}
              type="number"
              placeholder="Giá (đ)"
              value={newItem.price || ''}
              onChange={(e) => setNewItem({ ...newItem, price: Number(e.target.value) })}
            />
            <button type="submit" style={addBtnStyle}>
              Thêm món
            </button>
          </form>
        </div>

        <div>
          <div style={labelStyle}>
            {isItemSearching
              ? 'Kết quả tìm kiếm (' + visibleItems.length + ')'
              : selectedCategory + ' (' + visibleItems.length + ' món)'}
          </div>
          <div style={{ ...listStyle, marginTop: '8px' }}>
            {visibleItems.length === 0 ? (
              <div style={emptyStyle}>
                {isItemSearching
                  ? 'Không tìm thấy món nào — thử gõ tên khác.'
                  : 'Chưa có món nào trong nhóm này. Thêm món ở form phía trên.'}
              </div>
            ) : (
              visibleItems.map(({ item, categoryName }) => {
                const isEditing =
                  editingPriceItem?.categoryName === categoryName &&
                  editingPriceItem?.itemId === item.id;
                return (
                  <div key={categoryName + '-' + item.id} style={itemCardStyle}>
                    <div style={itemInfoStyle}>
                      <div style={itemNameStyle}>{item.name}</div>
                      <div style={itemMetaStyle}>
                        <span style={priceStyle}>
                          {isEditing ? 'Giá mới' : item.price.toLocaleString() + 'đ'}
                        </span>
                        {isItemSearching && <span style={catTagStyle}>{categoryName}</span>}
                      </div>
                    </div>
                    {isEditing ? (
                      <>
                        <input
                          type="number"
                          style={priceInputStyle}
                          value={editingPrice}
                          onChange={(e) => setEditingPrice(Number(e.target.value))}
                          min="0"
                          step="1000"
                          aria-label="Giá mới"
                        />
                        <div style={rowBtnsStyle}>
                          <button type="button" style={saveBtnStyle} onClick={handleSavePrice}>
                            Lưu
                          </button>
                          <button type="button" style={cancelBtnStyle} onClick={handleCancelEditPrice}>
                            Hủy
                          </button>
                        </div>
                      </>
                    ) : (
                      <div style={rowBtnsStyle}>
                        <button
                          type="button"
                          style={editBtnStyle}
                          onClick={() => handleStartEditPrice(categoryName, item.id, item.price)}
                        >
                          Sửa giá
                        </button>
                        <button
                          type="button"
                          style={deleteBtnStyle}
                          onClick={() => handleDeleteItem(categoryName, item.id)}
                        >
                          Xóa
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>


      {/* Log Modal */}
      {showLogModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
          onClick={() => setShowLogModal(false)}
        >
          <div
            style={{
              backgroundColor: 'var(--bg-surface, #1f2937)',
              color: 'var(--text-main, #f1f5f9)',
              border: '1px solid var(--border, #334155)',
              borderRadius: '12px',
              width: '100%',
              maxWidth: '720px',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 10px 40px rgba(0,0,0,0.5)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '16px 20px',
                borderBottom: '1px solid var(--border, #334155)',
              }}
            >
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
                📋 Log Thay Đổi ({pendingLogs.length})
              </h2>
              <button
                onClick={() => setShowLogModal(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted, #94a3b8)',
                  fontSize: '22px',
                  cursor: 'pointer',
                  lineHeight: 1,
                }}
                aria-label="Đóng"
              >
                ×
              </button>
            </div>

            <div style={{ padding: '16px 20px', overflowY: 'auto', flex: 1 }}>
              {pendingLogs.length === 0 ? (
                <p style={{ color: 'var(--text-muted, #94a3b8)', margin: 0, fontSize: '14px' }}>
                  Chưa có thay đổi nào trên thiết bị này. Thêm món hoặc sửa giá sẽ tự động ghi vào log này.
                </p>
              ) : (
                <pre
                  style={{
                    margin: 0,
                    padding: '12px',
                    backgroundColor: '#111827',
                    color: '#e5e7eb',
                    borderRadius: '8px',
                    border: '1px solid #374151',
                    fontSize: '12px',
                    lineHeight: '1.5',
                    overflowX: 'auto',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    maxHeight: '50vh',
                    overflowY: 'auto',
                  }}
                >
                  {JSON.stringify(pendingLogs, null, 2)}
                </pre>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '10px',
                padding: '16px 20px',
                borderTop: '1px solid var(--border, #334155)',
                justifyContent: 'flex-end',
              }}
            >
              <button
                onClick={handleCopyLogJson}
                disabled={pendingLogs.length === 0}
                style={{
                  padding: '8px 16px',
                  backgroundColor: pendingLogs.length === 0 ? '#374151' : '#3b82f6',
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: pendingLogs.length === 0 ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                  fontSize: '14px',
                  opacity: pendingLogs.length === 0 ? 0.6 : 1,
                }}
              >
                {copied ? '✓ Đã sao chép!' : 'Sao chép JSON'}
              </button>
              <button
                onClick={handleDownloadLogJson}
                disabled={pendingLogs.length === 0}
                style={{
                  padding: '8px 16px',
                  backgroundColor: pendingLogs.length === 0 ? '#374151' : '#10b981',
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: pendingLogs.length === 0 ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                  fontSize: '14px',
                  opacity: pendingLogs.length === 0 ? 0.6 : 1,
                }}
              >
                Tải File JSON
              </button>
              <button
                onClick={handleClearLog}
                disabled={pendingLogs.length === 0}
                style={{
                  padding: '8px 16px',
                  backgroundColor: pendingLogs.length === 0 ? '#374151' : '#ef4444',
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: pendingLogs.length === 0 ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                  fontSize: '14px',
                  opacity: pendingLogs.length === 0 ? 0.6 : 1,
                }}
              >
                Xóa Log
              </button>
            </div>
          </div>
        </div>
      )}
      {toastMessage && <Toast message={toastMessage} onDone={() => setToastMessage(null)} durationMs={2600} />}
      {confirmAction && (
        <ConfirmDialog
          message={confirmAction.message}
          onConfirm={() => {
            confirmAction.onConfirm();
            setConfirmAction(null);
          }}
          onCancel={() => setConfirmAction(null)}
        />
      )}
    </div>
  );
};

export default MenuView;
