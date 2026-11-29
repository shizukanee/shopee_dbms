// Tách lớp truy cập dữ liệu để kiểm thử mà không phải giả lập toàn bộ ứng dụng.
export function createTv5Repository(pool) {
  return {
    async listShops() {
      const [rows] = await pool.execute('SELECT ShopID, ShopName, ShopStatus FROM SHOP ORDER BY ShopName');
      return rows;
    },
    async listProducts(shopId) {
      const [rows] = await pool.execute(`SELECT ProductID, ProductName, ProductStatus FROM PRODUCT
        WHERE ShopID = ? ORDER BY ProductName, ProductID`, [shopId]);
      return rows;
    },
    async revenue(shopId, from, to) {
      const [rows] = await pool.execute('SELECT fn_tv5_doanh_thu_shop(?, ?, ?) AS Revenue', [shopId, from, to]);
      return String(rows[0].Revenue);
    },
    async restock(shopId, productId, target) {
      const conn = await pool.getConnection();
      try {
        await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await conn.query('START TRANSACTION READ ONLY');
        // Kiểm tra quyền ngay trong snapshot của lần tính; không tin ProductID từ URL.
        const [products] = await conn.execute('SELECT ProductID FROM PRODUCT WHERE ProductID = ? AND ShopID = ?', [productId, shopId]);
        if (!products.length) return null;
        const [totals] = await conn.execute('SELECT CAST(fn_tv5_so_luong_can_nhap(?, ?) AS CHAR) AS RequiredQuantity', [productId, target]);
        const [variants] = await conn.execute(`SELECT VariantID, Color, Size, StockQuantity,
          GREATEST(0, CAST(? AS SIGNED) - StockQuantity) AS RequiredQuantity
          FROM PRODUCT_VARIANT WHERE ProductID = ? ORDER BY VariantID`, [target, productId]);
        return { total: String(totals[0].RequiredQuantity), variants };
      } finally {
        try { await conn.rollback(); } finally { conn.release(); }
      }
    }
  };
}
