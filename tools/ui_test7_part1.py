P=8787
import json,urllib.request,http.server,threading,functools,io
from PIL import Image
from playwright.sync_api import sync_playwright
def call(m,p,b=None,t=None,raw=False):
    r=urllib.request.Request(f'http://localhost:{P}/api'+p,method=m,data=json.dumps(b).encode() if b is not None else None,headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+t} if t else {})})
    resp=urllib.request.urlopen(r);d=resp.read();return (resp,d) if raw else json.loads(d)
call('POST','/setup',{'setup_key':'k','name':'Admin','mobile':'9000000001','password':'admin123'})
A=call('POST','/auth/login',{'mobile':'9000000001','password':'admin123'})['token']
call('POST','/routes',{'name':'R1'},A);call('POST','/cities',{'name':'Jaipur','route_id':1},A)
for n,t in [('Dist','distributor'),('Retail','retailer'),('MRP','mrp')]:call('POST','/price-lists',{'name':n,'type':t,'active':1},A)
g=[call('POST','/groups',{'name':n},A)['id'] for n in ('Dairy','Snacks','Misc')]
def prod(n,gi,units):call('POST','/products',{'name':n,'base_unit':'nos','group_id':gi,'active':True,'units':units,'rates':[{'price_list_id':i+1,'rate_paise':r} for i,r in enumerate((4800,5200,5600))]},A)
prod('Milk 500ml',g[0],[{'unit_name':'crate','factor':12}]);prod('Curd 400g',g[0],[{'unit_name':'box','factor':24}]);prod('Biscuits',g[1],[{'unit_name':'carton','factor':48}])
for i in range(20):prod(f'Item {i:02d}',g[2],[])
call('POST','/distributors',{'name':'Sharma Traders','city_id':1,'mobile':'9111111111','price_list_id':1,'password':'tmp12345','am_cutoff':'23:59','pm_cutoff':'23:59'},A)
call('POST','/distributors',{'name':'Rathore Sons','city_id':1,'mobile':'9111111112','price_list_id':1,'password':'tmp12345'},A)
def settle(m,tmp,new):
    t=call('POST','/auth/login',{'mobile':m,'password':tmp})['token'];call('POST','/auth/change-password',{'old_password':tmp,'new_password':new},t);return call('POST','/auth/login',{'mobile':m,'password':new})['token']
D=settle('9111111111','tmp12345','dist1234')
rid=[call('POST','/d/retailers',{'shop_name':n,'mobile':m,'password':'tmp12345'},D)['id'] for n,m in (('Gupta Store','9222222221'),('Verma Kirana','9222222222'))]
for r,pid,q in ((rid[0],1,2),(rid[1],2,1)):
    call('POST',f'/d/retailers/{r}/demands',{'session':'AM','items':[{'product_id':pid,'unit':'nos','qty':q}]},D)
settle('9222222221','tmp12345','ret12345')
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory='/home/claude/distro/app');H.log_message=lambda *a:None
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8129),H).serve_forever,daemon=True).start()
errs=[]
def login(pg,m,pw):
    pg.goto('http://127.0.0.1:8129/index.html');pg.wait_for_selector('.login');pg.fill('input[type=tel]',m);pg.fill('input[type=password]',pw);pg.click('button:has-text("Log in")');pg.wait_for_selector('nav.tabs')
with sync_playwright() as p:
    br=p.chromium.launch()
    def newpage(scheme='light'):
        ctx=br.new_context(viewport={'width':390,'height':780},color_scheme=scheme);pg=ctx.new_page();pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None);pg.on('pageerror',lambda e:errs.append('PAGEERR '+str(e)));return pg
    # ---------- retailer: dock, accordion, colours ----------
    r=newpage();login(r,'9222222221','ret12345');r.wait_for_selector('.ghead')
    print('groups:',[x.split('\n')[1] for x in r.locator('.ghead').all_inner_texts()])
    open_now=lambda:[x.split('\n')[1] for x in r.locator('.ghead.open').all_inner_texts()]
    print('open at start:',open_now())
    r.click('.ghead:has-text("Misc")');print('after opening Misc, open groups:',open_now())
    r.click('.ghead:has-text("Snacks")');print('after opening Snacks, open groups:',open_now())
    r.click('.ghead:has-text("Misc")');r.evaluate("window.scrollTo(0,document.body.scrollHeight)");r.wait_for_timeout(300)
    nav=r.locator('nav.tabs').bounding_box();dock=r.locator('#dock').bounding_box();last=r.locator('.prow:visible').last.bounding_box()
    print('nav top %.0f | dock %.0f..%.0f | last product row bottom %.0f  => list above dock: %s | dock sits on nav: %s'%(nav['y'],dock['y'],dock['y']+dock['height'],last['y']+last['height'],last['y']+last['height']<=dock['y']+1,abs(dock['y']+dock['height']-nav['y'])<2))
    r.screenshot(path='/tmp/y1.png')
    print('AM button class:',r.locator('.sess button').first.get_attribute('class'),'| PM:',r.locator('.sess button').nth(1).get_attribute('class'))
    mm=r.locator('.prow:has-text("Milk 500ml")');
    r.click('.ghead:has-text("Dairy")');mm.locator('input').fill('2');print('dock total:',r.inner_text('#dock').replace('\n',' '))
    r.click('nav >> text=Prices');r.wait_for_selector('.pcard');print('prices tab has photo placeholder:',r.locator('.pimg.ph').count()>0,'| dock cleared on other tab:',r.locator('#dock').inner_text()=='')
    # ---------- admin: theme, photo upload, searches ----------
    a=newpage('dark');login(a,'9000000001','admin123');print('admin sees dark system theme, data-theme attr:',a.evaluate("document.documentElement.dataset.theme"),'bg:',a.evaluate("getComputedStyle(document.body).backgroundColor"))
    a.click('nav >> text=Settings');a.wait_for_selector('text=Appearance');a.click('.seg >> text=Light');a.wait_for_timeout(200);print('after choosing Light:',a.evaluate("document.documentElement.dataset.theme"),a.evaluate("getComputedStyle(document.body).backgroundColor"))
    a.reload();a.wait_for_selector('nav.tabs');print('theme remembered after reload:',a.evaluate("document.documentElement.dataset.theme"))
    a.click('nav >> text=Settings');a.click('.seg >> text=System');print('System again -> attr:',a.evaluate("document.documentElement.dataset.theme"))
    img=io.BytesIO();Image.new('RGB',(900,700),(200,40,40)).save(img,'PNG');a.click('nav >> text=Masters');a.click('.seg >> text=Products');a.wait_for_selector('.pcard');a.click('.pcard:has-text("Milk 500ml") button:has-text("Edit")');a.wait_for_selector('.sheet')
    a.set_input_files('.sheet input[type=file]',{'name':'milk.png','mimeType':'image/png','buffer':img.getvalue()});a.wait_for_timeout(1200);print('photo saved, preview is <img>:',a.locator('.sheet img.pimg').count()==1)
    a.click('.sheet .btns button:has-text("Save")');a.wait_for_timeout(600)
    prods=call('GET','/products',None,A);milk=[x for x in prods if x['name']=='Milk 500ml'][0];print('API photo_v set:',bool(milk['photo_v']))
    resp,data=call('GET',f"/photos/{milk['id']}",None,None,raw=True);print('GET /api/photos:',resp.status,resp.headers['Content-Type'],len(data),'bytes | cache:',resp.headers['Cache-Control'])
    r.click('nav >> text=Order');r.reload();r.wait_for_selector('.ghead');r.click('.ghead:has-text("Dairy")');print('retailer now sees real photo:',r.locator('.prow img.pimg').count()>=1)
    # ---------- distributor: inbox search + company dock ----------
    d=newpage();login(d,'9111111111','dist1234');d.wait_for_selector('.card:has-text("Gupta Store")');print('inbox rows before search:',d.locator('.card:has-text("Store"), .card:has-text("Kirana")').count(),'| AM card class:',d.locator('.card.s-am').count()>0)
    d.fill('input[type=search]','verma');d.wait_for_selector('.card:has-text("Verma Kirana")');d.wait_for_timeout(500);print('after search "verma":',d.locator('.card:has-text("Kirana")').count(),'Verma /',d.locator('.card:has-text("Gupta")').count(),'Gupta | focus kept:',d.evaluate("document.activeElement.type"))
    d.fill('input[type=search]','Curd');d.wait_for_timeout(700);print('search by product "Curd":',d.locator('.card:has-text("Verma")').count(),'Verma /',d.locator('.card:has-text("Gupta")').count(),'Gupta')
    d.fill('input[type=search]','zzz');d.wait_for_timeout(700);print('no match message:',d.locator('text=No demand matches your search').count()==1)
    d.fill('input[type=search]','');d.wait_for_timeout(600);d.click('.card:has-text("Gupta") button:has-text("Approve")');d.wait_for_selector('.sheet');d.click('.sheet .btns button:has-text("Approve")');d.wait_for_timeout(600)
    d.click('nav >> text=Company');d.wait_for_selector('#dock .btn');print('distributor Company tab dock:',d.inner_text('#dock').replace('\n',' '));d.screenshot(path='/tmp/y2.png')
    d.click('.seg >> text=My orders');d.wait_for_timeout(300);print('dock cleared on sub-tab:',d.locator('#dock').inner_text()=='')
    # ---------- admin: ledger search ----------
    a.click('nav >> text=Ledger');a.wait_for_selector('.card:has-text("Sharma")');a.fill('input[type=search]','rath');print('ledger search shows:',a.locator('.card.row:has-text("Rathore")').count(),'Rathore /',a.locator('.card.row:has-text("Sharma")').count(),'Sharma')
    a.click('nav >> text=Orders');a.wait_for_selector('input[type=search]');print('orders search box present:',a.locator('input[type=search]').count()==1)
    print('errors:',errs);br.close()
