# Ngân Sách – hướng dẫn cài đặt

App theo dõi thu chi và dự toán gia đình theo tháng, dữ liệu nằm trong Google Sheet **"Chi tiêu"** của chủ sheet.
Một người ghi cho cả nhà; mỗi khoản ghi rõ là của ai (2 nguồn lương, 2 nguồn chi mỗi ngày), hoặc "Chung".

| Thư mục | Là gì | Đưa đi đâu |
|---|---|---|
| `apps-script/Code.gs` | Cầu nối đọc/ghi Google Sheet | Dán vào Apps Script của sheet "Chi tiêu" |
| `app/` | Giao diện app | Đưa lên GitHub Pages (repo riêng, ví dụ `ngansach`) |
| `dev/` | Dữ liệu mẫu (số liệu giả) và icon gốc | Không cần đưa lên mạng |

## Sheet "Chi tiêu" (đã dựng sẵn)

| Tab | Nội dung |
|---|---|
| **Giao dịch** | Sổ ghi từng khoản: Ngày, Loại (Thu/Chi), Hạng mục, Nhóm (tự tính), Số tiền, Hình thức, **Người** (tiền của ai), Ghi chú, Tháng (tự tính) |
| **Danh mục** | Hạng mục + nhóm + loại + **dự toán / tháng** (cột D), hình thức thanh toán (cột F), **thành viên** (cột H, đang để Tú và Hằng theo file mẫu), nhóm chi tiêu (cột J), **mục tiêu tiết kiệm theo tháng** (cột L–M), **tiết kiệm có sẵn** (ô O3) |
| **Tổng hợp** | Dự toán so với thực tế theo tháng, theo nhóm, theo hạng mục, 12 tháng trong năm (có biểu đồ), và thu/chi **theo từng người** |
| **Hướng dẫn** | Cách dùng sheet |

**Trước khi dùng, chủ sheet điền ở tab Danh mục:**
1. Cột **D – Dự toán / tháng**: số tiền dự kiến cho từng hạng mục (thu nhập dự kiến cho dòng Lương…).
2. Cột **H – Thành viên**: tên hai người có thu nhập và chi tiêu (đang để Tú, Hằng, sửa lại cho đúng).
3. Thêm, bớt, đổi tên hạng mục tùy ý (giữ nguyên dòng tiêu đề và tên tab).

## Bước 1 – Apps Script (chủ sheet làm, bằng tài khoản Google của chủ sheet)

1. Mở sheet "Chi tiêu" → **Tiện ích mở rộng → Apps Script**.
2. Xóa code mẫu, dán toàn bộ `apps-script/Code.gs`.
3. Dòng `const MA_BI_MAT = 'doi-thanh-ma-cua-ban';` → đổi thành mã riêng (dài, không dấu, không khoảng trắng). **Ctrl + S**.
4. **Triển khai → Tùy chọn triển khai mới → ⚙️ → Ứng dụng web**
   - Thực thi với tư cách: **Tôi** · Người có quyền truy cập: **Bất kỳ ai** → **Triển khai**.
5. **Ủy quyền truy cập** → chọn tài khoản → nếu có cảnh báo: **Nâng cao → Đi tới … (không an toàn) → Cho phép**.
6. Sao chép **URL ứng dụng web** (đuôi `/exec`).

> Người triển khai là người "đứng tên" ghi vào sheet. Nên để chính chủ sheet làm bước này.

## Bước 2 – Đưa app lên GitHub Pages

1. Tạo repo mới, ví dụ **`ngansach`**, chế độ **Public**.
2. **Add file → Upload files** → kéo **các file bên trong** `ngan-sach/app/`
   (`index.html`, `app.js`, `styles.css`, `sw.js`, `manifest.webmanifest`, thư mục `icons`) → **Commit changes**.
3. **Settings → Pages → Branch: main, / (root) → Save**. Link: `https://<tên-github>.github.io/ngansach/`.

## Bước 3 – Cài lên điện thoại của người ghi

- **iPhone:** mở link bằng **Safari** → **Chia sẻ → Thêm vào MH chính**.
- **Android:** mở link bằng **Chrome** → menu **⋮ → Thêm vào màn hình chính** (hoặc "Cài đặt ứng dụng").

Mở app → **Kết nối Google Sheet**: dán URL `/exec`, nhập mã bí mật → **Lưu và kiểm tra kết nối**.

## Cách dùng

- **Tổng quan:** số dư tháng, thu nhập, đã chi, còn được chi; thẻ riêng cho **từng người** (thu, chi, còn lại, hôm nay chi bao nhiêu); mức nên chi mỗi ngày; các hạng mục sắp vượt hoặc đã vượt.
- **＋ (nút đỏ):** chọn **của ai** (người 1, người 2 hoặc Chung), Chi hay Thu, số tiền, hạng mục (chia theo nhóm như file Excel), hình thức thanh toán. App nhớ người và hình thức dùng lần trước, và báo trước nếu khoản này làm hạng mục vượt dự toán.
- **🎯 Mục tiêu tiết kiệm** (trang Tổng quan → "Đặt mục tiêu tiết kiệm" hoặc "Sửa"): nhập số tiền muốn để dành trong tháng
  (hoặc bấm nhanh 10–50% thu nhập). App tính:
  - **Được chi cả tháng** = thu nhập dự tính − mục tiêu. Thu nhập dự tính lấy số lớn hơn giữa thực tế và dự kiến
    (cột D tab Danh mục) của từng khoản thu, nên lương chưa về vẫn được tính.
  - **Mỗi ngày nên chi tối đa** = (được chi − đã chi trước hôm nay) ÷ số ngày còn lại của tháng. Hôm nay chi ít thì
    các ngày sau được chi nhiều hơn, chi quá thì các ngày sau tự giảm.
  - Tháng đã qua: hiện mục tiêu, số thực tế để dành được và Đạt / Thiếu.
  - Mục tiêu lưu ở tab Danh mục, cột L–M (mỗi tháng một dòng). Tháng chưa đặt thì dùng mục tiêu của tháng gần nhất trước đó.
    Tab Tổng hợp, dòng 6 so mục tiêu với số dư thực tế.
- **Tổng tiết kiệm** (trang Tổng quan): số đã để dành từ trước tới nay (cộng dồn thu − chi các tháng), năm nay,
  tháng này (tạm tính), từng người, và so với các mục tiêu đã đặt (đạt bao nhiêu tháng). Bấm **Từng tháng ›** để xem
  bảng Để dành / Mục tiêu / Lũy kế ở tab Cả năm. Trong sheet: tab Tổng hợp, ô C3:D4.
  Dòng **Có sẵn trước khi ghi sổ → Nhập/Sửa**: số tiền đã để dành từ trước (ngân hàng, sổ tiết kiệm…), lưu ở
  tab Danh mục ô O3. Tổng tiết kiệm = số này + thu trừ chi của mọi tháng.
- **Ảnh đại diện:** ⚙️ Cài đặt → Ảnh đại diện → **Chọn ảnh** cho từng người, kéo/phóng to cho khuôn mặt vào giữa
  vòng tròn → **Lưu**. Ảnh chỉ lưu trên máy đó (không lên Google Sheet hay GitHub, vì repo GitHub để Public).
- **Ngân sách:** bảng Dự toán / Thực tế / Trạng thái theo nhóm và hạng mục như file Excel; thu nhập dự kiến so với thực tế và tỷ lệ lương của từng người.
- **Sổ ghi:** các khoản trong tháng theo ngày, tìm kiếm, lọc theo Thu/Chi và theo người; bấm vào một khoản để sửa hoặc xóa.
- **Cả năm:** thu và chi 12 tháng, thu chi của từng người, chi theo nhóm.
- Nút **‹ ›** ở đầu mỗi trang để xem tháng khác.
- Không có mạng vẫn ghi được; khoản mới tự gửi lên sheet khi mở app lúc có mạng.

## Bảo mật

- Trong sheet, bấm **Chia sẻ** → để **Bị hạn chế**, chỉ mời đúng email cần dùng. App không cần link chia sẻ.
- Link `/exec` và mã bí mật chỉ đưa cho người dùng app. Lộ thì đổi `MA_BI_MAT`, triển khai phiên bản mới, nhập lại mã trên các máy.

## Cập nhật sau này

- **Sửa Code.gs:** dán bản mới (nhớ gõ lại mã bí mật) → **Triển khai → Quản lý các tùy chọn triển khai → ✏️ → Phiên bản mới → Triển khai**. Link giữ nguyên.
- **Sửa app:** tăng số trong `const CACHE = 'ngansach-v…'` ở `app/sw.js`, tải lại các file đã đổi lên GitHub.

## Dùng thử không cần Google Sheet

Mở app → **Dùng thử, tự nhập dữ liệu**. App bắt đầu với sổ trống (danh mục và dự toán theo file Excel mẫu),
mọi khoản nhập chỉ lưu trên máy đó, tải lại trang không mất. Trong **⚙️ Cài đặt** có: đổi tên hai người,
xóa dữ liệu thử để làm lại, và thoát dùng thử để kết nối Google Sheet thật.
Chỉ cần đưa thư mục `app/` lên GitHub Pages là dùng thử được trên điện thoại, chưa cần cài Apps Script.

## Chạy thử trên máy tính

```powershell
python -m http.server 8765 --bind 127.0.0.1
```
Mở <http://localhost:8765/ngan-sach/app/index.html?demo> (dữ liệu mẫu, không ghi vào sheet).
