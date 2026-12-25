// Âm lịch Việt Nam (UTC+7, thuật toán Hồ Ngọc Đức) + ngày lễ. Chép từ qt_ios_kit/lib/foundation/viet_lunar.dart:
// sửa bên này thì sửa cả bên kia để app và trang sale luôn khớp nhau.
const VietLunar = (() => {
  const F = Math.floor, S = Math.sin, dr = Math.PI / 180;

  function julian(dd, mm, yy) {
    const a = F((14 - mm) / 12), y = yy + 4800 - a, m = mm + 12 * a - 3;
    return dd + F((153 * m + 2) / 5) + 365 * y + F(y / 4) - F(y / 100) + F(y / 400) - 32045;
  }

  function newMoon(k) {
    const t = k / 1236.85, t2 = t * t, t3 = t2 * t;
    const jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * t2 - 0.000000155 * t3 +
      0.00033 * S((166.56 + 132.87 * t - 0.009173 * t2) * dr);
    const m = 359.2242 + 29.10535608 * k - 0.0000333 * t2 - 0.00000347 * t3;
    const p = 306.0253 + 385.81691806 * k + 0.0107306 * t2 + 0.00001236 * t3;
    const f = 21.2964 + 390.67050646 * k - 0.0016528 * t2 - 0.00000239 * t3;
    const c = (0.1734 - 0.000393 * t) * S(m * dr) + 0.0021 * S(2 * dr * m) - 0.4068 * S(p * dr) +
      0.0161 * S(dr * 2 * p) - 0.0004 * S(dr * 3 * p) + 0.0104 * S(dr * 2 * f) - 0.0051 * S(dr * (m + p)) -
      0.0074 * S(dr * (m - p)) + 0.0004 * S(dr * (2 * f + m)) - 0.0004 * S(dr * (2 * f - m)) -
      0.0006 * S(dr * (2 * f + p)) + 0.0010 * S(dr * (2 * f - p)) + 0.0005 * S(dr * (2 * p + m));
    const dt = t < -11
      ? 0.001 + 0.000839 * t + 0.0002261 * t2 - 0.00000845 * t3 - 0.000000081 * t * t3
      : -0.000278 + 0.000265 * t + 0.000262 * t2;
    return F(jd1 + c - dt + 0.5 + 7 / 24);
  }

  function sunSector(jdn) {
    const t = (jdn - 2451545.5 - 7 / 24) / 36525, t2 = t * t;
    const m = 357.52910 + 35999.05030 * t - 0.0001559 * t2 - 0.00000048 * t * t2;
    const l0 = 280.46645 + 36000.76983 * t + 0.0003032 * t2;
    const dl = (1.914600 - 0.004817 * t - 0.000014 * t2) * S(dr * m) +
      (0.019993 - 0.000101 * t) * S(dr * 2 * m) + 0.000290 * S(dr * 3 * m);
    let l = (l0 + dl) * dr;
    l -= Math.PI * 2 * F(l / (Math.PI * 2));
    return F(l / Math.PI * 6);
  }

  function month11(yy) {
    const k = F((julian(31, 12, yy) - 2415021) / 29.530588853);
    const nm = newMoon(k);
    return sunSector(nm) >= 9 ? newMoon(k - 1) : nm;
  }

  function leapOffset(a11) {
    const k = F((a11 - 2415021.076998695) / 29.530588853 + 0.5);
    let i = 1, arc = sunSector(newMoon(k + i)), last;
    do { last = arc; i++; arc = sunSector(newMoon(k + i)); } while (arc !== last && i < 14);
    return i - 1;
  }

  // date: Date giờ máy -> { day, month, leap }
  function of(date) {
    const yy = date.getFullYear(), jd = julian(date.getDate(), date.getMonth() + 1, yy);
    const k = F((jd - 2415021.076998695) / 29.530588853);
    let start = newMoon(k + 1);
    if (start > jd) start = newMoon(k);
    let a11 = month11(yy), b11 = a11;
    if (a11 >= start) a11 = month11(yy - 1); else b11 = month11(yy + 1);
    const diff = F((start - a11) / 29);
    let month = diff + 11, leap = false;
    if (b11 - a11 > 365) {
      const off = leapOffset(a11);
      if (diff >= off) { month = diff + 10; leap = diff === off; }
    }
    if (month > 12) month -= 12;
    return { day: jd - start + 1, month, leap };
  }

  // Tên ngày lễ, null = ngày thường. Không gồm ngày nghỉ bù (Chính phủ công bố từng năm).
  function holiday(date) {
    const y = date.getFullYear(), key = (date.getMonth() + 1) + '-' + date.getDate();
    const fixed = {
      '1-1': 'Tết Dương lịch', '4-30': 'Giải phóng miền Nam', '5-1': 'Quốc tế Lao động', '9-2': 'Quốc khánh',
    }[key];
    if (fixed) return fixed;
    if (key === '7-27' && y >= 2027) return 'Thương binh Liệt sĩ';
    if (key === '11-24' && y >= 2026) return 'Ngày Văn hóa Việt Nam';
    const l = of(date);
    if (l.leap) return null;
    if (l.month === 1 && l.day <= 5) return 'Tết mùng ' + l.day;
    if (l.month === 3 && l.day === 10) return 'Giỗ Tổ Hùng Vương';
    if (l.month === 12 && l.day >= 29) {
      const n = of(new Date(y, date.getMonth(), date.getDate() + 1));
      if (n.month === 1 && n.day === 1) return 'Giao thừa';
    }
    return null;
  }

  // Các dịp lễ trong tháng (month 0–11), ngày liền nhau cùng dịp gom lại: [tên, từ ngày, đến ngày]
  function inMonth(year, month) {
    const out = [], dim = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= dim; d++) {
      let name = holiday(new Date(year, month, d));
      if (!name) continue;
      if (name === 'Giao thừa' || name.startsWith('Tết mùng')) name = 'Tết Nguyên đán';
      const last = out[out.length - 1];
      if (last && last[0] === name && last[2] === d - 1) last[2] = d; else out.push([name, d, d]);
    }
    return out;
  }

  return { of, holiday, inMonth };
})();
