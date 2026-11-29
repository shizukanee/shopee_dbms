import { PRODUCT_STATUSES } from './helpers.js';

/**
 * Sắp xếp danh sách sản phẩm theo lựa chọn của người dùng (?sort=...).
 * Chạy trên kết quả đã lấy từ CSDL (thủ tục sp_tv4_tim_kiem_san_pham hoặc
 * listProducts), nên không phải sửa thủ tục. Giá trị rỗng = giữ thứ tự gốc.
 */
export const SORT_OPTIONS = {
  buyer: [
    ['', 'Mặc định'],
    ['price_asc', 'Giá thấp → cao'],
    ['price_desc', 'Giá cao → thấp'],
    ['newest', 'Mới nhất'],
    ['stock_desc', 'Còn nhiều hàng']
  ],
  seller: [
    ['', 'Mặc định'],
    ['stock_asc', 'Tồn kho tăng dần'],
    ['price_asc', 'Giá thấp → cao'],
    ['price_desc', 'Giá cao → thấp'],
    ['newest', 'Mới đăng'],
    ['oldest', 'Đăng lâu nhất']
  ],
  admin: [
    ['', 'Mặc định'],
    ['shop', 'Cửa hàng (A → Z)'],
    ['status', 'Trạng thái'],
    ['newest', 'Mới đăng'],
    ['oldest', 'Đăng lâu nhất']
  ]
};

/** Trả về khóa sắp xếp hợp lệ cho kênh, hoặc '' nếu không có / không hợp lệ. */
export function readSort(scope, value) {
  const key = String(value ?? '');
  return (SORT_OPTIONS[scope] || []).some(([k]) => k === key) ? key : '';
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const time = (v) => (v ? new Date(v).getTime() : 0);
const byId = (a, b) => Number(b.ProductID) - Number(a.ProductID);

// Sản phẩm chưa có phân loại (không có giá) luôn nằm cuối khi sắp theo giá.
function byPrice(direction) {
  return (a, b) => {
    const pa = num(a.MinPrice);
    const pb = num(b.MinPrice);
    if (pa === null || pb === null) return (pa === null) - (pb === null) || byId(a, b);
    return (pa - pb) * direction || byId(a, b);
  };
}

const COMPARATORS = {
  price_asc: byPrice(1),
  price_desc: byPrice(-1),
  newest: (a, b) => time(b.PostedDate) - time(a.PostedDate) || byId(a, b),
  oldest: (a, b) => time(a.PostedDate) - time(b.PostedDate) || byId(b, a),
  stock_asc: (a, b) => (num(a.TotalStock) ?? 0) - (num(b.TotalStock) ?? 0) || byId(a, b),
  stock_desc: (a, b) => (num(b.TotalStock) ?? 0) - (num(a.TotalStock) ?? 0) || byId(a, b),
  shop: (a, b) =>
    String(a.ShopName).localeCompare(String(b.ShopName), 'vi') ||
    String(a.ProductName).localeCompare(String(b.ProductName), 'vi'),
  status: (a, b) =>
    PRODUCT_STATUSES.indexOf(a.ProductStatus) - PRODUCT_STATUSES.indexOf(b.ProductStatus) || byId(a, b)
};

export function sortProducts(rows, key) {
  const compare = COMPARATORS[key];
  return compare ? [...rows].sort(compare) : rows;
}
