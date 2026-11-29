import { Router } from 'express';
import { listShops, listLeafCategories, searchProducts } from '../productRepository.js';
import {
  getProductForBuyer,
  addToCart,
  listCart,
  countCart,
  updateCartItem,
  removeCartItem,
  listAddresses,
  addAddress,
  setDefaultAddress,
  buildCheckout,
  placeOrders,
  listOrders,
  countOrdersByStatus,
  cancelOrder,
  completeOrder,
  parseItemKeys,
  PAYMENT_METHOD_LABEL,
  ORDER_STATUSES
} from '../orderRepository.js';
import { databaseError, optionalInt, parseId, queryMessage, withMessage } from '../helpers.js';
import { SORT_OPTIONS, readSort, sortProducts } from '../sorting.js';

/**
 * KÊNH NGƯỜI MUA
 * - Tìm sản phẩm: sp_tv4_tim_kiem_san_pham (TV4 · 2.3)
 * - Xem sản phẩm, giỏ hàng, địa chỉ, đặt hàng, theo dõi / hủy / nhận đơn.
 *   Giá, tồn kho, voucher, tổng tiền do trigger TV1/TV2 xử lý.
 */
const VISIBLE_SHOP = ['ACTIVE', 'WARNED'];
const router = Router();

// Số dòng trong giỏ hiển thị trên menu.
router.use(async (req, res, next) => {
  res.locals.cartCount = await countCart(req.session.user.id);
  next();
});

const buyerId = (req) => req.session.user.id;

// ------------------------------- Tìm sản phẩm -------------------------------
router.get('/', async (req, res) => {
  const filters = {
    keyword: String(req.query.keyword ?? '').trim().slice(0, 200),
    shopId: optionalInt(req.query.shopId),
    categoryId: optionalInt(req.query.categoryId),
    status: 'ACTIVE'
  };
  const sort = readSort('buyer', req.query.sort);

  const [allShops, categories] = await Promise.all([listShops(), listLeafCategories()]);
  const shops = allShops.filter((s) => VISIBLE_SHOP.includes(s.ShopStatus));

  let rows = [];
  let error = queryMessage(req.query.err);
  if (Number.isNaN(filters.shopId) || Number.isNaN(filters.categoryId)) {
    error = 'Bộ lọc không hợp lệ.';
  } else {
    try {
      rows = sortProducts(
        (await searchProducts(filters)).filter((p) => VISIBLE_SHOP.includes(p.ShopStatus)),
        sort
      );
    } catch (e) {
      error = databaseError(e);
    }
  }

  res.render('search', {
    scope: 'buyer',
    basePath: '/buyer',
    title: 'Tìm sản phẩm',
    subtitle: 'Sản phẩm đang bán trên sàn. Bấm vào tên sản phẩm để chọn phân loại và thêm vào giỏ.',
    filters,
    sort,
    sortOptions: SORT_OPTIONS.buyer,
    rows,
    shops,
    categories,
    error,
    success: queryMessage(req.query.ok)
  });
});

// ------------------------------- Chi tiết sản phẩm -------------------------------
router.get('/san-pham/:id', async (req, res) => {
  const productId = parseId(req.params.id);
  const product = productId ? await getProductForBuyer(productId) : null;
  if (!product) {
    return res.status(404).render('error', {
      title: 'Không tìm thấy sản phẩm',
      message: 'Sản phẩm không tồn tại hoặc đã ngừng bán.'
    });
  }
  res.render('buyer/product', {
    product,
    ownShop: Number(product.SellerID) === Number(buyerId(req)),
    error: queryMessage(req.query.err),
    success: queryMessage(req.query.ok)
  });
});

// ------------------------------- Giỏ hàng -------------------------------
router.post('/gio-hang/them', async (req, res) => {
  const productId = parseId(req.body.ProductID);
  const variantId = parseId(req.body.VariantID);
  const quantity = Number(req.body.Quantity);
  const back = `/buyer/san-pham/${productId || ''}`;
  if (!productId) return res.redirect(withMessage('/buyer', 'err', 'Sản phẩm không hợp lệ.'));
  if (!variantId) return res.redirect(withMessage(back, 'err', 'Vui lòng chọn phân loại.'));

  try {
    await addToCart(buyerId(req), productId, variantId, quantity);
  } catch (error) {
    return res.redirect(withMessage(back, 'err', databaseError(error)));
  }
  if (req.body.action === 'buy') {
    return res.redirect(`/buyer/thanh-toan?sel=${productId}-${variantId}`);
  }
  res.redirect(withMessage(back, 'ok', 'Đã thêm vào giỏ hàng.'));
});

router.get('/gio-hang', async (req, res) => {
  res.render('buyer/cart', {
    items: await listCart(buyerId(req)),
    error: queryMessage(req.query.err),
    success: queryMessage(req.query.ok)
  });
});

router.post('/gio-hang/cap-nhat', async (req, res) => {
  const [productId, variantId] = String(req.body.key ?? '').split('-').map(Number);
  try {
    if (req.body.action === 'remove') {
      await removeCartItem(buyerId(req), productId, variantId);
    } else {
      await updateCartItem(buyerId(req), productId, variantId, Number(req.body.Quantity));
    }
    res.redirect('/buyer/gio-hang');
  } catch (error) {
    res.redirect(withMessage('/buyer/gio-hang', 'err', databaseError(error)));
  }
});

// ------------------------------- Thanh toán -------------------------------
function readVoucherCodes(body) {
  const codes = {};
  for (const [k, v] of Object.entries(body)) {
    const m = k.match(/^voucher_(\d+)$/);
    if (m) codes[m[1]] = String(v).slice(0, 30);
  }
  return codes;
}

async function renderCheckout(req, res, { keys, form, error = null, status = 200 }) {
  const [groups, addresses] = await Promise.all([
    buildCheckout(buyerId(req), keys, form.vouchers),
    listAddresses(buyerId(req))
  ]);
  if (groups.length === 0) {
    return res.redirect(withMessage('/buyer/gio-hang', 'err', 'Hãy chọn ít nhất một sản phẩm để mua.'));
  }
  if (!form.AddressID && addresses.length) form.AddressID = addresses[0].AddressID;
  res.status(status).render('buyer/checkout', {
    keys,
    groups,
    addresses,
    form,
    methods: PAYMENT_METHOD_LABEL,
    grandTotal: groups.reduce((s, g) => s + g.total, 0),
    error
  });
}

router.get('/thanh-toan', (req, res) =>
  renderCheckout(req, res, {
    keys: parseItemKeys(req.query.sel),
    form: { AddressID: null, Method: 'COD', Note: '', vouchers: {} }
  })
);

router.post('/thanh-toan', async (req, res) => {
  const keys = parseItemKeys(req.body.sel);
  const form = {
    AddressID: parseId(req.body.AddressID),
    Method: String(req.body.Method ?? ''),
    Note: String(req.body.Note ?? '').trim().slice(0, 500),
    vouchers: readVoucherCodes(req.body)
  };

  if (req.body.action !== 'place') {
    return renderCheckout(req, res, { keys, form }); // "Áp dụng mã" → tính lại
  }

  try {
    const ids = await placeOrders(buyerId(req), {
      keys,
      addressId: form.AddressID,
      method: form.Method,
      voucherCodes: form.vouchers,
      note: form.Note
    });
    res.redirect(withMessage('/buyer/don-mua', 'ok',
      `Đặt hàng thành công: ${ids.map((id) => '#' + id).join(', ')}.`));
  } catch (error) {
    await renderCheckout(req, res, { keys, form, error: databaseError(error), status: 400 });
  }
});

// ------------------------------- Đơn mua -------------------------------
router.get('/don-mua', async (req, res) => {
  const status = ORDER_STATUSES.includes(req.query.status) ? req.query.status : null;
  const [orders, counts] = await Promise.all([
    listOrders({ buyerId: buyerId(req), status }),
    countOrdersByStatus({ buyerId: buyerId(req) })
  ]);
  res.render('orders', {
    scope: 'buyer',
    basePath: '/buyer/don-mua',
    status,
    orders,
    counts,
    error: queryMessage(req.query.err),
    success: queryMessage(req.query.ok)
  });
});

for (const [action, fn, verb] of [
  ['huy', (req, id) => cancelOrder({ buyerId: buyerId(req) }, id), 'Đã hủy'],
  ['da-nhan', (req, id) => completeOrder(buyerId(req), id), 'Đã xác nhận nhận hàng cho']
]) {
  router.post(`/don-mua/:id/${action}`, async (req, res) => {
    const id = parseId(req.params.id);
    const back = typeof req.body.back === 'string' && req.body.back.startsWith('/buyer/don-mua')
      ? req.body.back : '/buyer/don-mua';
    try {
      if (!id) throw new Error('Mã đơn hàng không hợp lệ.');
      await fn(req, id);
      res.redirect(withMessage(back, 'ok', `${verb} đơn hàng #${id}.`));
    } catch (error) {
      res.redirect(withMessage(back, 'err', databaseError(error)));
    }
  });
}

// ------------------------------- Địa chỉ -------------------------------
const PHONE_RE = /^0[0-9]{9}$/;

function safeBack(value) {
  return typeof value === 'string' && value.startsWith('/buyer/') && !value.startsWith('//') ? value : '';
}

router.get('/dia-chi', async (req, res) => {
  res.render('buyer/addresses', {
    addresses: await listAddresses(buyerId(req)),
    form: { RecipientName: req.session.user.name, Phone: '', DetailAddress: '', Ward: '', Province: '', IsDefault: false },
    fieldErrors: {},
    back: safeBack(req.query.back),
    error: queryMessage(req.query.err),
    success: queryMessage(req.query.ok)
  });
});

router.post('/dia-chi', async (req, res) => {
  const form = {
    RecipientName: String(req.body.RecipientName ?? '').trim(),
    Phone: String(req.body.Phone ?? '').trim(),
    DetailAddress: String(req.body.DetailAddress ?? '').trim(),
    Ward: String(req.body.Ward ?? '').trim(),
    Province: String(req.body.Province ?? '').trim(),
    IsDefault: req.body.IsDefault === 'on'
  };
  const back = safeBack(req.body.back);
  const fieldErrors = {};
  if (!form.RecipientName || form.RecipientName.length > 100) fieldErrors.RecipientName = 'Nhập tên người nhận (tối đa 100 ký tự).';
  if (!PHONE_RE.test(form.Phone)) fieldErrors.Phone = 'Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.';
  if (!form.DetailAddress || form.DetailAddress.length > 255) fieldErrors.DetailAddress = 'Nhập số nhà, tên đường (tối đa 255 ký tự).';
  if (!form.Ward || form.Ward.length > 100) fieldErrors.Ward = 'Nhập phường/xã.';
  if (!form.Province || form.Province.length > 100) fieldErrors.Province = 'Nhập tỉnh/thành phố.';

  const fail = async (error) =>
    res.status(400).render('buyer/addresses', {
      addresses: await listAddresses(buyerId(req)), form, fieldErrors, back, error, success: null
    });

  if (Object.keys(fieldErrors).length) return fail('Vui lòng sửa các ô được đánh dấu đỏ.');
  try {
    await addAddress(buyerId(req), form);
  } catch (error) {
    return fail(databaseError(error));
  }
  res.redirect(back || withMessage('/buyer/dia-chi', 'ok', 'Đã thêm địa chỉ.'));
});

router.post('/dia-chi/:id/mac-dinh', async (req, res) => {
  try {
    await setDefaultAddress(buyerId(req), parseId(req.params.id));
    res.redirect(withMessage('/buyer/dia-chi', 'ok', 'Đã đổi địa chỉ mặc định.'));
  } catch (error) {
    res.redirect(withMessage('/buyer/dia-chi', 'err', databaseError(error)));
  }
});

export default router;
