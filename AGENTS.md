# Bống Cà Phê POS — Hướng dẫn cho Agent (bản 2.0, cập nhật 2026-12-25)

> Bản 1.0 (cấu trúc thư mục cũ, branch `refactor/all-phases`, "toàn bộ data ở localStorage", các Phase 0–8) đã lạc hậu hoàn toàn so với code thật và đã được viết lại theo lệnh quản lý. File này là nguồn sự thật hiện tại; cập nhật lại khi kiến trúc thay đổi.

## 1. Dự án là gì

POS nội bộ cho quán "Bống Cà Phê": quản lý bàn, gọi món, topping/ghi chú, thanh toán (tiền mặt/BIDV/JJW + QR VietQR kèm tiền), lịch sử, tổng kết ngày, quản lý menu, màn QR.

- **Hai bản chạy chung một bộ code nguồn:** web PWA (Vercel tự deploy khi push `main`) và app iOS IPA (Capacitor đóng gói `dist/` chạy offline).
- **Không có backend/database.** Dữ liệu nằm trên thiết bị của khách (xem mục 3).
- Production đang có người dùng thật. Mục tiêu: sửa chất lượng/lỗi bên trong, không đổi giao diện/luồng nếu quản lý không yêu cầu.

## 2. Tech stack

| Thành phần | Version |
|---|---|
| React / ReactDOM | 18.2.0 |
| TypeScript | 5.0.2 (strict) |
| Vite | 4.4.5 (+ vite-plugin-pwa) |
| Capacitor (cli/core/ios) | 8.5.0 |
| qrcode + jsqr | 1.5.x / 1.4.0 (QR offline phía máy) |
| html-to-image | 1.11.13 (xuất ảnh hóa đơn) |
| Tailwind CSS | 4.1.12 (hạn chế; chủ yếu inline style + CSS variables trong `index.css`) |

## 3. Lưu trữ dữ liệu — phần nhạy cảm nhất, đọc kỹ trước khi đụng

Ba lớp, đọc bản mới nhất thắng, tự chữa (self-heal) các lớp còn lại:

1. **IndexedDB** `bong-ca-phe-pos` / store `keyval` (`src/lib/db.ts`) — ghi chỉ coi là xong tại `transaction.oncomplete`, kết nối tự mở lại khi chết (`onclose`/`onversionchange`).
2. **localStorage** chính — ghi **đồng bộ ngay tại thời điểm gọi** `persistWithBackup` (sống sót kể cả khi app bị kill ngay sau thao tác).
3. **localStorage `*_backup`** — bản tốt gần nhất, xoay vòng trước mỗi lần ghi đè.

Mọi bản ghi bọc envelope `{ __bongEnvelope: 1, savedAt, revision, data }`;
khi đọc chọn bản thắng theo `savedAt → revision → nguồn`, có validate shape
(`src/lib/safe-storage.ts`). Heal phải đọc lại cả 3 lớp tại thời điểm chạy
và chỉ ghi đè lớp cũ hơn — xem ghi chú trong `healStorage`.

Quy trình ở mọi hook (`src/hooks/use*Manager.ts`):

- Đọc qua `readWithFallbackValidated(key, validator)` **sau** `ensureStorageReady()`.
- Persist tập trung bằng `useEffect` khi `isLoaded`, có ref chống ghi trùng.
- **Tuyệt đối không ghi storage bên trong hàm updater của `setState`** (updater phải thuần).
- Load lỗi vẫn phải `setIsLoaded(true)` với fallback + neo ref vào fallback, để app không kẹt ở màn hình chờ và không ghi đè dữ liệu thật.

### Storage keys (`DB_KEYS` trong `src/lib/db.ts`) — KHÔNG đổi tên key cũ

| Key | Nội dung |
|---|---|
| `tables` | Bàn + order đang mở (Map.entries đã serialize) |
| `history` | Hóa đơn đã thanh toán |
| `menuCategories` | Menu đã lưu trên máy |
| `deleted_menu_items` | Id món gốc đã xóa (tombstone) |
| `deleted_menu_categories` | Tên nhóm gốc đã xóa/đổi tên (tombstone) |
| `custom_qr_accounts` | QR tự thêm |
| `hidden_default_qrs` | QR mặc định đã ẩn |
| `qr_transfer_history` | Lịch sử STK tab Cash (tối đa 20) |
| `currentScreen`, `selectedTableId` | Điều hướng (ghi localStorage trực tiếp, có try/catch) |
| `app_version`, `data_version` | Version app / schema dữ liệu |

Key phụ: `*_backup` (mỗi key trên), `*_premigration_*` (snapshot trước migration đầu tiên),
`pending_menu_changes` (log thêm món/sửa giá ở Quản Lý Menu, xuất JSON về để đồng bộ vào code).

## 4. Menu — ngữ nghĩa merge (đã chốt, đổi là vỡ cập nhật giá)

`mergeMenuWithDefaults(saved, deletedItemIds, deletedCategoryNames)` gộp menu đã lưu với `MENU_CATEGORIES` trong `constants.ts`:

- **Giá và tên món gốc luôn lấy theo code** (`{...existing, price: d.price, name: d.name}`). Đây là **chủ ý**: quản lý sửa giá bằng cách sửa `constants.ts` (hoặc xuất `pending_menu_changes` từ máy rồi bake vào code) và mọi máy tự nhận giá mới khi mở app. Đừng "sửa bug" bằng cách ưu tiên giá đã lưu — sẽ giết đường cập nhật giá. Hệ quả chấp nhận được: sửa giá trên máy chỉ sống trong phiên, cần xuất Log để bền vững (MenuView đã toast nhắc).
- Món/nhóm gốc đã xóa hoặc đổi tên **không** hồi sinh nhờ tombstone (`deleted_menu_items` theo id, `deleted_menu_categories` theo tên); xóa món tự thêm không cần tombstone nhưng ghi cũng vô hại; đổi tên nhóm ghi tombstone tên cũ.
- **Không bao giờ tái dùng id món:** id mới = max(mọi id đang có, mọi id mặc định trong code, mọi id đã xóa) + 1.
- Thứ tự món theo `constants.ts`; món tự thêm trong bản lưu nối ở cuối nhóm. Id trùng tên khác giá trong constants (vd hai "Táo dứa") là tồn đọng có chủ đích giữ — sửa cần quản lý duyệt.

## 5. Kiến trúc thư mục hiện tại

```
├── App.tsx                  # điều phối màn hình, banner version, flush khi xuống nền
├── constants.ts             # MENU_CATEGORIES, QR_ACCOUNTS, INITIAL_TABLES, PREDEFINED_NOTES
├── index.tsx                # ErrorBoundary ngoài, unregister SW trên native, global error handlers
├── capacitor.config.ts      # appId com.bongcafe.pos, webDir dist — TUYỆT ĐỐI không commit server.url
├── components/
│   ├── OrderView.tsx        # màn gọi món (đổi bàn phải remount qua key={table.id} ở App)
│   ├── order/               # OrderHeader, OrderPanel, OrderItemRow, MenuPanel (tìm kiếm món)
│   ├── HistoryView.tsx + history/ (BillCard, HistoryActionBar, HistorySummaryBar)
│   ├── DailySummaryView.tsx # tổng kết ngày (tự cập nhật qua nửa đêm bằng interval 30s)
│   ├── MenuView.tsx         # Quản Lý Menu: thẻ món, tìm kiếm thông minh, log/export
│   ├── QRPanel.tsx + QRView.tsx   # tab Pics (ảnh QR) / Cash (VietQR kèm tiền)
│   ├── PaymentMethodModal.tsx     # chọn Cash/BIDV/JJW/QR; chốt 1 lần chọn (submitted), wake-lock khi hiện QR
│   ├── ConfirmDialog.tsx    # xác nhận dùng chung — KHÔNG dùng window.confirm/alert (WKWebView nuốt)
│   ├── ToppingsModal.tsx, NoteModal.tsx, TableTransferModal.tsx, SearchBar.tsx, Toast.tsx, Table.tsx
│   └── StartView/InsideView/OutsideView/ViewSelectionView.tsx, icons.tsx (chỉ HomeIcon)
├── src/hooks/  useTableManager, useHistoryManager, useMenuManager, useQRManager, useSwipeBack
├── src/lib/    db, safe-storage, version-manager, data-upgrader, merge-menu-defaults,
│               merge-orders, order-utils, daily-summary, receipt, string-utils,
│               vietqr, qr-decode, image-utils, platform, config, table-utils
├── src/types/index.ts       # nguồn types duy nhất
├── src/components/ErrorBoundary.tsx
├── public/                  # icon PWA + thư mục "QR code" (ảnh QR tĩnh)
├── ios/                     # project Capacitor (chỉ AppIcon được track; còn lại là bản sinh khi build)
└── docs/ HANDOFF.md (nhật ký ca, append-only) · TESTING_CHECKLIST.md (122 items)
```

Bất biến luồng tiền/món cần giữ:

- **Một `menuItem.id` = một dòng** trong order (key React, thao tác theo id). `mergeOrderItems` hợp nhất dòng trùng thay vì ghi đè; dữ liệu cũ trùng dòng được hợp nhất ngay lúc tải bàn. Giá khi gộp giữ theo dòng đầu tiên gặp.
- Topping tính theo dòng (không nhân số lượng món) — nhất quán ở `calcItemTotal`, panel, bill, receipt, merge.
- Món thêm từ MenuPanel được đóng dấu `menuItem.category` (snapshot) để bill cũ vẫn phân loại đúng sau khi món bị xóa khỏi menu; `countOrderItems` có thêm bucket `shipCount`/`otherCount`.

## 6. Chạy và kiểm tra

```bash
npm install          # lần đầu / sau khi thêm package
npm run dev          # http://localhost:5173
npx tsc --noEmit     # 0 errors mới được coi là xong
npm run lint         # ESLint 0 errors
npm run build        # tsc + vite build (dist/)
```

- Trước khi sửa: chạy baseline (`tsc` + mở dev) xác nhận app đang sống.
- Sau mỗi thay đổi: chạy lại `tsc` + `lint` (+ `build` khi đụng code chạy thật), và test logic bằng script node/esbuild khi sửa hàm thuần (đã có tiền lệ ở các ca fix search/storage).
- Checklist tay đầy đủ: `docs/TESTING_CHECKLIST.md` (122 items).

### Build IPA (khi quản lý duyệt)

```bash
npm run build
npx cap sync ios
xcodebuild archive -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -archivePath /tmp/BongCafe.xcarchive CODE_SIGN_IDENTITY="" CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO
# Đóng gói: tạo thư mục Payload chứa App.app từ .xcarchive/Products/Applications rồi zip thành
# BongCafePOS-v<version>-unsigned.ipa (không chứa __MACOSX), copy ra Desktop để cài Sideloadly.
```

Verify IPA trước khi bàn giao: `capacitor.config.json` trong app **không** có `server`/`server.url`,
có `public/index.html` và Assets.car (icon). Cài đặt: Sideloadly cài đè, **không xóa app cũ**
(bundle id `com.bongcafe.pos` giữ nguyên dữ liệu WKWebView).

## 7. Git workflow

- Làm việc trực tiếp trên `main` (branch `refactor/all-phases` đã cũ, không dùng nữa).
- Commit sau mỗi việc hoàn chỉnh: `git add <files>` + message dạng `fix(scope): mô tả ngắn`.
- **Push `main` = Vercel tự deploy web production** — chỉ push khi quản lý duyệt (hoặc đã cấp toàn quyền trong ca đó).
- File `.ipa`, `dist/`, phần lớn `ios/` là bản sinh — không commit binary (đã có trong `.gitignore`).
- Không tạo branch mới, không `git reset --hard` nếu chưa ghi vào HANDOFF.
- Kết thúc ca: thêm entry mới vào **cuối** `docs/HANDOFF.md` (không sửa entry cũ), commit luôn entry đó.

## 8. Quy ước code

- `import type` cho type-only imports; export function trong `src/lib/` có JSDoc + explicit return type.
- Không `as any`, không `console.log` debug (giữ `console.error` có ý nghĩa), không non-null assertion khi chưa chắc.
- Comment giải thích **vì sao**, không diễn giải lại code.
- Mọi hộp thoại xác nhận dùng `ConfirmDialog` — `window.confirm`/`alert` bị WKWebView trên IPA nuốt mất.
- Thứ tự import: React → thư viện ngoài → types → constants → hooks → lib → components.

## 9. Tuyệt đối không làm

- Đổi tên storage key cũ, đổi `appId`, commit `server.url` vào `capacitor.config.ts`.
- Ghi storage trong updater của `setState`; persist trước khi load xong (`isLoaded`).
- Đổi ngữ nghĩa merge menu (mục 4) hay bất biến "một id = một dòng" mà không có test logic kèm theo.
- Thêm npm package mà không ghi vào HANDOFF và hỏi quản lý.
- Tự ý đổi UI/UX (màu, chữ, luồng thanh toán) khi ca chỉ yêu cầu sửa lỗi/nội bộ.
- Kết thúc ca mà không cập nhật HANDOFF.md.

## 10. Khi gặp vấn đề không rõ

Dừng lại, revert file vừa sửa nếu lỗi do thay đổi của mình (`git checkout -- <file>`),
ghi vào HANDOFF: vấn đề cụ thể, file liên quan, đã thử cách nào, cần quyết định gì — rồi commit HANDOFF.
Một bug được ghi chép rõ ràng tốt hơn một bug được "fix" sai cách.
