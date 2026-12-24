import React, { useState, useMemo, useCallback, useEffect, Suspense, lazy } from 'react';
import type { PaymentMethod, Bill, AppScreen } from './src/types';
import { DB_KEYS } from './src/lib/db';
import { getVersionUpdateInfo, applyVersionUpdate, ensureStorageReady } from './src/lib/version-manager';
import { flushStorageWrites } from './src/lib/safe-storage';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { useTableManager } from './src/hooks/useTableManager';
import { useHistoryManager } from './src/hooks/useHistoryManager';
import { useMenuManager } from './src/hooks/useMenuManager';
import { useSwipeBack } from './src/hooks/useSwipeBack';
import InsideView from './components/InsideView';
import OutsideView from './components/OutsideView';
import OrderView from './components/OrderView';
import StartView from './components/StartView';
import ViewSelectionView from './components/ViewSelectionView';

const HistoryView = lazy(() => import('./components/HistoryView'));
const MenuView = lazy(() => import('./components/MenuView'));
const QRView = lazy(() => import('./components/QRView'));
const DailySummaryView = lazy(() => import('./components/DailySummaryView'));

const LoadingScreen: React.FC = () => (
  <div
    style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '100vh',
      backgroundColor: 'var(--bg-page)',
      color: 'var(--text-muted)',
      fontSize: '16px',
      gap: '16px',
    }}
  >
    <div
      style={{
        width: '40px',
        height: '40px',
        border: '4px solid var(--border)',
        borderTopColor: '#3498db',
        borderRadius: '50%',
        animation: 'spin 0.8s linear infinite',
      }}
    />
    <style>{`
      @keyframes spin {
        to { transform: rotate(360deg); }
      }
    `}</style>
    Đang tải...
  </div>
);

function loadScreenSync(): AppScreen {
  try {
    const saved = localStorage.getItem(DB_KEYS.CURRENT_SCREEN);
    const valid: AppScreen[] = [
      'start',
      'viewSelection',
      'inside',
      'outside',
      'order',
      'history',
      'menu',
      'qr',
      'dailySummary',
    ];
    if (saved && valid.includes(saved as AppScreen)) {
      return saved as AppScreen;
    }
  } catch {
    // ignore
  }
  return 'start';
}

function loadSelectedTableIdSync(): number | null {
  try {
    const saved = localStorage.getItem(DB_KEYS.SELECTED_TABLE_ID);
    if (!saved) return null;
    const parsed = parseInt(saved, 10);
    return Number.isNaN(parsed) ? null : parsed;
  } catch {
    return null;
  }
}

const App: React.FC = () => {
  const [currentScreen, setCurrentScreen] = useState<AppScreen>(loadScreenSync);
  const [selectedTableId, setSelectedTableId] = useState<number | null>(loadSelectedTableIdSync);
  const [versionUpdate] = useState<ReturnType<typeof getVersionUpdateInfo> | null>(() => {
    const info = getVersionUpdateInfo();
    return info.hasUpdate && info.oldVersion !== null ? info : null;
  });

  useEffect(() => {
    // Khởi động storage đúng một lần, đúng trình tự (snapshot premigration +
    // nâng cấp data) trước mọi lần đọc của các hook. Singleton nên gọi ở đây
    // hay trong từng hook đều chỉ chạy một lần.
    void ensureStorageReady();
  }, []);

  useEffect(() => {
    // Ép lưu khi app xuống nền (khóa máy/vuốt tắt): chờ hàng đợi ghi hoàn tất.
    // Không đảm bảo tuyệt đối nếu tiến trình bị kill ngay, nhưng localStorage
    // đã ghi đồng bộ tại thời điểm thao tác nên bản mới nhất vẫn an toàn —
    // flush ở đây là lớp bảo hiểm thêm cho IndexedDB.
    const flush = () => {
      void flushStorageWrites();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  const tableManager = useTableManager();
  const historyManager = useHistoryManager();
  const menuManager = useMenuManager();

  const allLoaded = tableManager.isLoaded && historyManager.isLoaded && menuManager.isLoaded;

  useEffect(() => {
    // Bọc try/catch: hết quota localStorage chỉ mất lưu màn hình, không
    // được văng ErrorBoundary chỉ vì effect ghi tiện ích này lỗi.
    try {
      localStorage.setItem(DB_KEYS.CURRENT_SCREEN, currentScreen);
    } catch (err) {
      console.error('[App] Khong luu duoc currentScreen:', err);
    }
  }, [currentScreen]);

  useEffect(() => {
    try {
      if (selectedTableId !== null) {
        localStorage.setItem(DB_KEYS.SELECTED_TABLE_ID, String(selectedTableId));
      } else {
        localStorage.removeItem(DB_KEYS.SELECTED_TABLE_ID);
      }
    } catch (err) {
      console.error('[App] Khong luu duoc selectedTableId:', err);
    }
  }, [selectedTableId]);

  const selectedTable = useMemo(
    () => (selectedTableId !== null ? (tableManager.tables.get(selectedTableId) ?? null) : null),
    [selectedTableId, tableManager.tables]
  );

  const insideStats = useMemo(
    () => ({
      occupied: tableManager.insideTables.filter((t) => t.status === 'occupied').length,
      total: tableManager.insideTables.length,
    }),
    [tableManager.insideTables]
  );

  const outsideStats = useMemo(
    () => ({
      occupied: tableManager.outsideTables.filter((t) => t.status === 'occupied').length,
      total: tableManager.outsideTables.length,
    }),
    [tableManager.outsideTables]
  );

  const handleTableSelect = useCallback((tableId: number) => {
    setSelectedTableId(tableId);
    setCurrentScreen('order');
  }, []);

  const handlePayment = useCallback(
    (tableId: number, method: PaymentMethod) => {
      const bill = tableManager.checkoutTable(tableId, method);
      if (!bill) return;
      historyManager.addBill(bill);
      const table = tableManager.tables.get(tableId);
      setCurrentScreen(table?.layout === 'Inside' ? 'inside' : 'outside');
      setSelectedTableId(null);
    },
    [tableManager, historyManager]
  );

  const handleRevertBill = useCallback(
    (bill: Bill) => {
      tableManager.revertBill(bill);
      historyManager.removeBill(bill.id);
    },
    [tableManager, historyManager]
  );

  const allTables = useMemo(() => Array.from(tableManager.tables.values()), [tableManager.tables]);

  const handleSwipeBack = useCallback(() => {
    switch (currentScreen) {
      case 'order':
        setCurrentScreen(selectedTable?.layout === 'Inside' ? 'inside' : 'outside');
        break;
      case 'inside':
      case 'outside':
      case 'history':
      case 'menu':
      case 'qr':
      case 'dailySummary':
        setCurrentScreen('viewSelection');
        break;
      case 'viewSelection':
        setCurrentScreen('start');
        break;
      default:
        break;
    }
  }, [currentScreen, selectedTable]);

  useSwipeBack({ onSwipeBack: handleSwipeBack, enabled: allLoaded });

  if (!allLoaded) {
    return <LoadingScreen />;
  }

  const renderScreen = () => {
    switch (currentScreen) {
      case 'start':
        return <StartView onStart={() => setCurrentScreen('viewSelection')} />;

      case 'viewSelection':
        return (
          <ViewSelectionView
            onSelect={(view) => setCurrentScreen(view as AppScreen)}
            onBack={() => setCurrentScreen('start')}
            onHistory={() => setCurrentScreen('history')}
            onQR={() => setCurrentScreen('qr')}
            insideStats={insideStats}
            outsideStats={outsideStats}
          />
        );

      case 'inside':
        return (
          <InsideView
            tables={tableManager.insideTables}
            onTableSelect={handleTableSelect}
            onBack={() => setCurrentScreen('viewSelection')}
          />
        );

      case 'outside':
        return (
          <OutsideView
            tables={tableManager.outsideTables}
            onTableSelect={handleTableSelect}
            onBack={() => setCurrentScreen('viewSelection')}
          />
        );

      case 'order':
        if (!selectedTable) {
          return (
            <ViewSelectionView
              onSelect={(view) => setCurrentScreen(view as AppScreen)}
              onBack={() => setCurrentScreen('start')}
              onHistory={() => setCurrentScreen('history')}
              onQR={() => setCurrentScreen('qr')}
              insideStats={insideStats}
              outsideStats={outsideStats}
            />
          );
        }
        return (
          <OrderView
            // Remount khi đổi bàn: reset tìm kiếm/category/toast/scroll của bàn cũ
            key={selectedTable.id}
            table={selectedTable}
            menuCategories={menuManager.menuCategories}
            allTables={allTables}
            onBack={() =>
              setCurrentScreen(selectedTable.layout === 'Inside' ? 'inside' : 'outside')
            }
            onHome={() => setCurrentScreen('viewSelection')}
            onAddItem={tableManager.addItemsToTable}
            onUpdateQuantity={tableManager.updateItemQuantity}
            onPayment={handlePayment}
            onUpdateNote={tableManager.updateItemNote}
            onMoveTable={(fromId, toId) => {
              tableManager.moveTable(fromId, toId);
              setSelectedTableId(toId);
            }}
            onMergeFromTable={tableManager.mergeTables}
            onAddTopping={tableManager.addToppingToItem}
          />
        );

      case 'history':
        return (
          <HistoryView
            history={historyManager.history}
            onClearHistory={historyManager.clearHistory}
            onDeleteSelected={historyManager.deleteBills}
            onBack={() => setCurrentScreen('viewSelection')}
            menuCategories={menuManager.menuCategories}
            onRevertBill={handleRevertBill}
          />
        );

      case 'menu':
        return (
          <MenuView
            onBack={() => setCurrentScreen('viewSelection')}
            menuCategories={menuManager.menuCategories}
            onUpdateMenuCategories={menuManager.updateMenuCategories}
            deletedMenuItemIds={menuManager.deletedMenuItemIds}
            onDeleteMenuItems={menuManager.markMenuItemsDeleted}
            onDeleteCategory={menuManager.markMenuCategoryDeleted}
            onRestoreCategory={menuManager.restoreMenuCategory}
          />
        );

      case 'qr':
        return <QRView onBack={() => setCurrentScreen('viewSelection')} />;

      case 'dailySummary':
        return (
          <DailySummaryView
            history={historyManager.history}
            onBack={() => setCurrentScreen('viewSelection')}
          />
        );

      default:
        return <StartView onStart={() => setCurrentScreen('viewSelection')} />;
    }
  };

  return (
    <ErrorBoundary>
      {versionUpdate && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 9998,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            padding: '10px 16px',
            paddingTop: 'calc(10px + env(safe-area-inset-top, 0px))',
            backgroundColor: '#10b981',
            color: 'white',
            fontSize: '14px',
            fontWeight: 700,
            textAlign: 'center',
            boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
            animation: 'versionPulse 1.6s ease-in-out infinite',
          }}
          role="alert"
        >
          <style>{`@keyframes versionPulse { 0%,100% { opacity: 1 } 50% { opacity: 0.85 } }`}</style>
          <span>🚀 Đã có phiên bản mới (v{versionUpdate.newVersion})!</span>
          <button
            onClick={() => applyVersionUpdate()}
            style={{
              padding: '6px 14px',
              borderRadius: '999px',
              border: 'none',
              backgroundColor: 'white',
              color: '#059669',
              fontWeight: 800,
              fontSize: '13px',
              cursor: 'pointer',
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
            }}
          >
            Bấm để cập nhật ngay
          </button>
        </div>
      )}
      <Suspense fallback={<LoadingScreen />}>{renderScreen()}</Suspense>
    </ErrorBoundary>
  );
};

export default App;