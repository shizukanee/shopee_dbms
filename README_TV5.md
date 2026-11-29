# TV5 — BTL2 Hệ CSDL (MySQL 8)

## Phạm vi

- **2.4:** hai stored function: có đầu vào, kiểm tra đầu vào, `CURSOR`, `LOOP`, `IF`, `FETCH`, truy vấn dữ liệu và `SIGNAL SQLSTATE '45000'` với thông báo cụ thể.
- **3.3:** một trang Doanh thu & kế hoạch nhập hàng, gọi trực tiếp hai function bằng `mysql2` với placeholder `?`. Không tính kết quả chính bằng JavaScript, không tạo dữ liệu giả trong app. Seller chỉ xem shop của mình; admin chọn shop và sản phẩm thuộc shop; buyer không được truy cập.
- Không chỉnh schema, trigger, procedure của TV1–TV4. Bổ sung file demo TV4 từ bản nộp riêng (không có trong ZIP chính). Thay đổi app gốc giới hạn ở đăng ký route, menu, footer, CSS bổ sung và tài liệu.

## 1. Logic SQL

### `fn_tv5_doanh_thu_shop(shop_id, tu_ngay, den_ngay)`

Doanh thu hàng hóa sau voucher = tổng của từng đơn COMPLETED trong khoảng ngày đặt hàng (cả hai đầu mút): `SUM(Quantity * UnitPrice) - AppliedDiscountAmount`. Cursor đọc **một hàng cho một đơn**, không trừ voucher nhiều lần; `UnitPrice` là giá lịch sử. Không cộng phí giao hàng, không tính đơn PENDING, SHIPPING, CANCELLED hoặc các trạng thái chưa COMPLETED. Không join PAYMENT nên không nhân đôi khi có nhiều lần thanh toán. Dùng `DECIMAL(38,2)` và trả 0 khi không có đơn phù hợp. Đây là quy ước doanh thu của bài tập, không phải lợi nhuận, doanh thu theo thời điểm hoàn tất hay tiền thực nhận; schema không có cột ngày hoàn tất riêng. Voucher được trừ toàn bộ theo giá trị lưu trong ORDER, kể cả voucher freeship; không có logic phân bổ tài trợ voucher.

### `fn_tv5_so_luong_can_nhap(product_id, muc_ton_muc_tieu)`

`SUM(MAX(0, mức tồn mục tiêu - tồn hiện tại của mỗi phân loại))`. Cursor duyệt từng phân loại, IF chỉ cộng lượng thiếu; không bù chéo giữa các size/màu. Mục tiêu nguyên không âm, áp dụng cho **mỗi phân loại**. Hàm trả BIGINT. Sản phẩm tồn tại nhưng chưa có phân loại trả 0 kèm cảnh báo trên UI; đây không phải xác nhận đủ hàng. Số lượng là đề xuất tĩnh, không dự báo nhu cầu và không ghi vào kho. UI có thể tính cho cả sản phẩm không ACTIVE, vì đây là công cụ phân tích; cần kiểm tra trạng thái trước khi nhập thực tế.

## 2. Cách cài đặt (Windows, MySQL Workbench)

**Nếu đã có database của nhóm:** chỉ mở và chạy `TV5_2.4_ham_doanh_thu_nhap_hang.sql` trong Workbench (Execute All). File này chỉ drop/create 2 function TV5, không drop database. `SQL SECURITY INVOKER` yêu cầu tài khoản app có quyền đọc bảng và EXECUTE function. Nếu MySQL báo 1419 do binary logging, nhờ quản trị MySQL cấp quyền tạo function hoặc cấu hình phù hợp cho máy demo; không tắt bảo mật tùy tiện.

**Nếu chưa có database demo:** xem thứ tự 7 file trong `README.md`. File TV1 sẽ xóa database `shopee_db` hiện có, nên không chạy trên dữ liệu cần giữ. Chỉ chạy các file tạo/nạp chính thức, không chạy các file demo cố tình báo lỗi khi cài đặt.

Sau đó vào thư mục `app`:

```powershell
npm ci
Copy-Item .env.example .env
notepad .env
# sửa DB_USER, DB_PASSWORD, DB_PORT; chỉ seed nếu dùng dữ liệu demo TV2
npm run seed-demo
npm start
```

Mở http://localhost:3000. Mật khẩu demo `123456` sau seed. Seller: `khang.hoang@gmail.com`, admin: `son.phan@shopee-admin.vn`. Chọn menu **Doanh thu & nhập hàng**. Khi admin, chọn shop rồi nhấn Chọn cửa hàng trước khi tính. Trang có hai form độc lập; mỗi lần submit chỉ tính công cụ tương ứng.

## 3. Kịch bản demo (dữ liệu mẫu TV2 nguyên vẹn)

| Trường hợp | Tham số | Kết quả kỳ vọng theo dữ liệu mẫu |
|---|---|---:|
| Doanh thu shop 1 | 01/10–30/11/2026 | 646.000 đ |
| Doanh thu shop 2 | 01/10–30/11/2026 | 504.000 đ |
| Doanh thu shop 3 | 01/10–30/11/2026 | 358.000 đ |
| Doanh thu shop 4 | 01/10–30/11/2026 | 800.000 đ |
| Doanh thu shop 5 | 01/10–30/11/2026 | 0 đ |
| Shop 2, chỉ ngày 12/10/2026 | cùng ngày đầu/cuối | 504.000 đ |
| Shop 2 tháng 11/2026 | đơn PENDING không tính | 0 đ |
| Nhập hàng SP 1 | target 45 | 50 (tồn 50,40,0 → thiếu 0,5,45) |
| Nhập hàng SP 3 | target 40 | 25 (tồn 30,25 → thiếu 10,15) |
| Nhập hàng SP 1 | target 0 | 0 |
| Nhập target âm / ngày đảo / shop sai | đầu vào không hợp lệ | Lỗi cụ thể |

Ví dụ shop 2: đơn #2 có tai nghe 450.000 và 2 cáp × 55.000; trừ voucher 56.000 = 504.000. Giá cáp hiện tại 59.000 không được dùng. Phí ship 30.000 không tính. Lần thanh toán FAILED không làm doanh thu nhân đôi.

Chạy `TV5_demo_test_ham.sql` trong Workbench; các ví dụ lỗi được comment để không làm gián đoạn demo. Bỏ comment từng câu lỗi nếu muốn minh họa SIGNAL.

## 4. Kiểm thử tự động

Từ thư mục `app`:

```powershell
npm run test:tv5        # unit, repository mock, render EJS; không cần MySQL
npm run test:tv5:mysql  # database thực với seed TV2 nguyên vẹn
```

Trong terminal thứ hai khi `npm start` đang chạy và đã seed tài khoản:

```powershell
npm run test:tv5:http   # login và GET thật, quyền seller/admin/buyer, smoke TV3/TV4
```

Nếu server không ở PORT mặc định, set `TV5_TEST_URL` (hoặc dùng PORT từ .env). Hai suite MySQL/HTTP thật kiểm tra giá trị theo dữ liệu mẫu nguyên vẹn; nếu nhóm sửa dữ liệu thì expected cần cập nhật. Không chạy các demo TV3/TV4 có thay đổi dữ liệu trước khi xác minh fixture.

## 5. File bàn giao và giới hạn kiểm thử

- `TV5_2.4_ham_doanh_thu_nhap_hang.sql`: nộp câu 2.4.
- `TV5_demo_test_ham.sql`: demo trực tiếp trong MySQL.
- `app/tv5Repository.js`, `app/routes/tv5.js`, `app/views/tv5.ejs`: logic kết nối, validate, UI.
- `app/tests/`: test unit + MySQL + HTTP.
- `TV5_test_unit_log.txt`, `TV5_KET_QUA_KIEM_THU.md`: bằng chứng và trạng thái kiểm thử.

Môi trường thực hiện không có MySQL Server và không truy cập được npm registry. Unit test dùng EJS có sẵn từ gói TV4, repository giả lập; không coi đó là kết quả chạy MySQL thật. Các kết quả kỳ vọng ở bảng trên được tính từ seed và trigger. Suite MySQL/HTTP cần chạy trên máy nhóm; chưa có xác nhận toàn hệ thống chạy với MySQL 8. Không kèm node_modules, .env hoặc mật khẩu thật trong ZIP.
