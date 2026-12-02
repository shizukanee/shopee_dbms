import test from 'node:test';
import assert from 'node:assert/strict';
import { createTv5Handler, isTv5Date, parseTv5Int, formatTv5 } from '../routes/tv5.js';
import { createTv5Repository } from '../tv5Repository.js';
import { registerViewHelpers } from '../helpers.js';
import ejs from 'ejs';
import { fileURLToPath } from 'node:url';
const shop = { ShopID: 2, ShopName: 'Khang Tech', ShopStatus: 'ACTIVE' };
const other = { ShopID: 1, ShopName: 'Lan Fashion', ShopStatus: 'ACTIVE' };
const products = [{ ProductID: 3, ProductName: 'Tai nghe <X10>', ProductStatus: 'ACTIVE' }];
const views = fileURLToPath(new URL('../views/tv5.ejs', import.meta.url));
function setup(scope='seller', custom={}) {
  const calls=[];
  const repo={
    listShops: async()=>[shop,other],
    listProducts: async(id)=>{calls.push(['list',id]);return id===2?products:[];},
    revenue: async(...args)=>{calls.push(['revenue',...args]);return '504000.00';},
    restock: async(...args)=>{calls.push(['restock',...args]);return {total:'25',variants:[{VariantID:1,Color:'Đen',Size:null,StockQuantity:30,RequiredQuantity:10},{VariantID:2,Color:'Trắng',Size:null,StockQuantity:25,RequiredQuantity:15}]};}, ...custom
  };
  return { calls, async run(query, givenShop=shop) {
    const res={locals:{shop:givenShop},code:0, status(code){this.code=code;return this;},render(view,model){this.view=view;this.model=model;return this;},redirect(to){this.redirectTo=to;return this;}};
    await createTv5Handler(repo,scope)({query},res);return res;
  }};
}
const dates={action:'revenue',from:'2026-10-01',to:'2026-11-30'};
const stock={action:'restock',productId:'3',target:'40'};
for (const [s,expected] of [['2024-02-29',true],['2026-02-29',false],['2026-02-30',false],['2026-13-01',false],['0999-01-01',false],['9999-12-31',true],['2026-1-01',false],[['2026-01-01'],false]]) test('date '+JSON.stringify(s),()=>assert.equal(isTv5Date(s),expected));
for (const [s,expected] of [['0',0],['2147483647',2147483647],['2147483648',null],['1.5',null],['-1',null],['1e2',null],['',null],[['3'],null]]) test('int '+JSON.stringify(s),()=>assert.equal(parseTv5Int(s,0),expected));
test('seller cannot override shop in URL',async()=>{const s=setup();const r=await s.run({...dates,shopId:'1'});assert.equal(r.code,200);assert.equal(r.model.revenue,'504000.00');assert.deepEqual(s.calls.at(-1),['revenue',2,dates.from,dates.to]);});
test('seller without shop redirects',async()=>assert.equal((await setup().run({},null)).redirectTo,'/seller/cua-hang'));
test('admin chooses selected shop',async()=>{const s=setup('admin');const r=await s.run({...dates,shopId:'1'});assert.equal(r.code,200);assert.equal(s.calls.at(-1)[1],1);});
test('admin must choose shop',async()=>assert.equal((await setup('admin').run(dates)).code,400));
test('admin initial view allowed',async()=>assert.equal((await setup('admin').run({})).code,200));
test('unknown admin shop blocked',async()=>assert.equal((await setup('admin').run({...dates,shopId:'99'})).code,400));
test('wrong date order does not query revenue',async()=>{const s=setup();assert.equal((await s.run({...dates,from:'2026-12-01'})).code,400);assert.equal(s.calls.length,1);});
test('bad date blocked',async()=>assert.equal((await setup().run({...dates,from:'2026-02-30'})).code,400));
test('restock calls repository with selected product and target',async()=>{const s=setup();const r=await s.run(stock);assert.equal(r.code,200);assert.equal(r.model.restock.total,'25');assert.deepEqual(s.calls.at(-1),['restock',2,3,40]);});
test('seller cannot query another shop product',async()=>{const s=setup();assert.equal((await s.run({...stock,productId:'1'})).code,400);assert.equal(s.calls.length,1);});
test('admin cannot mix shop and product',async()=>assert.equal((await setup('admin').run({...stock,shopId:'1'})).code,400));
test('zero target valid',async()=>assert.equal((await setup().run({...stock,target:'0'})).code,200));
test('negative target invalid',async()=>assert.equal((await setup().run({...stock,target:'-1'})).code,400));
test('duplicate query rejected',async()=>assert.equal((await setup().run({...stock,productId:['3','4']})).code,400));
test('unknown action blocked',async()=>assert.equal((await setup().run({action:'hack'})).code,400));
test('SQL error rendered with 400 for SIGNAL',async()=>{const r=await setup('seller',{revenue:async()=>{throw {sqlState:'45000',sqlMessage:'SQL validation'};}}).run(dates);assert.equal(r.code,400);assert.equal(r.model.error,'SQL validation');});
test('unexpected database error status 500',async()=>assert.equal((await setup('seller',{revenue:async()=>{throw Error('offline');}}).run(dates)).code,500));
test('exact numeric formatting',()=>{assert.equal(formatTv5('9007199254740993.50'),'9.007.199.254.740.993,50');assert.equal(formatTv5('0.00'),'0');});
test('repository revenue uses parameterized stored function',async()=>{let got;const r=createTv5Repository({execute:async(...a)=>{got=a;return [[{Revenue:'504000.00'}]];}});assert.equal(await r.revenue(2,dates.from,dates.to),'504000.00');assert.match(got[0],/fn_doanh_thu_shop\(\?, \?, \?\)/);assert.deepEqual(got[1],[2,dates.from,dates.to]);});
function fakeConn(allowed=true,throwOnTotal=false){const log=[];const conn={query:async(sql)=>log.push(sql),execute:async(sql,args)=>{log.push([sql,args]);if(sql.includes('SELECT ProductID'))return [allowed?[{ProductID:3}]:[]];if(sql.includes('fn_so_luong_can_nhap')){if(throwOnTotal)throw Error('database error');return [[{RequiredQuantity:'25'}]];}return [[{VariantID:1}]];},rollback:async()=>log.push('rollback'),release:()=>log.push('release')};return {log,repo:createTv5Repository({getConnection:async()=>conn})};}
test('repository restock uses read-only transaction, stored function and variant detail',async()=>{const f=fakeConn();assert.equal((await f.repo.restock(2,3,40)).total,'25');assert.match(f.log[1],/READ ONLY/);assert.deepEqual(f.log[2][1],[3,2]);assert.match(f.log[3][0],/fn_so_luong_can_nhap/);assert.deepEqual(f.log[3][1],[3,40]);assert.deepEqual(f.log.slice(-2),['rollback','release']);});
test('repository denies ownership and releases connection',async()=>{const f=fakeConn(false);assert.equal(await f.repo.restock(2,3,40),null);assert.equal(f.log.length,5);assert.deepEqual(f.log.slice(-2),['rollback','release']);});
test('repository releases connection even on error',async()=>{const f=fakeConn(true,true);await assert.rejects(f.repo.restock(2,3,40));assert.deepEqual(f.log.slice(-2),['rollback','release']);});
async function render(model){const app={locals:{}};registerViewHelpers(app);return ejs.renderFile(views,{...app.locals,channel:model.scope,nav:[],user:null,...model});}
test('EJS renders seller revenue result and date controls',async()=>{const html=await render((await setup().run(dates)).model);assert.match(html,/504\.000 ₫/);assert.match(html,/name="from"/);assert.doesNotMatch(html,/id="shopId"/);});
test('EJS renders restock breakdown and escapes names',async()=>{const html=await render((await setup().run(stock)).model);assert.match(html,/25 sản phẩm/);assert.match(html,/Chi tiết theo phân loại/);assert.match(html,/Tai nghe &lt;X10&gt;/);assert.doesNotMatch(html,/Tai nghe <X10>/);});
test('EJS renders admin shop selector',async()=>{const html=await render((await setup('admin').run({})).model);assert.match(html,/id="shopId"/);assert.doesNotMatch(html,/name="action" value="revenue"/);});
test('EJS renders input validation error',async()=>{const html=await render((await setup().run({...stock,target:'-1'})).model);assert.match(html,/Mức tồn mục tiêu phải là số nguyên/);});
test('EJS renders no-variant warning and zero',async()=>{const html=await render((await setup('seller',{restock:async()=>({total:'0',variants:[]})}).run(stock)).model);assert.match(html,/0 sản phẩm/);assert.match(html,/chưa có phân loại/);});
