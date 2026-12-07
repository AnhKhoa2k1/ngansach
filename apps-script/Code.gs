/**
 * Ngân Sách – cầu nối giữa app trên điện thoại và Google Sheet "Chi tiêu".
 *
 * Script này CHỈ làm 3 việc:
 *   1. Đọc tab "Giao dịch" và "Danh mục".
 *   2. Thêm / sửa / xóa dòng ở tab "Giao dịch" (cột A–C và E–H; cột D và I là công thức nên không đụng).
 *   3. Ghi mục tiêu tiết kiệm của từng tháng vào bảng cột L–M tab "Danh mục".
 *   4. Ghi số tiết kiệm có sẵn (trước khi ghi sổ) vào ô O3 tab "Danh mục".
 * Không sửa công thức, định dạng hay các tab khác.
 *
 * ĐỔI MÃ BÍ MẬT DƯỚI ĐÂY thành một chuỗi của riêng bạn, rồi nhập đúng chuỗi đó trong app.
 */
const MA_BI_MAT = 'doi-thanh-ma-cua-ban';

const TAB = { giaoDich: 'Giao dịch', danhMuc: 'Danh mục' };
const LOAI = ['Thu', 'Chi'];

function doGet() {
  return ContentService.createTextOutput('Ngân Sách API đang chạy.');
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Yêu cầu không hợp lệ.' });
  }
  if (MA_BI_MAT === 'doi-thanh-ma-cua-ban') return json_({ ok: false, error: 'Bạn chưa đổi MA_BI_MAT trong Apps Script.' });
  if (!req || req.token !== MA_BI_MAT) return json_({ ok: false, error: 'Sai mã bí mật.' });

  try {
    if (req.action === 'data') return json_({ ok: true, data: docDuLieu_() });

    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const cache = CacheService.getScriptCache();
      if (req.id && cache.get('req_' + req.id)) return json_({ ok: true, duplicate: true, data: docDuLieu_() });
      let result;
      switch (req.action) {
        case 'add': result = themGiaoDich_(req.tx); break;
        case 'update': result = suaGiaoDich_(req.row, req.expect, req.tx); break;
        case 'delete': result = xoaGiaoDich_(req.row, req.expect); break;
        case 'setGoal': result = datMucTieu_(req.month, req.amount); break;
        case 'setOpening': result = datTietKiemCoSan_(req.amount); break;
        default: return json_({ ok: false, error: 'Thao tác không hỗ trợ: ' + req.action });
      }
      SpreadsheetApp.flush();
      if (req.id) cache.put('req_' + req.id, '1', 21600);
      result = result || {};
      result.ok = true;
      result.data = docDuLieu_();
      return json_(result);
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/* ---------------------------------------------------------------- ĐỌC */

function docDuLieu_() {
  const ss = SpreadsheetApp.getActive();
  const tz = ss.getSpreadsheetTimeZone();

  const shGD = sheet_(TAB.giaoDich);
  const vals = shGD.getRange(2, 1, Math.max(1, shGD.getMaxRows() - 1), 8).getValues();
  const transactions = [];
  vals.forEach(function (r, i) {
    const date = ngay_(r[0], tz);
    const amount = so_(r[4]);
    if (!date || !amount) return;
    transactions.push({
      row: i + 2, date: date, type: chu_(r[1]), category: chu_(r[2]), amount: amount,
      method: chu_(r[5]), member: chu_(r[6]), note: chu_(r[7]),
    });
  });

  const shDM = sheet_(TAB.danhMuc);
  const last = Math.max(3, shDM.getLastRow());
  const dm = shDM.getRange(3, 1, last - 2, Math.min(13, shDM.getMaxColumns())).getValues();
  const categories = [], methods = [], members = [], groups = [], goals = [];
  dm.forEach(function (r) {
    if (chu_(r[0])) categories.push({ name: chu_(r[0]), group: chu_(r[1]) || 'Khác', type: chu_(r[2]) === 'Thu' ? 'Thu' : 'Chi', budget: so_(r[3]) });
    if (chu_(r[5])) methods.push(chu_(r[5]));
    if (chu_(r[7])) members.push(chu_(r[7]));
    if (chu_(r[9])) groups.push(chu_(r[9]));
    const thang = r.length > 11 ? ngay_(r[11], tz) : '';
    if (thang) goals.push({ month: thang.slice(0, 7), amount: so_(r[12]) });
  });

  return {
    fetchedAt: new Date().toISOString(),
    spreadsheetUrl: ss.getUrl(),
    transactions: transactions,
    categories: categories,
    methods: methods,
    members: members,
    groups: groups,
    goals: goals,
    openingSavings: shDM.getMaxColumns() >= 15 ? so_(shDM.getRange(3, 15).getValue()) : 0,
  };
}

/** Số tiền đã để dành trước khi bắt đầu ghi sổ (ô O3 tab Danh mục). */
function datTietKiemCoSan_(amount) {
  const soTien = Math.round(Number(amount));
  if (!(soTien >= 0)) throw new Error('Số tiền không hợp lệ.');
  const sh = sheet_(TAB.danhMuc);
  if (sh.getMaxColumns() < 15) throw new Error('Tab Danh mục chưa có ô Tiết kiệm có sẵn (cột O).');
  sh.getRange(3, 15).setValue(soTien);
  return {};
}

/** Đặt mục tiêu tiết kiệm cho một tháng (yyyy-MM): sửa dòng của tháng đó nếu có, không thì thêm dòng mới. */
function datMucTieu_(month, amount) {
  if (!/^\d{4}-\d{2}$/.test(month || '')) throw new Error('Tháng không hợp lệ.');
  const soTien = Math.round(Number(amount));
  if (!(soTien >= 0)) throw new Error('Số tiền không hợp lệ.');
  const sh = sheet_(TAB.danhMuc);
  if (sh.getMaxColumns() < 13) throw new Error('Tab Danh mục chưa có bảng mục tiêu tiết kiệm (cột L–M).');
  const tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  const vals = sh.getRange(3, 12, sh.getMaxRows() - 2, 2).getValues();
  let row = -1, firstEmpty = -1;
  for (let i = 0; i < vals.length; i++) {
    const d = ngay_(vals[i][0], tz);
    if (d && d.slice(0, 7) === month) { row = i + 3; break; }
    if (!d && vals[i][1] === '' && firstEmpty < 0) firstEmpty = i + 3;
  }
  if (row < 0) {
    if (firstEmpty < 0) throw new Error('Bảng mục tiêu đã đầy.');
    row = firstEmpty;
    sh.getRange(row, 12).setValue(serial_(month + '-01'));
  }
  sh.getRange(row, 13).setValue(soTien);
  return { row: row };
}

/* ---------------------------------------------------------------- GHI */

function themGiaoDich_(tx) {
  const t = kiemTra_(tx);
  const sh = sheet_(TAB.giaoDich);
  const row = dongTrongTiepTheo_(sh);
  ghiDong_(sh, row, t);
  return { row: row };
}

function suaGiaoDich_(row, expect, tx) {
  const sh = sheet_(TAB.giaoDich);
  kiemTraDongKhop_(sh, row, expect);
  ghiDong_(sh, row, kiemTra_(tx));
  return { row: row };
}

function xoaGiaoDich_(row, expect) {
  const sh = sheet_(TAB.giaoDich);
  kiemTraDongKhop_(sh, row, expect);
  sh.deleteRow(row);
  return { row: row };
}

function kiemTra_(tx) {
  if (!tx) throw new Error('Thiếu dữ liệu giao dịch.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tx.date || '')) throw new Error('Ngày không hợp lệ.');
  if (LOAI.indexOf(tx.type) < 0) throw new Error('Loại phải là Thu hoặc Chi.');
  const amount = Math.round(Number(tx.amount));
  if (!(amount > 0)) throw new Error('Số tiền phải lớn hơn 0.');
  const ten = sheet_(TAB.danhMuc).getRange('A3:A100').getValues().map(function (r) { return chu_(r[0]); });
  if (ten.indexOf(tx.category) < 0) throw new Error('Hạng mục không có trong tab Danh mục: ' + tx.category);
  return {
    date: tx.date, type: tx.type, category: tx.category, amount: amount,
    method: String(tx.method || '').slice(0, 40), member: String(tx.member || '').slice(0, 40), note: String(tx.note || '').slice(0, 300),
  };
}

function ghiDong_(sh, row, t) {
  sh.getRange(row, 1, 1, 3).setValues([[serial_(t.date), t.type, t.category]]);
  sh.getRange(row, 5, 1, 4).setValues([[t.amount, t.method, t.member, t.note]]);
}

/** Dòng trống đầu tiên sau dòng cuối có dữ liệu (bỏ qua cột D và I vì là công thức). */
function dongTrongTiepTheo_(sh) {
  const max = sh.getMaxRows();
  const vals = sh.getRange(2, 1, Math.max(1, max - 1), 8).getValues();
  let last = 1;
  for (let i = vals.length - 1; i >= 0; i--) {
    const r = vals[i];
    if ([0, 1, 2, 4, 5, 6, 7].some(function (c) { return r[c] !== '' && r[c] !== null; })) { last = i + 2; break; }
  }
  const row = last + 1;
  if (row > max) sh.insertRowsAfter(max, 200);
  return row;
}

function kiemTraDongKhop_(sh, row, expect) {
  row = Number(row);
  if (!(row >= 2) || !expect) throw new Error('Thiếu thông tin dòng.');
  const tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  const r = sh.getRange(row, 1, 1, 5).getValues()[0];
  const khop = ngay_(r[0], tz) === expect.date && chu_(r[1]) === expect.type && chu_(r[2]) === expect.category && so_(r[4]) === Number(expect.amount);
  if (!khop) throw new Error('Dòng này đã thay đổi trong Google Sheet. Hãy tải lại dữ liệu rồi thử lại.');
}

/* ------------------------------------------------------------ HỖ TRỢ */

function sheet_(ten) {
  const sh = SpreadsheetApp.getActive().getSheetByName(ten);
  if (!sh) throw new Error('Không tìm thấy tab "' + ten + '".');
  return sh;
}

function serial_(iso) {
  const p = iso.split('-').map(Number);
  return Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - Date.UTC(1899, 11, 30)) / 86400000);
}

function ngay_(v, tz) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  if (typeof v === 'number' && v > 0) return Utilities.formatDate(new Date(Date.UTC(1899, 11, 30) + v * 86400000), 'UTC', 'yyyy-MM-dd');
  const m = String(v || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}

function so_(v) {
  if (typeof v === 'number') return v;
  const n = Number(String(v || '').replace(/[^\d,-]/g, '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
}

function chu_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
