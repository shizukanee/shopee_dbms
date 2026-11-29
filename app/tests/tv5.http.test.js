// Chạy app thật bằng npm start, đã seed-demo; test GET/read-only trừ login session.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'dotenv/config';
const base=process.env.TV5_TEST_URL || `http://localhost:${process.env.PORT||3000}`;
async function login(email){
  const response=await fetch(base+'/login',{method:'POST',redirect:'manual',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({login:email,password:'123456'})});
  assert.equal(response.status,302,`Login ${email}`);
  const cookie=response.headers.get('set-cookie'); assert.ok(cookie); return cookie.split(';')[0];
}
async function get(path,cookie){const r=await fetch(base+path,{redirect:'manual',headers:cookie?{Cookie:cookie}:{}});return {status:r.status,location:r.headers.get('location'),html:await r.text()};}
const dates='action=revenue&from=2026-10-01&to=2026-11-30';
test('unauthenticated seller report redirects to login',async()=>{const r=await get('/seller/ke-hoach');assert.equal(r.status,302);assert.match(r.location,/^\/login/);});
test('seller reports + TV3/TV4 routes',async()=>{
  const c=await login('khang.hoang@gmail.com');
  for(const p of ['/seller','/seller/tim-kiem','/seller/thong-ke','/seller/cua-hang'])assert.equal((await get(p,c)).status,200,p);
  const r=await get('/seller/ke-hoach?'+dates+'&shopId=1',c); assert.equal(r.status,200); assert.match(r.html,/504\.000 ₫/);
  const s=await get('/seller/ke-hoach?action=restock&productId=3&target=40',c); assert.equal(s.status,200); assert.match(s.html,/25 sản phẩm/);
  assert.equal((await get('/seller/ke-hoach?action=restock&productId=1&target=45',c)).status,400);
  assert.equal((await get('/seller/ke-hoach?action=restock&productId=3&target=-1',c)).status,400);
  assert.equal((await get('/admin/ke-hoach',c)).status,403);
});
test('admin selected shop and TV4 routes',async()=>{
  const c=await login('son.phan@shopee-admin.vn');
  for(const p of ['/admin','/admin/thong-ke','/admin/nguoi-ban'])assert.equal((await get(p,c)).status,200,p);
  const r=await get('/admin/ke-hoach?shopId=1&'+dates,c);assert.equal(r.status,200);assert.match(r.html,/646\.000 ₫/);
  const s=await get('/admin/ke-hoach?shopId=1&action=restock&productId=1&target=45',c);assert.equal(s.status,200);assert.match(s.html,/50 sản phẩm/);
  assert.equal((await get('/admin/ke-hoach?shopId=2&action=restock&productId=1&target=45',c)).status,400);
});
test('buyer retains search but cannot open TV5',async()=>{const c=await login('an.nguyen@gmail.com');assert.equal((await get('/buyer',c)).status,200);assert.equal((await get('/seller/ke-hoach',c)).status,403);assert.equal((await get('/admin/ke-hoach',c)).status,403);});
