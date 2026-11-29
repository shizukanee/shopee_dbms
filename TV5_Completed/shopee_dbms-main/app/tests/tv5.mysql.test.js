// Chỉ chạy trên database demo TV1–TV5 mới nạp; không ghi dữ liệu.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../db.js';
import { createTv5Repository } from '../tv5Repository.js';
const repo = createTv5Repository(pool);
after(async () => pool.end());
const from='2026-10-01', to='2026-11-30';
for (const [shop, expected] of [[1,646000],[2,504000],[3,358000],[4,800000],[5,0]]) {
  test(`sample shop ${shop}: ${expected}`, async () => assert.equal(Number(await repo.revenue(shop,from,to)),expected));
}
test('same day includes full day and historical unit price',async()=>assert.equal(Number(await repo.revenue(2,'2026-10-12','2026-10-12')),504000));
test('no completed orders in selected range',async()=>assert.equal(Number(await repo.revenue(2,'2026-11-01','2026-11-30')),0));
test('empty range result is 0',async()=>assert.equal(Number(await repo.revenue(1,'2020-01-01','2020-01-31')),0));
for (const [shop,id,target,expected] of [[1,1,45,50],[2,3,40,25],[1,1,0,0],[4,7,20,22]]) {
  test(`sample restock product ${id} target ${target}`,async()=>{
    const result=await repo.restock(shop,id,target);
    assert.equal(BigInt(result.total),BigInt(expected));
    assert.equal(result.variants.reduce((n,v)=>n+BigInt(v.RequiredQuantity),0n),BigInt(expected));
  });
}
test('repo checks product ownership in database',async()=>assert.equal(await repo.restock(2,1,45),null));
for (const [fn,args] of [
  ['revenue',[null,from,to]],['revenue',[0,from,to]],['revenue',[2147483647,from,to]],['revenue',[1,null,to]],['revenue',[1,from,null]],['revenue',[1,to,from]],
  ['restock',[1,-1]],['restock',[1,null]],['restock',[null,45]],['restock',[0,45]],['restock',[2147483647,45]]
]) {
  test(`SQL SIGNAL ${fn} ${JSON.stringify(args)}`,async()=>{
    const sql=fn==='revenue'?'SELECT fn_tv5_doanh_thu_shop(?,?,?)':'SELECT fn_tv5_so_luong_can_nhap(?,?)';
    await assert.rejects(pool.execute(sql,args), e=>e.sqlState==='45000');
  });
}
test('revenue matches independent calculation from TV2 TotalAmount minus shipping',async()=>{
  const [rows]=await pool.execute(`SELECT s.ShopID, COALESCE(SUM(o.TotalAmount-o.ShippingFeeAtOrder),0) AS expected
    FROM SHOP s LEFT JOIN \`ORDER\` o ON o.ShopID=s.ShopID AND o.OrderStatus='COMPLETED'
    AND DATE(o.OrderDate) BETWEEN ? AND ? GROUP BY s.ShopID`,[from,to]);
  for(const row of rows)assert.equal(Number(await repo.revenue(row.ShopID,from,to)),Number(row.expected));
});
