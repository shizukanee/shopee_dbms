import pool from './db.js';

/**
 * MUA HÀNG — giỏ hàng, địa chỉ, đặt hàng, xử lý đơn.
 *
 * Ứng dụng chỉ ghi vào đúng bảng; các quy tắc nghiệp vụ do trigger của
 * TV1 (câu 1.1) và TV2 (câu 2.2.2) bảo đảm:
 *   - trg_order_bi        : shop phải hoạt động, địa chỉ thuộc người mua, sao lưu địa chỉ, voucher còn hạn/lượt
 *   - trg_orderitem_bi    : sản phẩm ACTIVE, đúng shop, tự lấy UnitPrice, TRỪ TỒN KHO (reserve_stock)
 *   - trg_total_*         : tự tính ORDER.TotalAmount
 *   - trg_order_bu        : không lùi trạng thái, không hủy khi đã giao vận chuyển, kiểm tra voucher khi xác nhận
 *   - trg_order_au        : hủy đơn → hoàn kho
 *   - trg_payment_*       : số tiền SUCCESS phải bằng tổng đơn, đơn hủy không thể SUCCESS
 *   - trg_shipment_*      : chỉ tạo vận chuyển khi đơn đã xác nhận
 */

export const SHIPPING_FEE = 30000; // phí vận chuyển cố định mỗi đơn (quy ước demo)

export const PAYMENT_METHOD_LABEL = {
  COD: 'Thanh toán khi nhận hàng (COD)',
  E_WALLET: 'Ví điện tử',
  BANK_TRANSFER: 'Chuyển khoản ngân hàng'
};
export const PAYMENT_STATUS_LABEL = {
  PENDING: 'Chờ thanh toán',
  SUCCESS: 'Đã thanh toán',
  FAILED: 'Thất bại',
  REFUNDED: 'Đã hoàn tiền'
};
export const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'PREPARING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'CANCELLED'];
export const ORDER_STATUS_LABEL = {
  PENDING: 'Chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  PREPARING: 'Đang chuẩn bị',
  SHIPPING: 'Đang giao',
  DELIVERED: 'Đã giao',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy'
};

const VISIBLE_SHOP = ['ACTIVE', 'WARNED'];

/** Lỗi nghiệp vụ phía ứng dụng (hiển thị nguyên văn cho người dùng). */
export class UserError extends Error {}

export const itemKey = (productId, variantId) => `${productId}-${variantId}`;

export function parseItemKeys(value) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(list.map(String).filter((k) => /^\d+-\d+$/.test(k)))];
}

async function inTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

// ---------------------------------------------------------------------
// Sản phẩm
// ---------------------------------------------------------------------
export async function getProductForBuyer(productId) {
  const [[product]] = await pool.query(
    `SELECT p.ProductID, p.ProductName, p.Description, p.ProductStatus, p.PostedDate,
            c.CategoryName, s.ShopID, s.ShopName, s.ShopStatus, s.SellerID
       FROM PRODUCT p
       JOIN SHOP s     ON s.ShopID = p.ShopID
       JOIN CATEGORY c ON c.CategoryID = p.CategoryID
      WHERE p.ProductID = ?`,
    [productId]
  );
  if (!product || product.ProductStatus !== 'ACTIVE' || !VISIBLE_SHOP.includes(product.ShopStatus)) {
    return null;
  }
  const [variants] = await pool.query(
    `SELECT VariantID, Color, Size, Price, StockQuantity
       FROM PRODUCT_VARIANT WHERE ProductID = ? ORDER BY VariantID`,
    [productId]
  );
  product.variants = variants;
  return product;
}

// ---------------------------------------------------------------------
// Giỏ hàng (CART / CART_ITEM)
// ---------------------------------------------------------------------
async function ensureCart(conn, buyerId) {
  await conn.query(
    'INSERT INTO CART (BuyerID) VALUES (?) ON DUPLICATE KEY UPDATE CartID = CartID',
    [buyerId]
  );
  const [[row]] = await conn.query('SELECT CartID FROM CART WHERE BuyerID = ?', [buyerId]);
  return row.CartID;
}

export async function addToCart(buyerId, productId, variantId, quantity) {
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 999) {
    throw new UserError('Số lượng phải từ 1 đến 999.');
  }
  return inTransaction(async (conn) => {
    const [[v]] = await conn.query(
      `SELECT v.StockQuantity, p.ProductStatus, s.ShopStatus, s.SellerID,
              IFNULL((SELECT ci.Quantity FROM CART c JOIN CART_ITEM ci ON ci.CartID = c.CartID
                       WHERE c.BuyerID = ? AND ci.ProductID = v.ProductID AND ci.VariantID = v.VariantID), 0) AS InCart
         FROM PRODUCT_VARIANT v
         JOIN PRODUCT p ON p.ProductID = v.ProductID
         JOIN SHOP s    ON s.ShopID = p.ShopID
        WHERE v.ProductID = ? AND v.VariantID = ?`,
      [buyerId, productId, variantId]
    );
    if (!v) throw new UserError('Phân loại sản phẩm không tồn tại.');
    if (v.ProductStatus !== 'ACTIVE' || !VISIBLE_SHOP.includes(v.ShopStatus)) {
      throw new UserError('Sản phẩm hiện không được bán.');
    }
    if (Number(v.SellerID) === Number(buyerId)) {
      throw new UserError('Không thể mua sản phẩm của chính cửa hàng mình.');
    }
    if (v.StockQuantity === 0) throw new UserError('Phân loại này đã hết hàng.');
    if (v.InCart + quantity > v.StockQuantity) {
      throw new UserError(
        `Chỉ còn ${v.StockQuantity} sản phẩm` + (v.InCart ? ` (giỏ hàng đã có ${v.InCart}).` : '.')
      );
    }
    const cartId = await ensureCart(conn, buyerId);
    await conn.query(
      `INSERT INTO CART_ITEM (CartID, ProductID, VariantID, Quantity) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE Quantity = Quantity + VALUES(Quantity)`,
      [cartId, productId, variantId, quantity]
    );
  });
}

export async function listCart(buyerId) {
  const [rows] = await pool.query(
    `SELECT ci.ProductID, ci.VariantID, ci.Quantity,
            v.Color, v.Size, v.Price, v.StockQuantity,
            p.ProductName, p.ProductStatus, s.ShopID, s.ShopName, s.ShopStatus
       FROM CART c
       JOIN CART_ITEM ci      ON ci.CartID = c.CartID
       JOIN PRODUCT_VARIANT v ON v.ProductID = ci.ProductID AND v.VariantID = ci.VariantID
       JOIN PRODUCT p         ON p.ProductID = ci.ProductID
       JOIN SHOP s            ON s.ShopID = p.ShopID
      WHERE c.BuyerID = ?
      ORDER BY s.ShopName, p.ProductName, ci.VariantID`,
    [buyerId]
  );
  for (const r of rows) {
    r.key = itemKey(r.ProductID, r.VariantID);
    r.LineTotal = Number(r.Price) * r.Quantity;
    r.problem =
      r.ProductStatus !== 'ACTIVE' || !VISIBLE_SHOP.includes(r.ShopStatus)
        ? 'Sản phẩm đã ngừng bán'
        : r.StockQuantity === 0
          ? 'Hết hàng'
          : r.Quantity > r.StockQuantity
            ? `Chỉ còn ${r.StockQuantity}`
            : null;
  }
  return rows;
}

export async function countCart(buyerId) {
  const [[row]] = await pool.query(
    'SELECT COUNT(*) AS n FROM CART c JOIN CART_ITEM ci ON ci.CartID = c.CartID WHERE c.BuyerID = ?',
    [buyerId]
  );
  return Number(row.n);
}

export async function updateCartItem(buyerId, productId, variantId, quantity) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 999) {
    throw new UserError('Số lượng phải từ 0 đến 999.');
  }
  if (quantity === 0) return removeCartItem(buyerId, productId, variantId);
  await pool.query(
    `UPDATE CART_ITEM ci JOIN CART c ON c.CartID = ci.CartID
        SET ci.Quantity = ?
      WHERE c.BuyerID = ? AND ci.ProductID = ? AND ci.VariantID = ?`,
    [quantity, buyerId, productId, variantId]
  );
}

export async function removeCartItem(buyerId, productId, variantId) {
  await pool.query(
    `DELETE ci FROM CART_ITEM ci JOIN CART c ON c.CartID = ci.CartID
      WHERE c.BuyerID = ? AND ci.ProductID = ? AND ci.VariantID = ?`,
    [buyerId, productId, variantId]
  );
}

// ---------------------------------------------------------------------
// Địa chỉ nhận hàng (ADDRESS)
// ---------------------------------------------------------------------
export async function listAddresses(buyerId) {
  const [rows] = await pool.query(
    `SELECT AddressID, RecipientName, Phone, DetailAddress, Ward, Province, IsDefault
       FROM ADDRESS WHERE BuyerID = ? ORDER BY IsDefault DESC, AddressID`,
    [buyerId]
  );
  return rows;
}

/** Mỗi người mua tối đa 1 địa chỉ mặc định (UNIQUE uq_address_default) → bỏ mặc định cũ trước. */
export async function addAddress(buyerId, v) {
  return inTransaction(async (conn) => {
    const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM ADDRESS WHERE BuyerID = ?', [buyerId]);
    const makeDefault = v.IsDefault || Number(n) === 0;
    if (makeDefault) {
      await conn.query('UPDATE ADDRESS SET IsDefault = FALSE WHERE BuyerID = ?', [buyerId]);
    }
    const [r] = await conn.query(
      `INSERT INTO ADDRESS (BuyerID, RecipientName, Phone, DetailAddress, Ward, Province, IsDefault)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [buyerId, v.RecipientName, v.Phone, v.DetailAddress, v.Ward, v.Province, makeDefault]
    );
    return r.insertId;
  });
}

export async function setDefaultAddress(buyerId, addressId) {
  return inTransaction(async (conn) => {
    const [[a]] = await conn.query(
      'SELECT AddressID FROM ADDRESS WHERE AddressID = ? AND BuyerID = ?',
      [addressId, buyerId]
    );
    if (!a) throw new UserError('Địa chỉ không tồn tại.');
    await conn.query('UPDATE ADDRESS SET IsDefault = FALSE WHERE BuyerID = ?', [buyerId]);
    await conn.query('UPDATE ADDRESS SET IsDefault = TRUE WHERE AddressID = ?', [addressId]);
  });
}

// ---------------------------------------------------------------------
// Thanh toán (checkout)
// ---------------------------------------------------------------------
async function findVoucher(conn, code) {
  const [[v]] = await conn.query(
    `SELECT VoucherID, Code, DiscountType, DiscountValue, MinOrderValue,
            NOW() BETWEEN StartTime AND EndTime AS Active
       FROM VOUCHER WHERE Code = ?`,
    [code]
  );
  return v || null;
}

/**
 * Gom các món đã chọn theo cửa hàng (mỗi cửa hàng = 1 đơn hàng), tính tạm
 * tiền hàng, phí ship, tiền giảm. Tiền giảm tính theo đúng công thức của
 * chk_voucher_amount (TV1) để khi xác nhận đơn không bị CSDL từ chối.
 */
export async function buildCheckout(buyerId, keys, voucherCodes = {}, conn = pool) {
  const selected = new Set(keys);
  const items = (await listCart(buyerId)).filter((i) => selected.has(i.key));
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.ShopID)) {
      groups.set(item.ShopID, { ShopID: item.ShopID, ShopName: item.ShopName, items: [], subtotal: 0 });
    }
    const g = groups.get(item.ShopID);
    g.items.push(item);
    g.subtotal += item.LineTotal;
  }

  const result = [];
  for (const g of groups.values()) {
    g.shippingFee = SHIPPING_FEE;
    g.voucherCode = String(voucherCodes[g.ShopID] ?? '').trim().toUpperCase();
    g.voucher = null;
    g.discount = 0;
    g.voucherError = null;
    if (g.voucherCode) {
      const v = await findVoucher(conn, g.voucherCode);
      if (!v) g.voucherError = `Mã ${g.voucherCode} không tồn tại.`;
      else if (!Number(v.Active)) g.voucherError = `Mã ${v.Code} chưa đến hạn hoặc đã hết hạn.`;
      else if (g.subtotal < Number(v.MinOrderValue)) {
        g.voucherError = `Mã ${v.Code} áp dụng cho đơn từ ${Number(v.MinOrderValue).toLocaleString('vi-VN')}₫.`;
      } else {
        const raw = v.DiscountType === 'PERCENT'
          ? Math.round(g.subtotal * Number(v.DiscountValue)) / 100
          : Number(v.DiscountValue);
        g.voucher = v;
        g.discount = Math.min(raw, g.subtotal);
      }
    }
    g.total = g.subtotal + g.shippingFee - g.discount;
    g.problems = g.items.filter((i) => i.problem).map((i) => `${i.ProductName}: ${i.problem}`);
    result.push(g);
  }
  return result;
}

/**
 * Đặt hàng: tạo 1 ORDER cho mỗi cửa hàng, thêm ORDER_ITEM, ghi PAYMENT,
 * xóa các món đã mua khỏi giỏ — tất cả trong MỘT transaction. Bất kỳ trigger
 * nào báo lỗi (hết hàng, voucher hết lượt…) thì toàn bộ được hoàn tác.
 */
export async function placeOrders(buyerId, { keys, addressId, method, voucherCodes, note }) {
  if (!PAYMENT_METHOD_LABEL[method]) throw new UserError('Vui lòng chọn phương thức thanh toán.');
  if (!addressId) throw new UserError('Vui lòng chọn địa chỉ nhận hàng.');

  return inTransaction(async (conn) => {
    const groups = await buildCheckout(buyerId, keys, voucherCodes, conn);
    if (groups.length === 0) throw new UserError('Chưa chọn sản phẩm nào để đặt.');
    for (const g of groups) {
      if (g.problems.length) throw new UserError(g.problems.join(' · '));
      if (g.voucherError) throw new UserError(g.voucherError);
    }

    const orderIds = [];
    for (const g of groups) {
      // Thông tin người nhận được trigger trg_order_bi sao chép từ ADDRESS (giá trị truyền vào chỉ để giữ chỗ).
      const [r] = await conn.query(
        `INSERT INTO \`ORDER\` (BuyerID, ShopID, AddressID, VoucherID, Note,
                                RecipientName, Phone, DetailAddress, Ward, Province,
                                AppliedDiscountAmount, ShippingFeeAtOrder)
         VALUES (?, ?, ?, ?, ?, '-', '0000000000', '-', '-', '-', ?, ?)`,
        [buyerId, g.ShopID, addressId, g.voucher?.VoucherID ?? null, note || null, g.discount, g.shippingFee]
      );
      const orderId = r.insertId;

      for (const item of g.items) {
        // ItemID = 0 và UnitPrice = 0: trigger tự đánh số dòng và lấy giá hiện tại, đồng thời trừ tồn kho.
        await conn.query(
          `INSERT INTO ORDER_ITEM (OrderID, ItemID, ProductID, VariantID, Quantity, UnitPrice)
           VALUES (?, 0, ?, ?, ?, 0)`,
          [orderId, item.ProductID, item.VariantID, item.Quantity]
        );
      }

      // TotalAmount do trigger của TV2 tính.
      const [[{ TotalAmount }]] = await conn.query('SELECT TotalAmount FROM `ORDER` WHERE OrderID = ?', [orderId]);
      // Mô phỏng: ví điện tử / chuyển khoản thanh toán thành công ngay; COD chờ thu khi giao hàng.
      await conn.query(
        'INSERT INTO PAYMENT (OrderID, Method, Amount, PaymentStatus) VALUES (?, ?, ?, ?)',
        [orderId, method, TotalAmount, method === 'COD' ? 'PENDING' : 'SUCCESS']
      );

      for (const item of g.items) {
        await conn.query(
          `DELETE ci FROM CART_ITEM ci JOIN CART c ON c.CartID = ci.CartID
            WHERE c.BuyerID = ? AND ci.ProductID = ? AND ci.VariantID = ?`,
          [buyerId, item.ProductID, item.VariantID]
        );
      }
      orderIds.push(orderId);
    }
    return orderIds;
  });
}

// ---------------------------------------------------------------------
// Danh sách đơn hàng
// ---------------------------------------------------------------------
export async function listOrders({ buyerId = null, shopId = null, status = null }) {
  const [orders] = await pool.query(
    `SELECT o.OrderID, o.BuyerID, o.ShopID, s.ShopName, o.OrderDate, o.OrderStatus, o.Note,
            o.RecipientName, o.Phone, o.DetailAddress, o.Ward, o.Province,
            o.ShippingFeeAtOrder, o.AppliedDiscountAmount, o.TotalAmount, vc.Code AS VoucherCode,
            CONCAT_WS(' ', u.LastName, u.MiddleName, u.FirstName) AS BuyerName,
            pay.Method AS PayMethod, pay.PaymentStatus AS PayStatus,
            sh.TrackingNumber, sh.Carrier, sh.ShipmentStatus, sh.EstimatedDate, sh.ActualDate
       FROM \`ORDER\` o
       JOIN SHOP s        ON s.ShopID = o.ShopID
       JOIN \`USER\` u    ON u.UserID = o.BuyerID
       LEFT JOIN VOUCHER vc ON vc.VoucherID = o.VoucherID
       LEFT JOIN SHIPMENT sh ON sh.OrderID = o.OrderID
       LEFT JOIN PAYMENT pay ON pay.PaymentID =
            (SELECT MAX(PaymentID) FROM PAYMENT WHERE OrderID = o.OrderID)
      WHERE (? IS NULL OR o.BuyerID = ?)
        AND (? IS NULL OR o.ShopID = ?)
        AND (? IS NULL OR o.OrderStatus = ?)
      ORDER BY o.OrderDate DESC, o.OrderID DESC`,
    [buyerId, buyerId, shopId, shopId, status, status]
  );
  if (orders.length === 0) return orders;

  const [items] = await pool.query(
    `SELECT oi.OrderID, oi.ItemID, oi.ProductID, oi.VariantID, oi.Quantity, oi.UnitPrice,
            p.ProductName, v.Color, v.Size
       FROM ORDER_ITEM oi
       JOIN PRODUCT p ON p.ProductID = oi.ProductID
       JOIN PRODUCT_VARIANT v ON v.ProductID = oi.ProductID AND v.VariantID = oi.VariantID
      WHERE oi.OrderID IN (?)
      ORDER BY oi.OrderID, oi.ItemID`,
    [orders.map((o) => o.OrderID)]
  );
  const byOrder = new Map(orders.map((o) => [o.OrderID, Object.assign(o, { items: [] })]));
  for (const it of items) byOrder.get(it.OrderID).items.push(it);
  return orders;
}

export async function countOrdersByStatus({ buyerId = null, shopId = null }) {
  const [rows] = await pool.query(
    `SELECT OrderStatus, COUNT(*) AS n FROM \`ORDER\`
      WHERE (? IS NULL OR BuyerID = ?) AND (? IS NULL OR ShopID = ?)
      GROUP BY OrderStatus`,
    [buyerId, buyerId, shopId, shopId]
  );
  return Object.fromEntries(rows.map((r) => [r.OrderStatus, Number(r.n)]));
}

// ---------------------------------------------------------------------
// Chuyển trạng thái đơn hàng
// ---------------------------------------------------------------------
/** Khóa đơn hàng (FOR UPDATE) và kiểm tra quyền sở hữu trước khi đổi trạng thái. */
async function withOwnedOrder({ buyerId = null, shopId = null }, orderId, fn) {
  return inTransaction(async (conn) => {
    const [[order]] = await conn.query(
      `SELECT OrderID, OrderStatus FROM \`ORDER\`
        WHERE OrderID = ? AND (? IS NULL OR BuyerID = ?) AND (? IS NULL OR ShopID = ?)
        FOR UPDATE`,
      [orderId, buyerId, buyerId, shopId, shopId]
    );
    if (!order) throw new UserError(`Không tìm thấy đơn hàng #${orderId}.`);
    return fn(conn, order);
  });
}

const setStatus = (conn, orderId, status) =>
  conn.query('UPDATE `ORDER` SET OrderStatus = ? WHERE OrderID = ?', [status, orderId]);

/** Hủy đơn (người mua hoặc người bán). Trigger chặn nếu đã giao vận chuyển và tự hoàn kho. */
export function cancelOrder(scope, orderId) {
  return withOwnedOrder(scope, orderId, async (conn) => {
    await setStatus(conn, orderId, 'CANCELLED');
    await conn.query(
      `UPDATE PAYMENT SET PaymentStatus = IF(PaymentStatus = 'SUCCESS', 'REFUNDED', 'FAILED')
        WHERE OrderID = ? AND PaymentStatus IN ('SUCCESS', 'PENDING')`,
      [orderId]
    );
  });
}

/** Người bán xác nhận đơn (trigger kiểm tra có chi tiết + điều kiện voucher). */
export function confirmOrder(shopId, orderId) {
  return withOwnedOrder({ shopId }, orderId, async (conn, order) => {
    if (order.OrderStatus !== 'PENDING') throw new UserError('Chỉ xác nhận được đơn đang chờ xác nhận.');
    await setStatus(conn, orderId, 'CONFIRMED');
  });
}

/** Người bán bàn giao cho đơn vị vận chuyển: tạo SHIPMENT rồi chuyển đơn sang SHIPPING. */
export function shipOrder(shopId, orderId) {
  return withOwnedOrder({ shopId }, orderId, async (conn, order) => {
    if (!['CONFIRMED', 'PREPARING'].includes(order.OrderStatus)) {
      throw new UserError('Chỉ giao vận chuyển được đơn đã xác nhận.');
    }
    await conn.query(
      `INSERT INTO SHIPMENT (OrderID, TrackingNumber, Carrier, ShippingFee, EstimatedDate, ShipmentStatus)
       SELECT OrderID, CONCAT('SPXW', LPAD(OrderID, 9, '0')), 'SPX Express', ShippingFeeAtOrder,
              DATE_ADD(CURRENT_DATE, INTERVAL 3 DAY), 'IN_TRANSIT'
         FROM \`ORDER\` WHERE OrderID = ?`,
      [orderId]
    );
    await setStatus(conn, orderId, 'SHIPPING');
  });
}

/** Giao thành công: SHIPMENT DELIVERED, đơn DELIVERED, thu tiền COD. */
export function deliverOrder(shopId, orderId) {
  return withOwnedOrder({ shopId }, orderId, async (conn, order) => {
    if (order.OrderStatus !== 'SHIPPING') throw new UserError('Chỉ xác nhận giao được đơn đang giao.');
    await conn.query(
      `UPDATE SHIPMENT SET ShipmentStatus = 'DELIVERED', ActualDate = NOW() WHERE OrderID = ?`,
      [orderId]
    );
    await setStatus(conn, orderId, 'DELIVERED');
    await conn.query(
      `UPDATE PAYMENT SET PaymentStatus = 'SUCCESS', PaymentTime = NOW()
        WHERE OrderID = ? AND Method = 'COD' AND PaymentStatus = 'PENDING'`,
      [orderId]
    );
  });
}

/** Người mua xác nhận đã nhận hàng → COMPLETED (được tính vào doanh thu TV5). */
export function completeOrder(buyerId, orderId) {
  return withOwnedOrder({ buyerId }, orderId, async (conn, order) => {
    if (order.OrderStatus !== 'DELIVERED') throw new UserError('Chỉ xác nhận được đơn đã giao.');
    await setStatus(conn, orderId, 'COMPLETED');
  });
}
