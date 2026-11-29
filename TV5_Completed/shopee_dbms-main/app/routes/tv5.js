import { databaseError } from '../helpers.js';

const MAX_INT = 2147483647;
export function parseTv5Int(value, min = 1) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= min && n <= MAX_INT ? n : null;
}
export function isTv5Date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1000-01-01') return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
const text = (value) => typeof value === 'string' ? value.slice(0, 32) : '';

export function createTv5Handler(repo, scope) {
  if (!['seller', 'admin'].includes(scope)) throw new Error('Invalid scope');
  return async (req, res) => {
    const q = req.query;
    const model = { scope, title: 'Doanh thu & kế hoạch nhập hàng', basePath: `/${scope}/ke-hoach`,
      formatTv5, shops: [], shop: null, products: [], revenue: null, restock: null, error: null,
      form: { shopId: text(q.shopId), from: text(q.from), to: text(q.to), productId: text(q.productId), target: text(q.target ?? '20') } };
    let status = 200;
    const fail = (message, code = 400) => { model.error = message; status = code; };
    try {
      if (scope === 'seller') {
        model.shop = res.locals.shop; // seller router đã kiểm tra shop và role
        if (!model.shop) return res.redirect('/seller/cua-hang');
        model.form.shopId = String(model.shop.ShopID);
      } else {
        model.shops = await repo.listShops();
        if (q.shopId !== undefined && q.shopId !== '') {
          const id = parseTv5Int(q.shopId);
          model.shop = model.shops.find(s => Number(s.ShopID) === id) || null;
          if (!model.shop) fail('Cửa hàng không hợp lệ hoặc không tồn tại.');
        }
      }
      if (model.shop) model.products = await repo.listProducts(model.shop.ShopID);
      if (!model.error && q.action !== undefined) {
        if (!['revenue', 'restock'].includes(q.action)) fail('Chức năng không hợp lệ.');
        else if (!model.shop) fail('Vui lòng chọn cửa hàng.');
        else if (q.action === 'revenue') {
          if (!isTv5Date(q.from) || !isTv5Date(q.to)) fail('Vui lòng nhập hai ngày hợp lệ.');
          else if (q.from > q.to) fail('Từ ngày không được sau đến ngày.');
          else model.revenue = await repo.revenue(model.shop.ShopID, q.from, q.to);
        } else {
          const id = parseTv5Int(q.productId);
          const target = parseTv5Int(q.target, 0);
          const product = model.products.find(p => Number(p.ProductID) === id);
          if (!product) fail('Sản phẩm không tồn tại hoặc không thuộc cửa hàng đã chọn.');
          else if (target === null) fail('Mức tồn mục tiêu phải là số nguyên từ 0 đến 2.147.483.647.');
          else {
            const result = await repo.restock(model.shop.ShopID, id, target);
            if (!result) fail('Sản phẩm không còn thuộc cửa hàng đã chọn.');
            else model.restock = { ...result, product, target };
          }
        }
      }
    } catch (e) {
      fail(databaseError(e), e?.sqlState === '45000' ? 400 : 500);
    }
    return res.status(status).render('tv5', model);
  };
}

// Giữ nguyên độ chính xác DECIMAL/BIGINT mà MySQL trả về, không ép Number.
export function formatTv5(value) {
  const [whole, fraction] = String(value).split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (fraction && /[1-9]/.test(fraction) ? ',' + fraction : '');
}
