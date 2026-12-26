// Chunk B3 checks: the distributor's own demand
const B='http://localhost:8787/api';let fails=0,n=0;
const call=async(m,p,body,t)=>{const r=await fetch(B+p,{method:m,headers:{'Content-Type':'application/json',...(t?{Authorization:'Bearer '+t}:{})},body:body?JSON.stringify(body):undefined});return {s:r.status,d:await r.json()}};
const ok=(name,c,x)=>{n++;if(!c){fails++;console.log('FAIL',name,JSON.stringify(x))}};
const login=async(m,p)=>(await call('POST','/auth/login',{mobile:m,password:p})).d.token;
const settle=async(m,tmp,nw)=>{const t=await login(m,tmp);await call('POST','/auth/change-password',{old_password:tmp,new_password:nw},t);return login(m,nw)};
await call('POST','/setup',{setup_key:'k',name:'Admin',mobile:'9000000001',password:'admin123'});const A=await login('9000000001','admin123');
await call('POST','/routes',{name:'R'},A);await call('POST','/cities',{name:'C',route_id:1},A);for(const [x,t] of [['Distributor','distributor'],['Retailer','retailer']])await call('POST','/price-lists',{name:x,type:t,active:1},A);
const g=(await call('POST','/groups',{name:'Milk'},A)).d.id,rates=[{price_list_id:1,rate_paise:5000},{price_list_id:2,rate_paise:5200}];
const m1=(await call('POST','/products',{name:'Milk 1 Ltr',base_unit:'nos',group_id:g,active:true,units:[{unit_name:'crate',factor:12}],rates},A)).d.id;
const hidden=(await call('POST','/products',{name:'Only Institutions',base_unit:'nos',group_id:g,active:true,units:[],rates,visible_types:['institution']},A)).d.id;
const DID=(await call('POST','/distributors',{name:'Sharma',city_id:1,mobile:'9111111111',price_list_id:1,password:'tmp12345',am_cutoff:'23:59',pm_cutoff:'23:59'},A)).d.id;const D=await settle('9111111111','tmp12345','dist1234');
let r=await call('GET','/d/own-products',null,D);ok('own product list: company rate, hidden item absent',r.d.find(p=>p.name=='Milk 1 Ltr').rate_paise==5000&&!r.d.some(p=>p.name=='Only Institutions'),r.d.map(p=>[p.name,p.rate_paise]));
r=await call('POST','/d/own-demands',{session:'AM',items:[{product_id:hidden,unit:'nos',qty:1}]},D);ok('hidden item refused',r.s==400,r);
r=await call('POST','/d/own-demands',{session:'AM',items:[{product_id:m1,unit:'crate',qty:2}]},D);ok('own demand: 2 crates = 24 nos at 50',r.s==200&&r.d.total_paise==120000,r);const o1=r.d.id;
r=await call('POST','/d/own-demands',{session:'AM',date:'2020-01-01',items:[{product_id:m1,unit:'nos',qty:1}]},D);ok('old date refused',r.s==400,r);
r=await call('GET','/d/own-demands?session=AM',null,D);ok('listed (AM only)',r.d.length==1&&r.d[0].items[0].qty_base==24,r.d);r=await call('GET','/d/own-demands?session=PM',null,D);ok('PM list is empty',r.d.length==0,r.d);
r=await call('POST','/d/own-demands',{session:'AM',items:[{product_id:m1,unit:'nos',qty:6}]},D);const o2=r.d.id;r=await call('DELETE','/d/own-demands/'+o2,null,D);ok('unsent own demand can be removed',r.s==200,r);
const rid=(await call('POST','/d/retailers',{shop_name:'Gupta',mobile:'9222222221',password:'tmp12345'},D)).d.id;const dm=(await call('POST',`/d/retailers/${rid}/demands`,{session:'AM',items:[{product_id:m1,unit:'nos',qty:10}]},D)).d.id;await call('POST',`/d/demands/${dm}/approve`,{items:[{product_id:m1,unit:'nos',qty:10}]},D);
r=await call('GET','/d/company-orders/preview?session=AM',null,D);ok('preview adds retailer demand (10) and own demand (24)',r.d.items[0].qty_base==34&&r.d.own.length==1&&r.d.demands.length==1&&r.d.total_paise==34*5000,r.d);
r=await call('POST','/d/company-orders',{session:'AM'},D);ok('one order carries both',r.s==200&&r.d.total_paise==170000,r);const O=r.d.id;
r=await call('GET','/d/own-demands?session=AM',null,D);ok('own demand leaves the pending list once sent',r.d.length==0,r.d);r=await call('DELETE','/d/own-demands/'+o1,null,D);ok('sent own demand cannot be removed',r.s==400,r);
r=await call('GET','/c/orders',null,A);ok('company sees the order with 34 nos',r.d[0].items[0].qty_base==34,r.d[0].items);
// only own demand, no retailer demand
await call('POST','/d/own-demands',{session:'PM',items:[{product_id:m1,unit:'nos',qty:12}]},D);r=await call('POST','/d/company-orders',{session:'PM'},D);ok('an order with only own demand works',r.s==200&&r.d.total_paise==60000,r);
r=await call('POST','/d/company-orders',{session:'PM'},D);ok('nothing left to send',r.s==400,r);
const rt=await settle('9222222221','tmp12345','ret12345');r=await call('GET','/d/own-products',null,rt);ok('retailers cannot use the distributor own-demand API',r.s==403,r);
console.log(fails?`${fails} FAILED of ${n}`:`ALL ${n} PASSED`);
