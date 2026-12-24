import React, { useCallback, useMemo } from 'react';
import type { MenuCategory, MenuItem } from '../../src/types';
import { normalizeVietnamese } from '../../src/lib/string-utils';
import SearchBar from '../SearchBar';

interface MenuPanelProps {
  menuCategories: MenuCategory[];
  selectedCategory: string;
  searchQuery: string;
  onCategoryChange: (name: string) => void;
  onSearchChange: (q: string) => void;
  onAddItem: (item: MenuItem) => void;
}

const MenuPanel: React.FC<MenuPanelProps> = ({
  menuCategories,
  selectedCategory,
  searchQuery,
  onCategoryChange,
  onSearchChange,
  onAddItem,
}) => {
  const handleClear = useCallback(() => {
    onSearchChange('');
  }, [onSearchChange]);

  // Trim để khoảng trắng thừa (đầu/cuối/giữa từ, hoặc toàn khoảng trắng)
  // không làm mất kết quả hay ẩn lưới category oan.
  const trimmedSearchQuery = searchQuery.trim();
  const isSearching = trimmedSearchQuery.length > 0;

  const filteredItems = useMemo(() => {
    if (!trimmedSearchQuery) {
      const category = menuCategories.find((cat) => cat.name === selectedCategory);
      // Đóng dấu nhóm vào snapshot món: bill cũ vẫn phân loại đúng kể cả
      // khi món đã bị xóa khỏi menu hiện tại.
      return category ? category.items.map((i) => ({ ...i, category: category.name })) : [];
    }

    // Tách token để gõ sai thứ tự từ vẫn khớp; ghép cả tên nhóm để
    // gõ tên nhóm (vd "sinh to", "ca phe") cũng tìm được món trong nhóm.
    const rawQuery = trimmedSearchQuery.replace(/\s+/g, ' ').toLowerCase();
    const normalizedQuery = normalizeVietnamese(trimmedSearchQuery).replace(/\s+/g, ' ').trim();
    const tokens = normalizedQuery.split(' ').filter(Boolean);
    // Query chỉ chứa ký tự bị bỏ dấu xóa hết (vd dấu thanh rời) → không có token
    if (tokens.length === 0) return [];

    return menuCategories
      .flatMap((cat) => cat.items.map((item) => ({ item, categoryName: cat.name })))
      .filter(({ item, categoryName }) => {
        const normalizedName = normalizeVietnamese(item.name);
        if (tokens.every((token) => normalizedName.includes(token))) return true;
        const normalizedCategoryAndName = normalizeVietnamese(`${categoryName} ${item.name}`);
        return tokens.every((token) => normalizedCategoryAndName.includes(token));
      })
      .map(({ item, categoryName }) => {
        // Ưu tiên khớp đúng nguyên văn có dấu trước (vd "dừa" trước "dứa"
        // dù bỏ dấu cả hai cùng thành "dua"), rồi mới đến khớp đã bỏ dấu.
        const normalizedName = normalizeVietnamese(item.name);
        const rawName = item.name.trim().toLowerCase();
        let rank = 5;
        if (rawName === rawQuery) rank = 0;
        else if (normalizedName === normalizedQuery) rank = 1;
        else if (normalizedName.startsWith(normalizedQuery)) rank = 2;
        else if (normalizedName.includes(normalizedQuery)) rank = 3;
        else if (tokens.every((token) => normalizedName.includes(token))) rank = 4;
        return { item, categoryName, rank };
      })
      .sort((a, b) => a.rank - b.rank)
      .map(({ item, categoryName }) => ({ ...item, category: categoryName }));
  }, [menuCategories, selectedCategory, trimmedSearchQuery]);

  return (
    <>
      <div style={{ margin: '15px 0' }}>
        <SearchBar
          searchQuery={searchQuery}
          setSearchQuery={onSearchChange}
          placeholder="Tìm kiếm món ăn..."
          onClear={handleClear}
        />
      </div>

      {!isSearching && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '12px',
            marginBottom: '20px',
          }}
        >
          {menuCategories.map((category) => (
            <div
              key={category.name}
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderRadius: '10px',
                padding: '15px 10px',
                textAlign: 'center',
                cursor: 'pointer',
                border: `1px solid ${
                  selectedCategory === category.name && !isSearching ? '#3498db' : 'var(--border)'
                }`,
                boxShadow:
                  selectedCategory === category.name && !isSearching
                    ? '0 4px 8px rgba(52,152,219,0.2)'
                    : '0 2px 5px rgba(0,0,0,0.2)',
                transform:
                  selectedCategory === category.name && !isSearching ? 'translateY(-3px)' : 'none',
                transition: 'all 0.2s',
              }}
              onClick={() => {
                onCategoryChange(category.name);
                onSearchChange('');
              }}
            >
              <div style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-main)' }}>
                {category.name}
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginBottom: '20px' }}>
        {filteredItems.map((item) => (
          <div
            key={item.id}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '15px',
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '8px',
              marginBottom: '10px',
              cursor: 'pointer',
              border: '1px solid var(--border)',
            }}
            onClick={() => onAddItem(item)}
          >
            <div>
              <div style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-main)' }}>
                {item.name}
              </div>
              <div
                style={{
                  fontSize: '15px',
                  color: '#3498db',
                  fontWeight: 'bold',
                }}
              >
                {item.price.toLocaleString()}đ
              </div>
            </div>
            <span style={{ fontSize: '24px', color: '#3498db' }}>+</span>
          </div>
        ))}
        {isSearching && filteredItems.length === 0 && (
          <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)' }}>
            Không tìm thấy món nào — thử gõ tên khác.
          </div>
        )}
      </div>
    </>
  );
};

export default React.memo(MenuPanel);
