-- Chạy sau khi đã nạp TV1–TV5 và dữ liệu mẫu TV2 (không thay đổi dữ liệu).
USE shopee_db;
-- Đơn 1, 7: 387.000 + 259.000 = 646.000 (không tính đơn 10 PENDING).
-- Đơn 2: 450.000 + 2*55.000 - 56.000 = 504.000 (giá cáp hiện tại 59.000).
-- Đơn 9: 2*179.000 = 358.000 (giá hiện tại 189.000, đơn 3 SHIPPING bỏ qua).
-- Đơn 4: 850.000 - 50.000 = 800.000 (giá hiện tại 890.000).
-- Shop 5: chỉ có CANCELLED / SHIPPING -> 0.
SELECT ShopID, ShopName, fn_tv5_doanh_thu_shop(ShopID,'2026-10-01','2026-11-30') AS Revenue
FROM SHOP ORDER BY ShopID;
SELECT fn_tv5_doanh_thu_shop(2,'2026-10-12','2026-10-12') AS actual, 504000 AS expected;
SELECT fn_tv5_doanh_thu_shop(2,'2026-11-01','2026-11-30') AS actual, 0 AS expected;
SELECT fn_tv5_doanh_thu_shop(1,'2020-01-01','2020-01-31') AS actual, 0 AS expected;
-- Sản phẩm 1: tồn 50,40,0 sau khi giữ hàng. Mục tiêu 45: thiếu 0+5+45=50.
SELECT VariantID, Color, Size, StockQuantity, GREATEST(0,45-StockQuantity) AS Need
FROM PRODUCT_VARIANT WHERE ProductID=1 ORDER BY VariantID;
SELECT fn_tv5_so_luong_can_nhap(1,45) AS actual, 50 AS expected;
SELECT fn_tv5_so_luong_can_nhap(3,40) AS actual, 25 AS expected;
SELECT fn_tv5_so_luong_can_nhap(1,0) AS actual, 0 AS expected;
-- Demo lỗi: bỏ comment và chạy TỪNG lệnh riêng (mỗi lệnh phải báo lỗi 45000).
-- SELECT fn_tv5_doanh_thu_shop(NULL,'2026-10-01','2026-11-30');
-- SELECT fn_tv5_doanh_thu_shop(2147483647,'2026-10-01','2026-11-30');
-- SELECT fn_tv5_doanh_thu_shop(1,NULL,'2026-11-30');
-- SELECT fn_tv5_doanh_thu_shop(1,'2026-11-30','2026-10-01');
-- SELECT fn_tv5_so_luong_can_nhap(1,-1);
-- SELECT fn_tv5_so_luong_can_nhap(1,NULL);
-- SELECT fn_tv5_so_luong_can_nhap(2147483647,45);
