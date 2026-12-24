import React, { useState, useCallback } from 'react';
import type { MenuItem, MenuCategory, PendingMenuLog } from '../src/types';
import Toast from './Toast';

interface MenuViewProps {
  onBack: () => void;
  menuCategories: MenuCategory[];
  onUpdateMenuCategories: (categories: MenuCategory[]) => void;
  // Ghi nhận món đã xóa để merge không hồi sinh món gốc ở lần tải sau
  onDeleteMenuItems?: (itemIds: number[]) => void;
  // Bỏ ghi nhận đã xóa khi thêm món mới tái dùng id của món đã xóa
  onRestoreMenuItem?: (itemId: number) => void;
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
  onDeleteMenuItems,
  onRestoreMenuItem,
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

  const refreshPendingLogs = useCallback(() => {
    setPendingLogs(loadPendingLogs());
  }, []);

  const containerStyle: React.CSSProperties = {
    width: '100%',
    height: '100dvh',
    overflowY: 'auto',
    WebkitOverflowScrolling: 'touch',
    backgroundColor: '#111827',
    padding: '16px',
    paddingTop: 'calc(16px + env(safe-area-inset-top, 0px))',
    paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
    boxSizing: 'border-box',
  };

  const wrapperStyle: React.CSSProperties = {
    maxWidth: '1280px',
    margin: '0 auto',
  };

  const headerStyle: React.CSSProperties = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px',
    marginBottom: '24px',
  };

  const titleStyle: React.CSSProperties = {
    fontSize: '24px',
    fontWeight: 'bold',
    color: 'white',
  };

  const backButtonStyle: React.CSSProperties = {
    fontSize: '1.125rem',
    fontWeight: 'bold',
    padding: '8px 16px',
    backgroundColor: '#6b7280',
    color: 'white',
    borderRadius: '8px',
    border: 'none',
    cursor: 'pointer',
    transition: 'background-color 0.2s ease',
    opacity: 0,
    pointerEvents: 'auto',
  };

  const formStyle: React.CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '10px',
    marginBottom: '20px',
  };

  const inputStyle: React.CSSProperties = {
    padding: '8px 12px',
    borderRadius: '6px',
    border: '1px solid #374151',
    backgroundColor: '#1f2937',
    color: 'white',
    flex: '1',
    minWidth: '140px',
  };

  const addButtonStyle: React.CSSProperties = {
    padding: '8px 16px',
    backgroundColor: '#10b981',
    color: 'white',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    transition: 'background-color 0.2s',
  };

  const tableStyle: React.CSSProperties = {
    width: '100%',
    borderCollapse: 'collapse',
    marginTop: '20px',
    color: 'white',
  };

  const cellStyle: React.CSSProperties = {
    padding: '12px',
    borderBottom: '1px solid #374151',
    textAlign: 'left',
  };

  const deleteButtonStyle: React.CSSProperties = {
    padding: '6px 12px',
    backgroundColor: '#ef4444',
    color: 'white',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
  };

  const editButtonStyle: React.CSSProperties = {
    padding: '6px 12px',
    backgroundColor: '#3b82f6',
    color: 'white',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    marginRight: '8px',
  };

  const saveButtonStyle: React.CSSProperties = {
    padding: '6px 12px',
    backgroundColor: '#10b981',
    color: 'white',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    marginRight: '8px',
  };

  const cancelButtonStyle: React.CSSProperties = {
    padding: '6px 12px',
    backgroundColor: '#6b7280',
    color: 'white',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    marginRight: '8px',
  };

  const priceInputStyle: React.CSSProperties = {
    padding: '6px 8px',
    borderRadius: '4px',
    border: '1px solid #374151',
    backgroundColor: '#1f2937',
    color: 'white',
    width: '120px',
    fontSize: '14px',
  };

  // Sync toolbar button styles — CSS Variables compatible with Dark Theme
  const logButtonStyle: React.CSSProperties = {
    padding: '8px 14px',
    backgroundColor: 'var(--bg-surface, #1f2937)',
    color: 'var(--text-main, white)',
    border: '1px solid var(--border, #374151)',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: 600,
    transition: 'background-color 0.2s',
  };

  const exportButtonStyle: React.CSSProperties = {
    padding: '8px 14px',
    backgroundColor: 'var(--bg-surface, #1f2937)',
    color: 'var(--text-main, white)',
    border: '1px solid var(--border, #374151)',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: 600,
    transition: 'background-color 0.2s',
  };

  const handleAddItem = () => {
    if (newItem.name && newItem.price) {
      const maxId = localMenuCategories.reduce((max, category) => {
        const categoryMaxId = Math.max(...category.items.map((item) => item.id), 0);
        return Math.max(max, categoryMaxId);
      }, 0);

      const item: MenuItem = {
        id: maxId + 1,
        name: newItem.name,
        price: Number(newItem.price),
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
      // Id mới có thể trùng id món đã xóa trước đó (maxId + 1) → bỏ tombstone
      onRestoreMenuItem?.(item.id);
    }
  };

  const handleDeleteItem = (categoryName: string, itemId: number) => {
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
    }
  };

  const handleDeleteCategory = (categoryName: string) => {
    if (localMenuCategories.length > 1) {
      const updatedCategories = localMenuCategories.filter((cat) => cat.name !== categoryName);
      setLocalMenuCategories(updatedCategories);
      setSelectedCategory(updatedCategories[0].name);

      // Gọi callback để cập nhật menu ở cấp ứng dụng
      onUpdateMenuCategories(updatedCategories);
    }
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
    const confirmed = window.confirm(
      `Xóa toàn bộ ${pendingLogs.length} log thay đổi? Chỉ xóa sau khi đã đồng bộ vào code gốc.`
    );
    if (!confirmed) return;
    try {
      localStorage.removeItem(LOG_STORAGE_KEY);
    } catch (err) {
      console.error('[MenuView] Failed to clear log:', err);
    }
    setPendingLogs([]);
    setShowLogModal(false);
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

  const categoryFormStyle: React.CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    marginBottom: '16px',
  };

  const categoryStyle: React.CSSProperties = {
    padding: '8px 16px',
    backgroundColor: '#374151',
    color: 'white',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    marginRight: '8px',
    marginBottom: '8px',
  };

  const activeCategoryStyle: React.CSSProperties = {
    ...categoryStyle,
    backgroundColor: '#10b981',
  };

  const categoriesWrapperStyle: React.CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    marginBottom: '20px',
  };

  return (
    <div style={containerStyle}>
      <div style={wrapperStyle}>
        <div style={headerStyle}>
          <h1 style={titleStyle}>Quản Lý Menu</h1>
          <button
            onClick={onBack}
            style={backButtonStyle}
            onMouseOver={(e) => (e.currentTarget.style.backgroundColor = '#1f2937')}
            onMouseOut={(e) => (e.currentTarget.style.backgroundColor = '#6b7280')}
          >
            Quay lại
          </button>
        </div>

        {/* Toolbar: Log & Export */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '10px',
            marginBottom: '16px',
          }}
        >
          <button
            style={logButtonStyle}
            onClick={handleOpenLogModal}
            onMouseOver={(e) => (e.currentTarget.style.backgroundColor = '#374151')}
            onMouseOut={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-surface, #1f2937)')}
          >
            📋 Log Thay Đổi ({pendingLogs.length})
          </button>
          <button
            style={exportButtonStyle}
            onClick={handleExportFullMenu}
            onMouseOver={(e) => (e.currentTarget.style.backgroundColor = '#374151')}
            onMouseOut={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-surface, #1f2937)')}
          >
            📤 Xuất Full Menu Thiết Bị
          </button>
        </div>

        <div style={categoriesWrapperStyle}>
          <div style={{ width: '100%' }}>
            {showCategoryForm ? (
              <div style={categoryFormStyle}>
                <input
                  style={inputStyle}
                  type="text"
                  placeholder="Tên nhóm mới"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                />
                <button style={addButtonStyle} onClick={handleAddCategory}>
                  Thêm nhóm
                </button>
                <button
                  style={backButtonStyle}
                  onClick={() => {
                    setShowCategoryForm(false);
                    setNewCategory('');
                  }}
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button style={addButtonStyle} onClick={() => setShowCategoryForm(true)}>
                + Thêm nhóm mới
              </button>
            )}
          </div>

          {localMenuCategories.map((category) => (
            <div key={category.name} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {editingCategory === category.name ? (
                <div style={categoryFormStyle}>
                  <input
                    style={inputStyle}
                    type="text"
                    placeholder="Tên nhóm mới"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                  />
                  <button style={addButtonStyle} onClick={() => handleEditCategory(category.name)}>
                    Lưu
                  </button>
                  <button
                    style={backButtonStyle}
                    onClick={() => {
                      setEditingCategory(null);
                      setNewCategory('');
                    }}
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <>
                  <button
                    style={category.name === selectedCategory ? activeCategoryStyle : categoryStyle}
                    onClick={() => setSelectedCategory(category.name)}
                  >
                    {category.name}
                  </button>
                  <button
                    style={{ ...deleteButtonStyle, padding: '4px 8px' }}
                    onClick={() => setEditingCategory(category.name)}
                  >
                    Sửa
                  </button>
                  <button
                    style={{ ...deleteButtonStyle, padding: '4px 8px' }}
                    onClick={() => handleDeleteCategory(category.name)}
                    disabled={localMenuCategories.length <= 1}
                  >
                    Xóa
                  </button>
                </>
              )}
            </div>
          ))}
        </div>

        <div style={formStyle}>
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
            placeholder="Giá"
            value={newItem.price || ''}
            onChange={(e) => setNewItem({ ...newItem, price: Number(e.target.value) })}
          />
          <button
            style={addButtonStyle}
            onClick={handleAddItem}
            onMouseOver={(e) => (e.currentTarget.style.backgroundColor = '#059669')}
            onMouseOut={(e) => (e.currentTarget.style.backgroundColor = '#10b981')}
          >
            Thêm vào {selectedCategory}
          </button>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={cellStyle}>Tên món</th>
                <th style={cellStyle}>Giá</th>
                <th style={cellStyle}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {localMenuCategories
                .find((category) => category.name === selectedCategory)
                ?.items.map((item) => {
                  const isEditing =
                    editingPriceItem?.categoryName === selectedCategory &&
                    editingPriceItem?.itemId === item.id;
                  return (
                    <tr key={item.id}>
                      <td style={cellStyle}>{item.name}</td>
                      <td style={cellStyle}>
                        {isEditing ? (
                          <input
                            type="number"
                            style={priceInputStyle}
                            value={editingPrice}
                            onChange={(e) => setEditingPrice(Number(e.target.value))}
                            min="0"
                            step="1000"
                          />
                        ) : (
                          item.price.toLocaleString() + 'đ'
                        )}
                      </td>
                      <td style={cellStyle}>
                        {isEditing ? (
                          <>
                            <button
                              style={saveButtonStyle}
                              onClick={handleSavePrice}
                              onMouseOver={(e) =>
                                (e.currentTarget.style.backgroundColor = '#059669')
                              }
                              onMouseOut={(e) =>
                                (e.currentTarget.style.backgroundColor = '#10b981')
                              }
                            >
                              Lưu
                            </button>
                            <button
                              style={cancelButtonStyle}
                              onClick={handleCancelEditPrice}
                              onMouseOver={(e) =>
                                (e.currentTarget.style.backgroundColor = '#4b5563')
                              }
                              onMouseOut={(e) =>
                                (e.currentTarget.style.backgroundColor = '#6b7280')
                              }
                            >
                              Hủy
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              style={editButtonStyle}
                              onClick={() =>
                                handleStartEditPrice(selectedCategory, item.id, item.price)
                              }
                              onMouseOver={(e) =>
                                (e.currentTarget.style.backgroundColor = '#2563eb')
                              }
                              onMouseOut={(e) =>
                                (e.currentTarget.style.backgroundColor = '#3b82f6')
                              }
                            >
                              Sửa giá
                            </button>
                            <button
                              style={deleteButtonStyle}
                              onClick={() => handleDeleteItem(selectedCategory, item.id)}
                              onMouseOver={(e) =>
                                (e.currentTarget.style.backgroundColor = '#dc2626')
                              }
                              onMouseOut={(e) =>
                                (e.currentTarget.style.backgroundColor = '#ef4444')
                              }
                            >
                              Xóa
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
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
    </div>
  );
};

export default MenuView;
