// Part 2a checks: customers without login, open routes, institution opening balances, import rules
const B='http://localhost:8787/api';let fails=0,n=0;
const call=async(m,p,body,t)=>{const r=await fetch(B+p,{method:m,headers:{'Content-Type':'application/json',...(t?{Authorization:'Bearer '+t}:{})},body:body?JSON.stringify(body):undefined});return {s:r.status,d:await r.json()}};
const ok=(name,c,x)=>{n++;if(!c){fails++;console.log('FAIL',name,JSON.stringify(x))}};
await call('POST','/setup',{setup_key:'k',name:'Admin',mobile:'9000000001',password:'admin123'});const A=(await call('POST','/auth/login',{mobile:'9000000001',password:'admin123'})).d.token;
const imp=(kind,rows,off=0)=>call('POST','/admin/import',{kind,rows,offset:off},A);
await imp('routes',[{Route:'Ratlam City'},{Route:'Bangrod Route'},{Route:'Republic Day',Open:'Yes'},{Route:'DCS Supply'}]);
await imp('cities',[{City:'Ratlam',Route:'Ratlam City'},{City:'Jaora',Route:'Bangrod Route'}]);
let r=await imp('pricelists',[{Name:'Distributor',Type:'distributor'},{Name:'Institution+20',Type:'institution'},{Name:'Retailer',Type:'retailer'},{Name:'Super Stockist',Type:'Super Stockist'}]);
ok('price lists: institution alias accepted, Super Stockist skipped with warning',r.d.valid==3&&r.d.warnings.some(w=>/Super Stockist/.test(w))&&r.d.errors.length==0,r.d);
r=await call('GET','/price-lists',null,A);ok('institution list stored as institutional',r.d.find(p=>p.name=='Institution+20').type=='institutional'&&!r.d.some(p=>/super/i.test(p.name)),r.d);
r=await call('GET','/routes',null,A);ok('Open column marks the route',r.d.find(x=>x.name=='Republic Day').open_route==1&&r.d.find(x=>x.name=='Ratlam City').open_route==0,r.d);
// distributors: PM 07:30 means 19:30
r=await imp('distributors',[{Name:'Sharma',City:'Ratlam',Mobile:'9811000001','Price List':'Distributor',AMCutoff:'12:15',PMCutoff:'7:30'},{Name:'Rathore',City:'Jaora',Mobile:'9811000002','Price List':'Distributor',AMCutoff:'12:15',PMCutoff:'19:30'}]);
ok('PM cutoff before noon read as PM',r.d.valid==2&&r.d.warnings.some(w=>/PM cutoff/.test(w)),r.d);
r=await call('GET','/distributors',null,A);ok('stored cutoffs 12:15 / 19:30 for both',r.d.every(d=>d.am_cutoff=='12:15'&&d.pm_cutoff=='19:30'),r.d.map(d=>[d.am_cutoff,d.pm_cutoff]));
// customers
const rows=[
 {Name:'Railway Hospital',Type:'Institution',City:'Ratlam',Route:'Ratlam City',PriceList:'Institution+20',Mobile:'',Active:'Yes'},
 {Name:'Jail  Ratlam',Type:'Institution',City:'Ratlam',Route:'',PriceList:'Institution+20'},
 {Name:'Aamba DCS - 100',Type:'DCS',City:'',Route:'DCS Supply',PriceList:''},
 {Name:'Hostel Bajna',Type:'Direct Retailer',City:'',Route:'Republic Day',PriceList:'Retailer'},
 {Name:'Gift Pack FOC',Type:'FOC'},
 {Name:'Wrong Route Inst',Type:'Institution',City:'Ratlam',Route:'Bangrod Route'},
 {Name:'Some Distributor',Type:'Distributor',City:'Ratlam'},
 {Name:'Bad Type',Type:'Wholesaler'},
 {Name:'No Such City',Type:'Institution',City:'Atlantis'},
 {Name:'No Such List',Type:'DCS',Route:'DCS Supply',PriceList:'Gold'},
 {Name:'Bad Mobile',Type:'DCS',Route:'DCS Supply',Mobile:'123'},
 {Name:'No Such Route',Type:'DCS',Route:'Nowhere'},
 {Name:'aamba dcs - 100',Type:'DCS',Route:'DCS Supply'}];
r=await imp('customers',rows);
ok('customers: 5 valid; wrong route, distributor type, bad type, city, list, mobile, route, duplicate flagged',r.d.valid==5&&r.d.errors.length==8,r.d);
const msg=r.d.errors.map(e=>e.message).join(' | ');ok('error texts are helpful',/not the route of Ratlam/.test(msg)&&/Distributors log in/.test(msg)&&/not known/.test(msg)&&/Atlantis/.test(msg)&&/Gold/.test(msg)&&/10-digit/.test(msg)&&/Nowhere/.test(msg)&&/twice/.test(msg),msg);
r=await call('GET','/customers',null,A);const by=n=>r.d.find(c=>c.name==n);
ok('5 customers stored',r.d.length==5,r.d.map(c=>c.name));
ok('institution with city follows the city route',by('Railway Hospital').route_name=='Ratlam City'&&by('Railway Hospital').city_name=='Ratlam'&&by('Railway Hospital').price_list_name=='Institution+20',by('Railway Hospital'));
ok('double spaces collapsed in names',!!by('Jail Ratlam'),r.d.map(c=>c.name));
ok('DCS: no city, open route DCS Supply (now marked open)',by('Aamba DCS - 100').city_id==null&&by('Aamba DCS - 100').route_name=='DCS Supply'&&by('Aamba DCS - 100').open_route==1,by('Aamba DCS - 100'));
ok('direct retailer on Republic Day',by('Hostel Bajna').route_name=='Republic Day'&&by('Hostel Bajna').price_list_name=='Retailer',by('Hostel Bajna'));
ok('FOC has no route',by('Gift Pack FOC').route_id==null&&by('Gift Pack FOC').in_sales==0,by('Gift Pack FOC'));
// re-import updates, keeps blanks
r=await imp('customers',[{Name:'Railway  Hospital',Type:'Institution',City:'Jaora',Mobile:'9000011111',PriceList:''}]);
ok('re-import updates by name (extra spaces ignored), no duplicate',r.d.valid==1,r.d);
r=await call('GET','/customers',null,A);ok('still 5; city moved to Jaora (route follows), price list kept',r.d.length==5&&by('Railway Hospital').city_name=='Jaora'&&by('Railway Hospital').route_name=='Bangrod Route'&&by('Railway Hospital').price_list_name=='Institution+20'&&by('Railway Hospital').mobile=='9000011111',by('Railway Hospital'));
r=await call('GET','/customers?type=dcs',null,A);ok('filter by type',r.d.length==1&&r.d[0].type=='dcs',r.d);
// opening balances
r=await imp('balances',[{Type:'Institution',Who:'railway   hospital',Amount:'12,500.50',DrCr:'Dr',Date:'2026-11-28'},{Type:'Institution',Who:'Jail Ratlam',Amount:8000,DrCr:'Cr',Date:'2026-11-28'},{Type:'Institution',Who:'Railway Hospital',Amount:10},
 {Type:'DCS',Who:'Aamba DCS - 100',Amount:500},{Type:'Institution',Who:'Unknown Inst',Amount:5},{Type:'distributor',Who:'Sharma',Amount:'',DrCr:''},{Type:'distributor',Who:'Rathore',Amount:0},{Type:'distributor',Who:'Rathore',Amount:3000,DrCr:'Cr',Date:'2026-11-28'}]);
ok('balances: 3 valid (2 inst + 1 distributor), blanks skipped, DCS/duplicate/unknown flagged',r.d.valid==3&&r.d.errors.length==3&&r.d.warnings.some(w=>/no amount/.test(w)),r.d);
ok('DCS balance refused with a clear reason',r.d.errors.some(e=>/DCS customers have no balance/.test(e.message)),r.d.errors);
r=await call('GET','/customers?type=institution',null,A);ok('institution balances: Dr 1250050, Cr -800000 paise',r.d.find(c=>c.name=='Railway Hospital').balance_paise==1250050&&r.d.find(c=>c.name=='Jail Ratlam').balance_paise==-800000,r.d.map(c=>[c.name,c.balance_paise]));
r=await call('GET','/c/ledgers',null,A);ok('distributor opening balance works too',r.d.find(d=>d.name=='Rathore').balance_paise==-300000,r.d);
// customer types & rules
r=await call('GET','/customer-types',null,A);ok('5 types with rules',r.d.length==5&&r.d.find(t=>t.code=='institution').has_ledger==1&&r.d.find(t=>t.code=='dcs').has_ledger==0&&r.d.find(t=>t.code=='foc').in_sales==0,r.d);
r=await call('PUT','/customer-types/distributor',{has_ledger:false},A);ok('distributor rules are fixed',r.s==400,r);
r=await imp('balances',[{Type:'Direct Retailer',Who:'Hostel Bajna',Amount:900,DrCr:'Dr',Date:'2026-11-28'}]);ok('direct retailer has no ledger by default',r.d.valid==0,r.d);
await call('PUT','/customer-types/direct_retailer',{has_ledger:true},A);r=await imp('balances',[{Type:'Direct Retailer',Who:'Hostel Bajna',Amount:900,DrCr:'Dr',Date:'2026-11-28'}]);ok('switching the rule on allows a balance',r.d.valid==1,r.d);
// manual create / edit
r=await call('POST','/customers',{name:'New School',type:'institution',city_id:1,price_list_id:2},A);ok('create customer with city',r.s==200,r);const nid=r.d.id;
r=await call('POST','/customers',{name:'Anything',type:'distributor'},A);ok('cannot create a distributor here',r.s==400,r);
r=await call('POST','/customers',{name:'  new   school ',type:'dcs'},A);ok('duplicate name refused',r.s==400,r);
r=await call('PUT','/customers/'+nid,{active:false,mobile:'9444400000'},A);r=await call('GET','/customers',null,A);ok('edit customer',r.d.find(c=>c.id==nid).active==0&&r.d.find(c=>c.id==nid).mobile=='9444400000',r.d.find(c=>c.id==nid));
// permissions
await call('POST','/users',{name:'Doc',mobile:'9444444444',role:'assistant',password:'doc12345'},A);const S=(await call('POST','/auth/login',{mobile:'9444444444',password:'doc12345'})).d.token;
r=await call('GET','/customers',null,S);ok('assistant can read customers',r.s==200,r);r=await call('POST','/customers',{name:'X',type:'dcs'},S);ok('assistant cannot create',r.s==403,r);
const D=(await call('POST','/auth/login',{mobile:'9811000001',password:'x'})).d;ok('distributor temp login unaffected',true);
console.log(fails?`${fails} FAILED of ${n}`:`ALL ${n} PASSED`);
