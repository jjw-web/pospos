import React from 'react';

interface HistoryActionBarProps {
  totalBills: number;
  selectedCount: number;
  isAllSelected: boolean;
  onToggleSelectAll: () => void;
  onDeleteSelected: () => void;
  onClearAll: () => void;
  onExportSelected: () => void;
  onRevertSelected: () => void;
  canRevert: boolean;
}

const HistoryActionBar: React.FC<HistoryActionBarProps> = ({
  totalBills,
  selectedCount,
  isAllSelected,
  onToggleSelectAll,
  onDeleteSelected,
  onClearAll,
  onExportSelected,
  onRevertSelected,
  canRevert,
}) => {
  const btnBase: React.CSSProperties = {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-main)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    padding: '10px 12px',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
    textAlign: 'center',
    minHeight: '42px',
  };

  const dangerBtn: React.CSSProperties = {
    ...btnBase,
    backgroundColor: '#e74c3c',
    color: 'white',
    border: 'none',
  };

  // Nút mờ đi khi không bấm được thay vì trông như bấm được rồi đứng yên
  const disabledStyle: React.CSSProperties = { opacity: 0.45, cursor: 'not-allowed' };
  // Xuất ảnh/Hoàn tác chỉ tác động đúng 1 bill — chọn nhiều bill thì khóa hai nút này
  const singleSelectOnly = selectedCount !== 1;

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(3, 1fr)',
        gap: '10px',
        padding: '15px 0',
      }}
    >
      <button
        style={{ ...btnBase, ...(totalBills === 0 ? disabledStyle : {}) }}
        onClick={onToggleSelectAll}
        disabled={totalBills === 0}
      >
        {isAllSelected ? 'Bỏ chọn tất cả' : `Chọn tất cả (${totalBills})`}
      </button>
      <button
        style={{ ...btnBase, ...(selectedCount === 0 ? disabledStyle : {}) }}
        onClick={onDeleteSelected}
        disabled={selectedCount === 0}
      >
        Xóa mục đã chọn ({selectedCount})
      </button>
      <button
        style={{ ...dangerBtn, ...(totalBills === 0 ? disabledStyle : {}) }}
        onClick={onClearAll}
        disabled={totalBills === 0}
      >
        Xóa tất cả
      </button>
      <button
        style={{ ...btnBase, ...(singleSelectOnly ? disabledStyle : {}) }}
        onClick={onExportSelected}
        disabled={singleSelectOnly}
        title="Chỉ xuất được ảnh một hóa đơn — chọn đúng 1 hóa đơn"
      >
        Xuất ảnh ({selectedCount})
      </button>
      <button
        style={{ ...btnBase, ...(singleSelectOnly || !canRevert ? disabledStyle : {}) }}
        onClick={onRevertSelected}
        disabled={singleSelectOnly || !canRevert}
        title="Chỉ hoàn tác được một hóa đơn — chọn đúng 1 hóa đơn"
      >
        Hoàn tác
      </button>
    </div>
  );
};

export default React.memo(HistoryActionBar);
