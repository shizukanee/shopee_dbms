-- Demo câu 2.2.1 và 2.3 của TV4.
-- Cần nạp schema, dữ liệu mẫu và các thủ tục TV4 trước khi chạy.
-- Chạy với mysql client --force để tiếp tục sau các câu cố ý vi phạm trigger.
SET NAMES utf8mb4;
USE shopee_db;
START TRANSACTION;

-- Ràng buộc trigger: danh mục đang có sản phẩm không thể trở thành danh mục cha.
SET @tv4_leaf_category = 13;
SET @tv4_shop = 1;

INSERT INTO PRODUCT (ShopID, CategoryID, ProductName, ProductStatus)
VALUES (@tv4_shop, @tv4_leaf_category, 'TV4 demo danh mục lá', 'HIDDEN');
SET @tv4_product = LAST_INSERT_ID();

-- [LỖI DỰ KIẾN] Danh mục 1 là danh mục cha, không được gán cho sản phẩm.
INSERT INTO PRODUCT (ShopID, CategoryID, ProductName, ProductStatus)
VALUES (@tv4_shop, 1, 'TV4 demo danh mục cha', 'HIDDEN');

-- [LỖI DỰ KIẾN] Không thể chuyển sản phẩm sang danh mục cha.
UPDATE PRODUCT
   SET CategoryID = 1
 WHERE ProductID = @tv4_product;

-- [LỖI DỰ KIẾN] Không thể tạo danh mục con dưới danh mục đang có sản phẩm.
INSERT INTO CATEGORY (CategoryName, ParentCategoryID)
VALUES ('TV4 demo thêm con bị chặn', @tv4_leaf_category);

-- Tạo danh mục con hợp lệ dưới danh mục gốc để minh họa UPDATE CATEGORY.
INSERT INTO CATEGORY (CategoryName, ParentCategoryID)
VALUES ('TV4 demo danh mục trung gian', 1);
SET @tv4_category_to_update = LAST_INSERT_ID();

-- [LỖI DỰ KIẾN] Không thể đổi cha thành danh mục đang được sản phẩm sử dụng.
UPDATE CATEGORY
   SET ParentCategoryID = @tv4_leaf_category
 WHERE CategoryID = @tv4_category_to_update;

ROLLBACK;

-- Query 1: tìm sản phẩm theo từ khóa, shop, danh mục và trạng thái.
CALL sp_tv4_tim_kiem_san_pham(NULL, 1, NULL, 'ACTIVE');

-- Query 2: thống kê theo shop/danh mục, lọc kết quả bằng HAVING.
CALL sp_tv4_thong_ke_ton_kho(NULL, 'ACTIVE', 1, 0);
