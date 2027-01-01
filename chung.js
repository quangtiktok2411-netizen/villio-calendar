// Dùng chung cho index.html (lịch 1 villa) và so.html (nhiều villa): đọc máy chủ, tính giá, cất danh sách villa.
// Giá phải ra GIỐNG NHAU ở 2 trang và giống app: lib/services/price_book.dart
const SUPABASE_URL = 'https://xwzkzfmhbszlcpvbzbfj.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inh3emt6Zm1oYnN6bGNwdmJ6YmZqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkyMTE0NjcsImV4cCI6MjEwNDc4NzQ2N30.0pux6OfUCU06Ip_C6xfBJj_miPNBr6lxrVJVTw6Z31A';

// Máy chủ chỉ trả villa có ĐÚNG MÃ trong link, không cho liệt kê (hàm sale_villas, tối đa 60 villa mỗi lần).
// Mỗi villa kèm bookings, external (Airbnb/Agoda) và prices đã xếp thứ tự. from / to: chỉ lấy khoảng ngày đó, to không tính.
async function fetchVillas(ids, from = null, to = null) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/sale_villas', {
    method: 'POST',
    headers: { 'apikey': SUPABASE_KEY, 'Authorization': 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_ids: ids, p_from: from, p_to: to }),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
  }[c]));
}

// Dạng gọn cho hiện trên ô lịch nhỏ, vd 2.500.000 -> "2,5tr", 500.000 -> "500k"
function fmtMoneyShort(n) {
  n = Number(n);
  if (!n) return '';
  if (n >= 1000000) {
    return (n / 1000000).toFixed(2).replace(/\.?0+$/, '').replace('.', ',') + 'tr'; // 1,85tr như trong app
  }
  if (n >= 1000) return Math.round(n / 1000) + 'k';
  return String(n);
}

function isoWeekday(date) {
  const day = date.getDay(); // 0=CN...6=T7
  return day === 0 ? 7 : day; // ISO: T2=1...CN=7
}

function isoOf(date) {
  return date.getFullYear() + '-' +
    String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0');
}

// ─── Ngày dạng '2027-01-31', dùng chung 2 trang ────────────
const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const MAX_NIGHTS = 14;
const dateOf = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const add = (iso, n) => { const d = dateOf(iso); return isoOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
const dm = iso => { const d = dateOf(iso); return d.getDate() + '/' + (d.getMonth() + 1); };
const today = () => isoOf(new Date());
const stayText = (day, n) => `${DOW[dateOf(day).getDay()]} ${dm(day)} → ${DOW[dateOf(add(day, n)).getDay()]} ${dm(add(day, n))} (${n} đêm)`;
// Lần đầu máy này lưu villa: báo 1 dòng tự tắt, không bắt bấm đồng ý.
const FIRST_SAVE = n => `Đã lưu ${n > 1 ? n + ' villa' : 'villa này'}. Chủ khác gửi link, villa tự gom về một chỗ.`;
// 12 nút chọn tháng, từ tháng này. Bấm gọi pickMonth(năm, tháng 0–11) của trang.
function monthChips(year, month) {
  const t = new Date();
  return '<div class="thang">' + Array.from({ length: 12 }, (_, i) => new Date(t.getFullYear(), t.getMonth() + i, 1)).map(d =>
    `<button aria-pressed="${d.getFullYear() === year && d.getMonth() === month}" onclick="pickMonth(${d.getFullYear()},${d.getMonth()})">${d.getFullYear() === t.getFullYear() ? 'Tháng ' + (d.getMonth() + 1) : (d.getMonth() + 1) + '/' + d.getFullYear()}</button>`).join('') + '</div>';
}

function parseBlockedDates(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String);
  try { const p = JSON.parse(raw); return Array.isArray(p) ? p.map(String) : []; } catch { return []; }
}

// ─── Giá 1 ngày ────────────────────────────────────────────
// Ngày lễ khai báo start_date/end_date luôn ưu tiên trước, sau đó xét từng dòng theo đúng sort_order
// (kéo-thả trong app), dòng nào khớp cả tháng lẫn thứ trước thì dùng giá đó.
// Dòng chưa khai months lẫn weekdays coi là chưa cấu hình -- không khớp ngày nào.
function matchesRecurring(p, month, weekday) {
  const hasMonths = Array.isArray(p.months) && p.months.length > 0;
  const hasWeekdays = Array.isArray(p.weekdays) && p.weekdays.length > 0;
  if (!hasMonths && !hasWeekdays) return false;
  const monthOk = !hasMonths || p.months.includes(month);
  const weekdayOk = !hasWeekdays || p.weekdays.includes(weekday);
  return monthOk && weekdayOk;
}

function datedRows(rows, iso) {
  return rows.filter(p => p.start_date && p.end_date && iso >= p.start_date && iso <= p.end_date);
}

// Số đêm tối thiểu khi nhận phòng ngày này (1 = không giới hạn)
function minNightsOn(rows, date) {
  const month = date.getMonth() + 1, weekday = isoWeekday(date);
  const recurring = rows.find(p => !p.start_date && matchesRecurring(p, month, weekday));
  const row = [...datedRows(rows, isoOf(date)), recurring].find(p => p && p.min_nights > 0);
  return row ? row.min_nights : 1;
}

function priceOn(rows, date) {
  // Giá 0 = dòng này chỉ đổi số đêm tối thiểu, giá vẫn theo dòng dưới.
  const holiday = datedRows(rows, isoOf(date)).find(p => p.price > 0);
  if (holiday) return holiday.price;
  const month = date.getMonth() + 1, weekday = isoWeekday(date);
  const match = rows.find(p => !p.start_date && matchesRecurring(p, month, weekday));
  return match && match.price > 0 ? match.price : null;
}

// ─── Villa sale đã lưu ─────────────────────────────────────
// Nằm trên máy của sale, KHÔNG gửi lên máy chủ Villio. Chỉ có mã + tên villa có link Villio.
const Book = {
  KEY: 'villio_so_sale',
  MAX: 60,
  UUID: /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,

  // Chỉ nhận đúng khuôn: danh sách có thể tới từ link người khác gửi.
  clean(raw) {
    const seen = new Set(), v = [];
    for (const x of Array.isArray(raw?.v) ? raw.v : []) {
      const id = String(x?.id ?? '').toLowerCase();
      if (id.length !== 36 || !id.match(Book.UUID) || seen.has(id)) continue;
      seen.add(id);
      v.push({ id, name: String(x.name ?? '').trim().slice(0, 80) });
    }
    return { v: v.slice(0, Book.MAX) };
  },
  digits: p => String(p ?? '').replace(/\D/g, '').replace(/^84(?=\d{9}$)/, '0'),

  load() {
    try { return Book.clean(JSON.parse(localStorage.getItem(Book.KEY))); } catch (_) { return Book.clean(null); }
  },
  // false = máy không cho lưu (duyệt ẩn danh, hết chỗ)
  save(b) {
    try { localStorage.setItem(Book.KEY, JSON.stringify(b)); return true; } catch (_) { return false; }
  },
  // Villa sale đã tự tay bỏ: mở lại link 1 villa để xem thì không tự thêm về. Chủ động thêm thì xoá dấu.
  DROPPED: 'villio_da_bo',
  droppedIds() {
    try { const d = JSON.parse(localStorage.getItem(Book.DROPPED)); return Array.isArray(d) ? d : []; } catch (_) { return []; }
  },
  markDropped(ids, on) {
    const rest = Book.droppedIds().filter(x => !ids.includes(x));
    try { localStorage.setItem(Book.DROPPED, JSON.stringify(on ? [...rest, ...ids].slice(-200) : rest)); } catch (_) {}
  },
  // props: [{id, name}]. dropped = đã đủ MAX căn, không thêm được
  merge(props) {
    const b = Book.load(), had = new Set(b.v.map(x => x.id));
    const fresh = Book.clean({ v: props }).v.filter(x => !had.has(x.id));
    const all = Book.clean({ v: [...b.v, ...fresh] }), added = all.v.length - b.v.length;
    Book.markDropped(fresh.map(x => x.id), false);
    return { ok: Book.save(all), all, added, dropped: fresh.length - added };
  },
  // Link nhiều villa: để sau dấu # nên trình duyệt không gửi phần này lên máy chủ nào. Chỉ có mã, app cũng tạo đúng khuôn này.
  toHash(b) {
    return btoa(JSON.stringify({ v: b.v.map(x => ({ id: x.id })) })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  fromHash(h) {
    try {
      const bin = atob(h.replace(/-/g, '+').replace(/_/g, '/'));
      return Book.clean(JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))));
    } catch (_) { return null; }
  },
};
