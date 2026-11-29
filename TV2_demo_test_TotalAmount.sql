-- =====================================================================
-- BTL2 - TV2 - DEMO CÂU 2.2.2: TRIGGER TÍNH THUỘC TÍNH DẪN XUẤT TotalAmount
--
--   TotalAmount = Σ Subtotal + ShippingFeeAtOrder - AppliedDiscountAmount
--   Subtotal    = Quantity * UnitPrice   (tính trước bằng fn_subtotal_don_hang)
--
-- Kịch bản tạo 1 đơn hàng mới rồi lần lượt thực hiện MỌI thao tác DML làm
-- thay đổi TotalAmount. Sau mỗi bước in ra:
--   TotalAmount (do trigger tính) | KyVong (tính tay) | Khop (1 = đúng)
--
-- Toàn bộ chạy trong 1 transaction và ROLLBACK ở cuối: không thay đổi dữ liệu.
-- Không dùng DELIMITER → chạy được bằng Workbench (Execute All), mysql CLI
-- hoặc extension SQL của VS Code.
--
-- Điều kiện: đã nạp TV1, TV2 (trigger + dữ liệu mẫu). Dùng dữ liệu mẫu:
--   người mua 1 (địa chỉ 1), shop 1 "Lan Fashion",
--   phân loại (1,1) Áo thun trắng M 129.000 · (2,1) Váy hồng S 259.000,
--   voucher GIAM10 (giảm 10%, hiệu lực 01/10/2026 – 31/12/2026).
-- =====================================================================
USE shopee_db;

START TRANSACTION;

-- ---------------------------------------------------------------------
-- BƯỚC 1 · INSERT ORDER → trg_total_order_bi
--   Đơn mới chưa có chi tiết: tiền hàng 0, ship 30.000 → Tổng 30.000
-- ---------------------------------------------------------------------
INSERT INTO `ORDER` (BuyerID, ShopID, AddressID, VoucherID, Note,
                     RecipientName, Phone, DetailAddress, Ward, Province,
                     AppliedDiscountAmount, ShippingFeeAtOrder)
VALUES (1, 1, 1, NULL, 'Demo trigger TotalAmount',
        '-', '0000000000', '-', '-', '-',     -- trigger trg_order_bi tự sao chép địa chỉ
        0, 30000);
SET @o = LAST_INSERT_ID();

SELECT '1. INSERT ORDER (ship 30.000)' AS Buoc,
       fn_subtotal_don_hang(OrderID) AS TienHang, ShippingFeeAtOrder AS PhiShip,
       AppliedDiscountAmount AS Giam, TotalAmount, 30000 AS KyVong, TotalAmount = 30000 AS Khop
  FROM `ORDER` WHERE OrderID = @o;

-- ---------------------------------------------------------------------
-- BƯỚC 2 · INSERT ORDER_ITEM → trg_total_orderitem_ai
--   + 2 áo trắng M × 129.000 = 258.000 → Tổng 258.000 + 30.000 = 288.000
--   (ItemID = 0, UnitPrice = 0: trigger 1.1 tự đánh số và lấy giá hiện tại)
-- ---------------------------------------------------------------------
INSERT INTO ORDER_ITEM (OrderID, ItemID, ProductID, VariantID, Quantity, UnitPrice)
VALUES (@o, 0, 1, 1, 2, 0);

SELECT '2. INSERT ORDER_ITEM: 2 x 129.000' AS Buoc,
       fn_subtotal_don_hang(OrderID) AS TienHang, ShippingFeeAtOrder AS PhiShip,
       AppliedDiscountAmount AS Giam, TotalAmount, 288000 AS KyVong, TotalAmount = 288000 AS Khop
  FROM `ORDER` WHERE OrderID = @o;

-- ---------------------------------------------------------------------
-- BƯỚC 3 · INSERT thêm 1 chi tiết
--   + 1 váy hồng S 259.000 → Tổng 288.000 + 259.000 = 547.000
-- ---------------------------------------------------------------------
INSERT INTO ORDER_ITEM (OrderID, ItemID, ProductID, VariantID, Quantity, UnitPrice)
VALUES (@o, 0, 2, 1, 1, 0);

SELECT '3. INSERT ORDER_ITEM: + 1 x 259.000' AS Buoc,
       fn_subtotal_don_hang(OrderID) AS TienHang, ShippingFeeAtOrder AS PhiShip,
       AppliedDiscountAmount AS Giam, TotalAmount, 547000 AS KyVong, TotalAmount = 547000 AS Khop
  FROM `ORDER` WHERE OrderID = @o;

-- Chi tiết đơn lúc này (Subtotal là thuộc tính dẫn xuất, không lưu)
SELECT ItemID, ProductID, VariantID, Quantity, UnitPrice, Quantity * UnitPrice AS Subtotal
  FROM ORDER_ITEM WHERE OrderID = @o ORDER BY ItemID;

-- ---------------------------------------------------------------------
-- BƯỚC 4 · UPDATE ORDER_ITEM.Quantity → trg_total_orderitem_au
--   Áo trắng 2 → 3: 3 × 129.000 + 259.000 + 30.000 = 676.000
-- ---------------------------------------------------------------------
UPDATE ORDER_ITEM SET Quantity = 3 WHERE OrderID = @o AND ItemID = 1;

SELECT '4. UPDATE Quantity áo: 2 -> 3' AS Buoc,
       fn_subtotal_don_hang(OrderID) AS TienHang, ShippingFeeAtOrder AS PhiShip,
       AppliedDiscountAmount AS Giam, TotalAmount, 676000 AS KyVong, TotalAmount = 676000 AS Khop
  FROM `ORDER` WHERE OrderID = @o;

-- ---------------------------------------------------------------------
-- BƯỚC 5 · DELETE ORDER_ITEM → trg_total_orderitem_ad
--   Bỏ váy: 3 × 129.000 + 30.000 = 417.000
-- ---------------------------------------------------------------------
DELETE FROM ORDER_ITEM WHERE OrderID = @o AND ItemID = 2;

SELECT '5. DELETE chi tiết váy' AS Buoc,
       fn_subtotal_don_hang(OrderID) AS TienHang, ShippingFeeAtOrder AS PhiShip,
       AppliedDiscountAmount AS Giam, TotalAmount, 417000 AS KyVong, TotalAmount = 417000 AS Khop
  FROM `ORDER` WHERE OrderID = @o;

-- ---------------------------------------------------------------------
-- BƯỚC 6 · UPDATE ORDER.ShippingFeeAtOrder → trg_total_order_bu
--   Ship 30.000 → 15.000: 387.000 + 15.000 = 402.000
-- ---------------------------------------------------------------------
UPDATE `ORDER` SET ShippingFeeAtOrder = 15000 WHERE OrderID = @o;

SELECT '6. UPDATE phí ship 30.000 -> 15.000' AS Buoc,
       fn_subtotal_don_hang(OrderID) AS TienHang, ShippingFeeAtOrder AS PhiShip,
       AppliedDiscountAmount AS Giam, TotalAmount, 402000 AS KyVong, TotalAmount = 402000 AS Khop
  FROM `ORDER` WHERE OrderID = @o;

-- ---------------------------------------------------------------------
-- BƯỚC 7 · UPDATE ORDER.AppliedDiscountAmount → trg_total_order_bu
--   Áp voucher GIAM10: giảm 10% × 387.000 = 38.700 → 402.000 - 38.700 = 363.300
-- ---------------------------------------------------------------------
-- Lấy mã voucher ra biến trước: không đọc VOUCHER trong chính câu UPDATE vì
-- trigger kiểm tra voucher (TV1) cũng truy cập bảng này (lỗi MySQL 1442).
SET @v = (SELECT VoucherID FROM VOUCHER WHERE Code = 'GIAM10');
UPDATE `ORDER`
   SET VoucherID = @v,
       AppliedDiscountAmount = 38700
 WHERE OrderID = @o;

SELECT '7. UPDATE tiền giảm (GIAM10) 38.700' AS Buoc,
       fn_subtotal_don_hang(OrderID) AS TienHang, ShippingFeeAtOrder AS PhiShip,
       AppliedDiscountAmount AS Giam, TotalAmount, 363300 AS KyVong, TotalAmount = 363300 AS Khop
  FROM `ORDER` WHERE OrderID = @o;

-- ---------------------------------------------------------------------
-- BƯỚC 8 · Cố tình sửa tay TotalAmount → trg_total_order_bu tính lại
--   UPDATE TotalAmount = 1 nhưng kết quả vẫn 363.300 (không sửa tay được)
-- ---------------------------------------------------------------------
UPDATE `ORDER` SET TotalAmount = 1 WHERE OrderID = @o;

SELECT '8. Sửa tay TotalAmount = 1 (bị tính lại)' AS Buoc,
       fn_subtotal_don_hang(OrderID) AS TienHang, ShippingFeeAtOrder AS PhiShip,
       AppliedDiscountAmount AS Giam, TotalAmount, 363300 AS KyVong, TotalAmount = 363300 AS Khop
  FROM `ORDER` WHERE OrderID = @o;

-- ---------------------------------------------------------------------
-- BƯỚC 9 · Đơn giá được "đóng băng" khi đặt hàng
--   Người bán tăng giá áo trắng M lên 150.000 → đơn ĐÃ ĐẶT không đổi tổng
--   (UnitPrice trong ORDER_ITEM là giá lịch sử, trigger tính theo UnitPrice).
-- ---------------------------------------------------------------------
UPDATE PRODUCT_VARIANT SET Price = 150000 WHERE ProductID = 1 AND VariantID = 1;

SELECT '9. Đổi giá sản phẩm sau khi đặt' AS Buoc,
       fn_subtotal_don_hang(OrderID) AS TienHang, ShippingFeeAtOrder AS PhiShip,
       AppliedDiscountAmount AS Giam, TotalAmount, 363300 AS KyVong, TotalAmount = 363300 AS Khop
  FROM `ORDER` WHERE OrderID = @o;

-- ---------------------------------------------------------------------
-- BƯỚC 10 · Kiểm tra toàn bộ đơn trong CSDL: TotalAmount luôn khớp công thức
--   (SoDonSai = 0 nghĩa là mọi đơn đều được trigger tính đúng)
-- ---------------------------------------------------------------------
SELECT COUNT(*) AS TongSoDon,
       SUM(TotalAmount <> GREATEST(fn_subtotal_don_hang(OrderID)
                                   + ShippingFeeAtOrder - AppliedDiscountAmount, 0)) AS SoDonSai
  FROM `ORDER`;

-- Hoàn tác toàn bộ kịch bản (đơn demo, chi tiết, giá, tồn kho đều trở lại như cũ)
ROLLBACK;

SELECT 'Đã ROLLBACK - dữ liệu không thay đổi' AS KetThuc,
       (SELECT COUNT(*) FROM `ORDER` WHERE Note = 'Demo trigger TotalAmount') AS DonDemoConLai,
       (SELECT Price FROM PRODUCT_VARIANT WHERE ProductID = 1 AND VariantID = 1) AS GiaAoTrangM;
