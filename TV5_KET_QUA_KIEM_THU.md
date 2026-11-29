# Kết quả kiểm thử TV5

## Đã thực hiện

| Hạng mục | Kết quả |
|---|---|
| Node test: validation, handler, repository mock, EJS | 43/43 PASS (xem TV5_test_unit_log.txt) |
| Node --check cho tất cả file JS trong app (không tính dependency) | PASS |
| Đối chiếu SQL TV3 với ZIP nộp riêng | Trùng nội dung (chuẩn hóa xuống dòng/BOM) |
| Đối chiếu SQL TV4 với RAR nộp riêng | Chỉ khác comment Active ở bản chính |
| SQL TV1–TV4 có trong ZIP gốc | Giữ nguyên byte-for-byte |
| Tính tham chiếu độc lập từ seed TV2: 10 đơn, 15 phân loại; giá lịch sử, discount, trạng thái, giữ/hoàn kho | Khớp 5 doanh thu và 3 kết quả nhập hàng trong README |
| Render EJS bằng Chromium với dữ liệu mock tại 1440 px và 390 px | Không tràn ngang trang; bảng cuộn ngang trên mobile |

## Chưa thực hiện được trong môi trường này

- Không có MySQL Server/CLI, nên **chưa chạy CREATE FUNCTION trên MySQL 8** và chưa xác minh trigger, nạp seed, routine hay toàn bộ tích hợp với MySQL thật.
- npm ci --offline thiếu package cache; npm registry không phân giải được DNS. Unit test dùng EJS sẵn có từ RAR TV4; không phải npm ci thành công.
- `npm run test:tv5:mysql` và `npm run test:tv5:http` đã được viết nhưng chưa chạy. Cần thực hiện trên máy có MySQL 8 và app đầy đủ dependency.

## Thay đổi so với ZIP gốc

- `README.md`
- `app/README.md`
- `app/package.json`
- `app/public/style.css`
- `app/routes/admin.js`
- `app/routes/auth.js`
- `app/routes/seller.js`
- `app/views/partials/footer.ejs`

Các file mới gồm SQL TV5, demo TV5, demo TV4 lấy từ bản riêng, repository, route, view, tests, README TV5 và log. Không chỉnh logic chức năng TV1–TV4.
