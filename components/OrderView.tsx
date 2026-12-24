import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import type {
  TableData,
  MenuCategory,
  MenuItem,
  OrderItem,
  PaymentMethod,
  ToppingItem,
  TableTransferMode,
} from '../src/types';
import OrderHeader from './order/OrderHeader';
import MenuPanel from './order/MenuPanel';
import OrderPanel from './order/OrderPanel';
import NoteModal from './NoteModal';
import PaymentMethodModal from './PaymentMethodModal';
import TableTransferModal from './TableTransferModal';
import ToppingsModal from './ToppingsModal';
import Toast from './Toast';
import { calcOrderTotal, countOrderItems } from '../src/lib/order-utils';

interface OrderViewProps {
  table: TableData;
  menuCategories: MenuCategory[];
  allTables: TableData[];
  onBack: () => void;
  onHome: () => void;
  onAddItem: (
    tableId: number,
    menuItems: { menuItem: MenuItem; toppings?: ToppingItem[] }[]
  ) => void;
  onUpdateQuantity: (tableId: number, menuItemId: number, change: number) => void;
  onPayment: (tableId: number, paymentMethod: PaymentMethod) => void;
  onUpdateNote: (tableId: number, menuItemId: number, note: string) => void;
  onMoveTable: (fromId: number, toId: number) => void;
  onMergeFromTable: (currentId: number, sourceId: number) => void;
  onAddTopping?: (
    tableId: number,
    mainItemId: number,
    toppings: { id: number; name: string; price: number; quantity: number }[]
  ) => void;
}

const OrderView: React.FC<OrderViewProps> = ({
  table,
  menuCategories,
  allTables,
  onBack,
  onHome,
  onAddItem,
  onUpdateQuantity,
  onPayment,
  onUpdateNote,
  onMoveTable,
  onMergeFromTable,
  onAddTopping,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>(menuCategories[0]?.name ?? '');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingNoteItem, setEditingNoteItem] = useState<OrderItem | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [transferMode, setTransferMode] = useState<TableTransferMode | null>(null);
  const [showToppingsModal, setShowToppingsModal] = useState(false);
  const [selectedOrderItemForToppings, setSelectedOrderItemForToppings] =
    useState<OrderItem | null>(null);
  const [, headerTick] = useState(0);

  const currentOrderRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (table.status !== 'occupied' || !table.occupiedSince) return;
    const id = window.setInterval(() => headerTick((n) => n + 1), 30000);
    return () => window.clearInterval(id);
  }, [table.status, table.occupiedSince]);

  const total = useMemo(() => calcOrderTotal(table.order ?? []), [table.order]);

  const order = useMemo(() => table.order ?? [], [table.order]);

  const { mainCount, toppingCount, snackCount, shipCount, otherCount } = useMemo(
    () => countOrderItems(table.order ?? [], menuCategories),
    [table.order, menuCategories]
  );

  const orderSummaryTitle =
    mainCount === 0 && toppingCount === 0 && snackCount === 0 && shipCount === 0 && otherCount === 0
      ? 'Đơn hàng hiện tại (0 món)'
      : `Đơn hàng hiện tại — Đồ uống: ${mainCount}, Topping: ${toppingCount}, Snack: ${snackCount}` +
        (shipCount > 0 ? `, Ship: ${shipCount}` : '') +
        (otherCount > 0 ? `, Khác: ${otherCount}` : '');

  const availableToppings = useMemo(
    () =>
      menuCategories
        .filter((cat) => cat.name.toLowerCase().includes('topping'))
        .flatMap((cat) => cat.items)
        .map((item) => ({ id: item.id, name: item.name, price: item.price, quantity: 1 })),
    [menuCategories]
  );

  const moveCandidates = useMemo(
    () =>
      allTables.filter(
        (t) => t.id !== table.id && t.status === 'available' && t.order.length === 0
      ),
    [allTables, table.id]
  );

  const mergeCandidates = useMemo(
    () =>
      allTables.filter((t) => t.id !== table.id && t.status === 'occupied' && t.order.length > 0),
    [allTables, table.id]
  );

  const handleAddMenuItem = useCallback(
    (menuItem: MenuItem) => {
      onAddItem(table.id, [{ menuItem }]);
      setToastMessage(`Đã thêm «${menuItem.name}»`);
    },
    [onAddItem, table.id]
  );

  const handleToastDone = useCallback(() => setToastMessage(null), []);

  

  const pageBg = 'var(--bg-page)';

  if (!table || table.order === undefined) {
    return <div style={{ padding: 24, color: 'var(--text-main)' }}>Đang tải...</div>;
  }

  return (
    <div
      ref={scrollRef}
      style={{
        maxWidth: '480px',
        margin: '0 auto',
        padding: '0 15px',
        paddingTop: 'calc(52px + env(safe-area-inset-top, 0px))',
        paddingBottom: '100px',
        backgroundColor: pageBg,
        height: '100dvh',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        boxSizing: 'border-box',
      }}
    >
      <OrderHeader
        table={table}
        onBack={onBack}
        onHome={onHome}
        onClickTitle={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
      />

      <p
        style={{
          fontSize: '13px',
          color: 'var(--text-muted)',
          margin: '4px 0 0 0',
        }}
      >
        Chuyển / gộp bàn khi khách đổi chỗ. Thêm món sẽ có thông báo nhỏ phía dưới.
      </p>

      <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
        <button
          type="button"
          style={{
            flex: 1,
            padding: '8px 10px',
            fontSize: '13px',
            fontWeight: 600,
            borderRadius: '8px',
            border: '1px solid var(--border)',
            background: 'var(--bg-surface)',
            color: 'var(--text-main)',
            cursor: 'pointer',
            opacity: table.order.length === 0 || moveCandidates.length === 0 ? 0.45 : 1,
          }}
          onClick={() => setTransferMode('move')}
          disabled={table.order.length === 0 || moveCandidates.length === 0}
        >
          Chuyển bàn
        </button>
        <button
          type="button"
          style={{
            flex: 1,
            padding: '8px 10px',
            fontSize: '13px',
            fontWeight: 600,
            borderRadius: '8px',
            border: '1px solid var(--border)',
            background: 'var(--bg-surface)',
            color: 'var(--text-main)',
            cursor: 'pointer',
            opacity: mergeCandidates.length === 0 ? 0.45 : 1,
          }}
          onClick={() => setTransferMode('merge')}
          disabled={mergeCandidates.length === 0}
        >
          Gộp bàn
        </button>
      </div>

      <MenuPanel
        menuCategories={menuCategories}
        selectedCategory={selectedCategory}
        searchQuery={searchQuery}
        onCategoryChange={setSelectedCategory}
        onSearchChange={setSearchQuery}
        onAddItem={handleAddMenuItem}
      />

      <OrderPanel
        order={order}
        menuCategories={menuCategories}
        orderSummaryTitle={orderSummaryTitle}
        onUpdateQuantity={(menuItemId, change) => onUpdateQuantity(table.id, menuItemId, change)}
        onEditNote={setEditingNoteItem}
        onOpenToppings={(item) => {
          setSelectedOrderItemForToppings(item);
          setShowToppingsModal(true);
        }}
        panelRef={currentOrderRef}
      />

      

      <div
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          maxWidth: '480px',
          margin: '0 auto',
          backgroundColor: 'var(--bg-surface)',
          padding: '15px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          boxShadow: '0 -2px 10px rgba(0,0,0,0.35)',
          zIndex: 100,
          borderTop: '1px solid var(--border)',
        }}
      >
        <button
          type="button"
          onClick={() =>
            currentOrderRef.current?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            })
          }
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            fontSize: '18px',
            fontWeight: 600,
            color: 'var(--text-main)',
          }}
        >
          Tổng cộng: {total.toLocaleString()}đ
        </button>
        <button
          style={{
            backgroundColor: '#3498db',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            padding: '12px 25px',
            fontSize: '16px',
            fontWeight: 600,
            cursor: 'pointer',
            opacity: table.order.length === 0 ? 0.45 : 1,
          }}
          onClick={() => setShowPaymentModal(true)}
          disabled={table.order.length === 0}
        >
          Thanh toán
        </button>
      </div>

      {editingNoteItem && (
        <NoteModal
          key={`${editingNoteItem.menuItem.id}-${editingNoteItem.note ?? ''}`}
          item={editingNoteItem}
          onClose={() => setEditingNoteItem(null)}
          onSave={(note) => {
            onUpdateNote(table.id, editingNoteItem.menuItem.id, note);
          }}
        />
      )}

      {showToppingsModal && selectedOrderItemForToppings && (
        <ToppingsModal
          menuItem={selectedOrderItemForToppings.menuItem}
          availableToppings={availableToppings}
          initialToppings={selectedOrderItemForToppings.toppings ?? []}
          onConfirm={(selectedToppings) => {
            onAddTopping?.(
              table.id,
              selectedOrderItemForToppings.menuItem.id,
              selectedToppings.map((t) => ({
                id: t.id,
                name: t.name,
                price: t.price,
                quantity: t.quantity,
              }))
            );
            setShowToppingsModal(false);
            setSelectedOrderItemForToppings(null);
          }}
          onClose={() => {
            setShowToppingsModal(false);
            setSelectedOrderItemForToppings(null);
          }}
        />
      )}

      {showPaymentModal && (
        <PaymentMethodModal
          total={total}
          onSelect={(method) => {
            onPayment(table.id, method);
            setShowPaymentModal(false);
          }}
          onClose={() => setShowPaymentModal(false)}
          receipt={
            table.order.length > 0
              ? { tableLabel: table.name, items: table.order, menuCategories }
              : undefined
          }
        />
      )}

      {transferMode && (
        <TableTransferModal
          mode={transferMode}
          tables={transferMode === 'move' ? moveCandidates : mergeCandidates}
          onClose={() => setTransferMode(null)}
          onPick={(targetId) => {
            if (transferMode === 'move') {
              onMoveTable(table.id, targetId);
            } else {
              onMergeFromTable(table.id, targetId);
            }
            setTransferMode(null);
          }}
        />
      )}

      {toastMessage && <Toast message={toastMessage} onDone={handleToastDone} />}
    </div>
  );
};

export default OrderView;
