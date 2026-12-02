-- BTL2 - TV5 - Cau 2.4: hai stored function doc du lieu, khong sua CSDL.
SET NAMES utf8mb4;
USE shopee_db;
DROP FUNCTION IF EXISTS fn_doanh_thu_shop;
DROP FUNCTION IF EXISTS fn_so_luong_can_nhap;
DELIMITER $$

-- Doanh thu hang hoa sau voucher, khong gom phi van chuyen.
-- Loc theo ngay DAT hang (OrderDate), chi don hien co trang thai COMPLETED.
CREATE FUNCTION fn_doanh_thu_shop(
    p_shop_id INT, p_tu_ngay DATE, p_den_ngay DATE
) RETURNS DECIMAL(38,2)
NOT DETERMINISTIC
READS SQL DATA
SQL SECURITY INVOKER
BEGIN
    DECLARE v_done BOOLEAN DEFAULT FALSE;
    DECLARE v_tien_hang DECIMAL(38,2);
    DECLARE v_giam_gia DECIMAL(15,2);
    DECLARE v_tong DECIMAL(38,2) DEFAULT 0;
    -- Moi dong cursor la MOT don: voucher chi tru mot lan, khong lap theo item.
    DECLARE cur_orders CURSOR FOR
        SELECT COALESCE(SUM(oi.Quantity * oi.UnitPrice), 0), o.AppliedDiscountAmount
        FROM `ORDER` o
        LEFT JOIN ORDER_ITEM oi ON oi.OrderID = o.OrderID
        WHERE o.ShopID = p_shop_id AND o.OrderStatus = 'COMPLETED'
          AND DATE(o.OrderDate) BETWEEN p_tu_ngay AND p_den_ngay
        GROUP BY o.OrderID, o.AppliedDiscountAmount;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = TRUE;

    IF p_shop_id IS NULL OR p_shop_id <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Mã cửa hàng phải là số nguyên dương.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM SHOP WHERE ShopID = p_shop_id) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cửa hàng không tồn tại.';
    END IF;
    IF p_tu_ngay IS NULL OR p_den_ngay IS NULL OR YEAR(p_tu_ngay) < 1000
       OR YEAR(p_den_ngay) < 1000 OR MONTH(p_tu_ngay) = 0 OR MONTH(p_den_ngay) = 0
       OR DAY(p_tu_ngay) = 0 OR DAY(p_den_ngay) = 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Phải cung cấp đủ hai ngày hợp lệ.';
    END IF;
    IF p_tu_ngay > p_den_ngay THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Từ ngày không được sau đến ngày.';
    END IF;

    OPEN cur_orders;
    read_orders: LOOP
        FETCH cur_orders INTO v_tien_hang, v_giam_gia;
        IF v_done THEN LEAVE read_orders; END IF;
        SET v_tong = v_tong + v_tien_hang - v_giam_gia;
    END LOOP;
    CLOSE cur_orders;
    RETURN v_tong;
END$$

-- Muc ton muc tieu ap dung CHO TUNG phan loai, khong phai tong san pham.
CREATE FUNCTION fn_so_luong_can_nhap(
    p_product_id INT, p_muc_ton_muc_tieu INT
) RETURNS BIGINT
NOT DETERMINISTIC
READS SQL DATA
SQL SECURITY INVOKER
BEGIN
    DECLARE v_done BOOLEAN DEFAULT FALSE;
    DECLARE v_stock INT;
    DECLARE v_total BIGINT DEFAULT 0;
    DECLARE cur_variants CURSOR FOR
        SELECT StockQuantity FROM PRODUCT_VARIANT WHERE ProductID = p_product_id;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = TRUE;

    IF p_product_id IS NULL OR p_product_id <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Mã sản phẩm phải là số nguyên dương.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM PRODUCT WHERE ProductID = p_product_id) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Sản phẩm không tồn tại.';
    END IF;
    IF p_muc_ton_muc_tieu IS NULL OR p_muc_ton_muc_tieu < 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Mức tồn mục tiêu phải là số nguyên không âm.';
    END IF;

    OPEN cur_variants;
    read_variants: LOOP
        FETCH cur_variants INTO v_stock;
        IF v_done THEN LEAVE read_variants; END IF;
        IF v_stock < p_muc_ton_muc_tieu THEN
            SET v_total = v_total + (p_muc_ton_muc_tieu - v_stock);
        END IF;
    END LOOP;
    CLOSE cur_variants;
    RETURN v_total;
END$$
DELIMITER ;
