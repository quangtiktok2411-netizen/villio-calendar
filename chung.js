// Dùng chung cho index.html (lịch 1 villa) và so.html (sổ villa của sale): đọc máy chủ, tính giá, cất sổ.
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

// ─── Sổ villa của sale ─────────────────────────────────────
// Nằm trên máy của sale, KHÔNG gửi lên máy chủ Villio. v = villa có link Villio, m = villa ghi tay (chủ chưa dùng Villio).
const Book = {
  KEY: 'villio_so_sale',
  MAX: 60,
  UUID: /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,

  // Chỉ nhận đúng khuôn: sổ có thể tới từ link người khác gửi.
  clean(raw) {
    const s = (x, n) => String(x ?? '').trim().slice(0, n), seen = new Set(), out = { v: [], m: [] };
    for (const x of Array.isArray(raw?.v) ? raw.v : []) {
      const id = String(x?.id ?? '').toLowerCase();
      if (id.length !== 36 || !id.match(Book.UUID) || seen.has(id)) continue;
      seen.add(id);
      out.v.push({ id, name: s(x.name, 80) });
    }
    for (const x of Array.isArray(raw?.m) ? raw.m : []) {
      const o = { name: s(x?.name, 80), owner: s(x?.owner, 60), phone: s(x?.phone, 20), asked: !!x?.asked };
      if (!o.name || seen.has(Book.same(o))) continue;
      seen.add(Book.same(o));
      out.m.push(o);
    }
    out.v = out.v.slice(0, Book.MAX);
    out.m = out.m.slice(0, Book.MAX);
    return out;
  },
  digits: p => String(p ?? '').replace(/\D/g, '').replace(/^84(?=\d{9}$)/, '0'),
  same: o => String(o.name ?? '').trim().toLowerCase() + '|' + Book.digits(o.phone),

  load() {
    try { return Book.clean(JSON.parse(localStorage.getItem(Book.KEY))); } catch (_) { return Book.clean(null); }
  },
  // false = máy không cho lưu (duyệt ẩn danh, hết chỗ)
  save(b) {
    try { localStorage.setItem(Book.KEY, JSON.stringify(b)); return true; } catch (_) { return false; }
  },
  // Thêm villa có link; villa ghi tay trùng tên + số điện thoại thì thay luôn. props: [{id, name, phone}]
  addVillas(props) {
    const b = Book.load(), had = new Set(b.v.map(x => x.id)), now = new Set(props.map(Book.same));
    const fresh = props.filter(p => !had.has(String(p.id).toLowerCase()));
    if (b.v.length + fresh.length > Book.MAX) return { ok: false, full: true, added: 0 };
    b.v.push(...fresh.map(p => ({ id: p.id, name: p.name })));
    b.m = b.m.filter(m => !now.has(Book.same(m)));
    return { ok: Book.save(Book.clean(b)), added: fresh.length };
  },
  merge(other) {
    const b = Book.load(), n = b.v.length + b.m.length;
    const ids = new Set(b.v.map(x => x.id)), keys = new Set(b.m.map(Book.same));
    const want = other.v.filter(x => !ids.has(x.id)).length + other.m.filter(x => !keys.has(Book.same(x))).length;
    const all = Book.clean({ v: [...b.v, ...other.v], m: [...b.m, ...other.m] }), added = all.v.length + all.m.length - n;
    return { ok: Book.save(all), added, dropped: want - added }; // dropped = sổ đầy, không thêm được
  },
  // Link sổ: để sau dấu # nên trình duyệt không gửi phần này lên máy chủ nào.
  toHash(b) {
    const bytes = new TextEncoder().encode(JSON.stringify(b));
    return btoa(Array.from(bytes, x => String.fromCharCode(x)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  fromHash(h) {
    try {
      const bin = atob(h.replace(/-/g, '+').replace(/_/g, '/'));
      return Book.clean(JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))));
    } catch (_) { return null; }
  },
};
