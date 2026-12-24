import type { Bill, MenuCategory, QRAccount, TableData, TransferHistoryItem } from '../types';

import { db } from './db';

/**
 * Suffix cho key backup trong localStorage (ví dụ: `tables_backup`).
 * Backup giữ bản ghi tốt gần nhất để khôi phục khi bản chính bị cắt cụt
 * (WKWebView bị kill giữa lúc ghi — nguyên nhân gây "reset" mất data).
 */
export const BACKUP_SUFFIX = '_backup';

/**
 * Kiểm tra một phần tử order item (trong bàn hoặc hóa đơn) đủ hình dạng
 * tối thiểu để mọi code tính tiền/merge truy cập an toàn — thiếu bước này,
 * một item null trong dữ liệu đã lưu sẽ làm hỏng cả lần tải (kẹt màn hình
 * chờ) hoặc crash khi hiển thị hóa đơn.
 */
function isValidOrderItemShape(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as { menuItem?: unknown; quantity?: unknown; toppings?: unknown };
  if (typeof item.menuItem !== 'object' || item.menuItem === null) return false;
  const menuItem = item.menuItem as { id?: unknown; name?: unknown; price?: unknown };
  if (
    typeof menuItem.id !== 'number' ||
    !Number.isFinite(menuItem.id) ||
    typeof menuItem.name !== 'string' ||
    typeof menuItem.price !== 'number' ||
    !Number.isFinite(menuItem.price) ||
    typeof item.quantity !== 'number' ||
    !Number.isFinite(item.quantity)
  ) {
    return false;
  }
  if (item.toppings !== undefined) {
    if (!Array.isArray(item.toppings)) return false;
    const toppingsOk = item.toppings.every((t) => {
      if (typeof t !== 'object' || t === null) return false;
      const topping = t as { id?: unknown; name?: unknown; price?: unknown; quantity?: unknown };
      return (
        typeof topping.id === 'number' &&
        Number.isFinite(topping.id) &&
        typeof topping.name === 'string' &&
        typeof topping.price === 'number' &&
        Number.isFinite(topping.price) &&
        typeof topping.quantity === 'number' &&
        Number.isFinite(topping.quantity)
      );
    });
    if (!toppingsOk) return false;
  }
  return true;
}

/**
 * Type guard cho dữ liệu bàn dạng Map.entries đã serialize.
 */
export function isTableEntries(value: unknown): value is [number, TableData][] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        Array.isArray(entry) &&
        typeof entry[0] === 'number' &&
        Number.isFinite(entry[0]) &&
        typeof entry[1] === 'object' &&
        entry[1] !== null &&
        Array.isArray((entry[1] as TableData).order) &&
        ((entry[1] as TableData).order as unknown[]).every(isValidOrderItemShape)
    )
  );
}

/**
 * Type guard cho lịch sử hóa đơn.
 */
export function isBillArray(value: unknown): value is Bill[] {
  return (
    Array.isArray(value) &&
    value.every(
      (bill) =>
        typeof bill === 'object' &&
        bill !== null &&
        typeof (bill as Bill).id === 'number' &&
        Number.isFinite((bill as Bill).id) &&
        Array.isArray((bill as Bill).items) &&
        ((bill as Bill).items as unknown[]).every(isValidOrderItemShape) &&
        typeof (bill as Bill).total === 'number' &&
        Number.isFinite((bill as Bill).total)
    )
  );
}

/**
 * Type guard cho danh mục menu đã lưu.
 */
export function isMenuCategoryArray(value: unknown): value is MenuCategory[] {
  return (
    Array.isArray(value) &&
    value.every(
      (cat) =>
        typeof cat === 'object' &&
        cat !== null &&
        typeof (cat as MenuCategory).name === 'string' &&
        Array.isArray((cat as MenuCategory).items) &&
        ((cat as MenuCategory).items as unknown[]).every((item) => {
          if (typeof item !== 'object' || item === null) return false;
          const menuItem = item as { id?: unknown; name?: unknown; price?: unknown };
          return (
            typeof menuItem.id === 'number' &&
            Number.isFinite(menuItem.id) &&
            typeof menuItem.name === 'string' &&
            typeof menuItem.price === 'number' &&
            Number.isFinite(menuItem.price)
          );
        })
    )
  );
}

/**
 * Type guard cho QR tự thêm của tab Pics.
 */
export function isQRAccountArray(value: unknown): value is QRAccount[] {
  return (
    Array.isArray(value) &&
    value.every((qr) => {
      if (typeof qr !== 'object' || qr === null) return false;
      const account = qr as QRAccount;
      // path rỗng hoặc vài MB dataURL dán vào sẽ phình storage im lặng
      if (
        typeof account.id !== 'string' ||
        account.id.trim() === '' ||
        typeof account.name !== 'string' ||
        account.name.trim() === '' ||
        typeof account.path !== 'string' ||
        account.path.trim() === '' ||
        account.path.length > 2_000_000
      ) {
        return false;
      }
      // BIN/STK sai kiểu sẽ làm hỏng payload khi tạo QR tiền từ ảnh này
      if (account.bankBin !== undefined && !/^[0-9]{6}$/.test(account.bankBin)) return false;
      if (
        account.accountNumber !== undefined &&
        !/^[A-Z0-9]{6,25}$/i.test(account.accountNumber)
      ) {
        return false;
      }
      if (account.accountName !== undefined && typeof account.accountName !== 'string') {
        return false;
      }
      return true;
    })
  );
}

/**
 * Type guard cho tên QR mặc định bị ẩn (mảng string).
 */
export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

/**
 * Type guard cho id món mặc định bị người dùng xóa (mảng number).
 * Danh sách này ngăn merge-menu-defaults hồi sinh món gốc đã xóa.
 */
export function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'number' && Number.isFinite(v));
}

/**
 * Type guard cho lịch sử STK tab Cash.
 */
export function isTransferHistoryArray(value: unknown): value is TransferHistoryItem[] {
  return (
    Array.isArray(value) &&
    value.every(
      (h) =>
        typeof h === 'object' &&
        h !== null &&
        typeof (h as TransferHistoryItem).bankBin === 'string' &&
        typeof (h as TransferHistoryItem).accountNumber === 'string'
    )
  );
}

// ============================================================================
// Storage envelope: moi ban ghi deu mang savedAt + revision de biet ban nao
// moi nhat. Du lieu cu (legacy, khong co envelope) duoc coi la savedAt=0,
// revision=0 va tie-break theo nguon (localStorage > IndexedDB > backup),
// vi code cu luon ghi localStorage truoc (dong bo) roi moi ghi IndexedDB.
// ============================================================================

const ENVELOPE_VERSION = 1;

interface StorageEnvelope {
  __bongEnvelope: typeof ENVELOPE_VERSION;
  savedAt: number;
  revision: number;
  data: string;
}

type StorageSource = 'indexedDB' | 'localStorage' | 'localStorageBackup';

interface StorageCandidate {
  source: StorageSource;
  raw: string;
  payload: string;
  savedAt: number;
  revision: number;
  isLegacy: boolean;
}

const SOURCE_PRIORITY: Record<StorageSource, number> = {
  localStorage: 3,
  indexedDB: 2,
  localStorageBackup: 1,
};

/** Metadata cua ban ghi moi nhat da biet cho moi key (de tang revision). */
const lastKnownMeta = new Map<string, { savedAt: number; revision: number }>();

/** Hang doi ghi theo tung key — dam bao cac lenh ghi khong chay chong cheo. */
const writeQueues = new Map<string, Promise<unknown>>();

function parseCandidate(
  raw: string | null | undefined,
  source: StorageSource
): StorageCandidate | null {
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null; // Chuoi hong — loai ung vien nay, thu ung vien khac
  }

  // Dinh dang moi (co envelope)
  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    (parsed as StorageEnvelope).__bongEnvelope === ENVELOPE_VERSION &&
    typeof (parsed as StorageEnvelope).savedAt === 'number' &&
    typeof (parsed as StorageEnvelope).revision === 'number' &&
    typeof (parsed as StorageEnvelope).data === 'string'
  ) {
    const envelope = parsed as StorageEnvelope;
    try {
      JSON.parse(envelope.data); // payload ben trong cung phai parse duoc
    } catch {
      return null;
    }
    return {
      source,
      raw,
      payload: envelope.data,
      savedAt: envelope.savedAt,
      revision: envelope.revision,
      isLegacy: false,
    };
  }

  // Dinh dang cu (legacy): ca chuoi raw chinh la payload.
  // Chi chap nhan neu raw la mot JSON hop le (da parse thanh cong o tren).
  // Tat ca payload legacy cua app (tables/history/menu/qr) deu la JSON array.
  if (!Array.isArray(parsed) && typeof parsed !== 'object') {
    return null;
  }
  return { source, raw, payload: raw, savedAt: 0, revision: 0, isLegacy: true };
}

function compareCandidates(a: StorageCandidate, b: StorageCandidate): number {
  if (a.savedAt !== b.savedAt) return a.savedAt - b.savedAt;
  if (a.revision !== b.revision) return a.revision - b.revision;
  return SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source];
}

function rememberMeta(key: string, candidate: StorageCandidate): void {
  const prev = lastKnownMeta.get(key);
  if (
    !prev ||
    candidate.savedAt > prev.savedAt ||
    (candidate.savedAt === prev.savedAt && candidate.revision > prev.revision)
  ) {
    lastKnownMeta.set(key, { savedAt: candidate.savedAt, revision: candidate.revision });
  }
}

function enqueueWrite<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = writeQueues.get(key) ?? Promise.resolve();
  // Chay task ke tiep bat ke task truoc thanh cong hay that bai
  const next = previous.then(task, task);
  // Ban luu trong map khong duoc reject, de cac task sau van chay tiep
  writeQueues.set(
    key,
    next.catch(() => undefined)
  );
  return next;
}

/** Đọc cả ba lớp storage thành danh sách ứng viên (chưa lọc shape nghiệp vụ). */
async function collectCandidates(key: string): Promise<StorageCandidate[]> {
  const candidates: StorageCandidate[] = [];

  try {
    const fromDB = await db.getItem<string>(key);
    const candidate = parseCandidate(fromDB, 'indexedDB');
    if (candidate) candidates.push(candidate);
  } catch (err) {
    console.error(`[safe-storage] IndexedDB read failed for ${key}:`, err);
  }

  try {
    const candidate = parseCandidate(localStorage.getItem(key), 'localStorage');
    if (candidate) candidates.push(candidate);
  } catch (err) {
    console.error(`[safe-storage] localStorage read failed for ${key}:`, err);
  }

  try {
    const candidate = parseCandidate(localStorage.getItem(key + BACKUP_SUFFIX), 'localStorageBackup');
    if (candidate) candidates.push(candidate);
  } catch (err) {
    console.error(`[safe-storage] backup read failed for ${key}:`, err);
  }

  return candidates;
}

function pickWinner<T>(
  candidates: StorageCandidate[],
  validate: (value: unknown) => value is T
): StorageCandidate | null {
  const valid = candidates.filter((candidate) => {
    try {
      return validate(JSON.parse(candidate.payload));
    } catch {
      return false;
    }
  });
  if (valid.length === 0) return null;
  return valid.reduce((best, candidate) =>
    compareCandidates(candidate, best) > 0 ? candidate : best
  );
}

/**
 * Ghi lai ban thang vao cac lop dang cu/thieu/hong (self-heal).
 * Phai enqueue DONG BO ngay khi doc xong, truoc khi caller kip phat sinh
 * thao tac ghi moi, de khong bao gio ghi de du lieu moi hon.
 * Luu y race: mot lan ghi co the da enqueue TRUOC heal (nhung chua chay
 * vi dang cho IDB) — luc do snapshot winner o tren da cu. Vi vay khi task
 * chay thuc su, ham doc lai ca 3 lop, chon lai ban thang moi nhat va CHI
 * ghi de lop nao dang cu hon ban thang moi — khong bao gio de nguoc.
 */
function healStorage<T>(
  key: string,
  winner: StorageCandidate,
  validate: (value: unknown) => value is T
): Promise<void> {
  return enqueueWrite(key, async () => {
    const freshWinner = pickWinner(await collectCandidates(key), validate);
    const target = freshWinner ?? winner;

    if (target.isLegacy) {
      // Boc du lieu cu vao envelope moi va ghi lai ca 2 lop
      await persistOnceInternal(key, target.payload);
      return;
    }

    const isStaler = (raw: string | null | undefined, source: StorageSource): boolean => {
      const current = parseCandidate(raw, source);
      if (!current) return true;
      return compareCandidates(current, target) < 0;
    };

    try {
      const currentRaw = localStorage.getItem(key);
      if (currentRaw !== target.raw && isStaler(currentRaw, 'localStorage')) {
        localStorage.setItem(key, target.raw);
      }
    } catch (err) {
      console.error(`[safe-storage] heal localStorage failed for ${key}:`, err);
    }
    try {
      const fromDB = await db.getItem<string>(key);
      if (fromDB !== target.raw && isStaler(fromDB, 'indexedDB')) {
        await db.setItem(key, target.raw);
      }
    } catch (err) {
      console.error(`[safe-storage] heal IndexedDB failed for ${key}:`, err);
    }
  });
}

interface StorageReadResult<T> {
  value: T;
  candidate: StorageCandidate;
}

/**
 * Doc du lieu tu CA BA lop (IndexedDB, localStorage chinh, localStorage
 * backup), loai bo cac ban hong/sai shape, chon ban MOI NHAT hop le va
 * tu chua lanh cac lop con lai. Day la ham doc chinh sau ban fix —
 * cac hook phai dung ham nay thay cho readWithFallback cu.
 * @param key - Storage key chính (ví dụ: 'tables').
 * @param validate - Type guard kiểm tra shape dữ liệu nghiệp vụ.
 * @param options - heal: false để bỏ qua tự chữa (dùng khi nâng cấp version).
 * @returns Bản thắng kèm metadata, hoặc null khi không có bản nào dùng được.
 */
export async function readWithFallbackValidated<T>(
  key: string,
  validate: (value: unknown) => value is T,
  options?: { heal?: boolean }
): Promise<StorageReadResult<T> | null> {
  const candidates = await collectCandidates(key);
  const winner = pickWinner(candidates, validate);

  if (!winner) {
    if (candidates.length > 0) {
      console.error(
        `[safe-storage] Tat ca cac ban ghi cua ${key} deu hong/sai shape, dung du lieu mac dinh.`
      );
    }
    return null;
  }

  rememberMeta(key, winner);

  if (options?.heal !== false) {
    // Enqueue dong bo (khong await) — xem ghi chu trong healStorage
    void healStorage(key, winner, validate).catch((err) =>
      console.error(`[safe-storage] heal failed for ${key}:`, err)
    );
  }

  return { value: JSON.parse(winner.payload) as T, candidate: winner };
}

/**
 * Đóng gói payload vào envelope kèm metadata mới (revision tăng đơn điệu).
 * @param key - Storage key chính.
 * @param value - Chuỗi JSON dữ liệu nghiệp vụ cần ghi.
 * @returns Chuỗi envelope, hoặc null khi value không phải JSON hợp lệ.
 */
function buildEnvelope(key: string, value: string): string | null {
  // Chi ghi du lieu parse duoc — khong bao gio ghi chuoi hong xuong storage
  try {
    JSON.parse(value);
  } catch {
    console.error(`[safe-storage] Tu choi ghi du lieu khong phai JSON hop le cho ${key}`);
    return null;
  }

  const prev = lastKnownMeta.get(key);
  const meta = {
    savedAt: Math.max(Date.now(), prev?.savedAt ?? 0),
    revision: (prev?.revision ?? 0) + 1,
  };
  lastKnownMeta.set(key, meta);

  const envelope: StorageEnvelope = {
    __bongEnvelope: ENVELOPE_VERSION,
    savedAt: meta.savedAt,
    revision: meta.revision,
    data: value,
  };
  return JSON.stringify(envelope);
}

/**
 * Ghi đồng bộ xuống localStorage (kèm xoay backup trước đó).
 * Đây là lớp ghi ngay lập tức — sống sót kể cả khi app bị kill ngay sau đó.
 * @returns true nếu ghi localStorage thành công.
 */
function writeLocalSync(key: string, raw: string): boolean {
  // Xoay vong backup: chi copy khi ban hien tai con parse duoc,
  // tranh ghi de ban backup tot bang mot ban hong.
  try {
    const current = localStorage.getItem(key);
    if (current && parseCandidate(current, 'localStorage')) {
      localStorage.setItem(key + BACKUP_SUFFIX, current);
    }
  } catch {
    // Khong xoay duoc backup thi van tiep tuc ghi ban chinh
  }

  try {
    localStorage.setItem(key, raw);
    return true;
  } catch (err) {
    console.error(`[safe-storage] localStorage write failed for ${key}:`, err);
    return false;
  }
}

/**
 * Ghi mù không qua hàng đợi — chỉ dùng trong heal khi đã nằm trong task
 * của hàng đợi (gọi persistWithBackup ở đây sẽ tự deadlock với chính nó).
 * @returns true nếu ít nhất một lớp ghi thành công.
 */
async function persistOnceInternal(key: string, value: string): Promise<boolean> {
  const raw = buildEnvelope(key, value);
  if (!raw) return false;
  const localOk = writeLocalSync(key, raw);
  let remoteOk = false;
  try {
    await db.setItem(key, raw);
    remoteOk = true;
  } catch (err) {
    console.error(`[safe-storage] IndexedDB write failed for ${key}:`, err);
  }
  return localOk || remoteOk;
}

/**
 * Ghi du lieu kem metadata + xoay vong backup.
 * localStorage được ghi ĐỒNG BỘ ngay tại thời điểm gọi (không chờ IDB của
 * lần ghi trước qua hàng đợi) — nếu app bị kill/jetsam ngay sau thao tác,
 * bản mới nhất vẫn còn trong localStorage và thắng ở lần đọc sau.
 * Phần mirror IndexedDB (chậm) vẫn xếp hàng theo key để không chồng chéo.
 * @param key - Storage key chính.
 * @param value - Chuỗi JSON dữ liệu nghiệp vụ cần ghi.
 * @returns true nếu ít nhất một lớp (localStorage/IndexedDB) ghi thành công.
 */
export function persistWithBackup(key: string, value: string): Promise<boolean> {
  const raw = buildEnvelope(key, value);
  if (!raw) return Promise.resolve(false);
  const localOk = writeLocalSync(key, raw);
  return enqueueWrite(key, async () => {
    let remoteOk = false;
    try {
      await db.setItem(key, raw);
      remoteOk = true;
    } catch (err) {
      console.error(`[safe-storage] IndexedDB write failed for ${key}:`, err);
    }
    return localOk || remoteOk;
  });
}

/**
 * Cho moi hang doi ghi hoan tat. Dung khi app xuong nen (pagehide /
 * visibilitychange) va trong test.
 */
export async function flushStorageWrites(): Promise<void> {
  await Promise.allSettled(Array.from(writeQueues.values()));
}
