import json,urllib.request,http.server,threading,functools
from playwright.sync_api import sync_playwright
P=11201
def call(m,p,b=None,t=None):
    r=urllib.request.Request(f'http://localhost:{P}/api'+p,method=m,data=json.dumps(b).encode() if b is not None else None,headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+t} if t else {})});return json.loads(urllib.request.urlopen(r).read())
call('POST','/setup',{'setup_key':'k','name':'Admin','mobile':'9000000001','password':'admin123'});A=call('POST','/auth/login',{'mobile':'9000000001','password':'admin123'})['token']
call('POST','/routes',{'name':'R'},A);call('POST','/cities',{'name':'C','route_id':1},A)
for n,t in [('Distributor','distributor'),('Retailer','retailer')]:call('POST','/price-lists',{'name':n,'type':t,'active':1},A)
g=call('POST','/groups',{'name':'Milk'},A)['id'];rates=[{'price_list_id':1,'rate_paise':5000},{'price_list_id':2,'rate_paise':5200}]
call('POST','/products',{'name':'Milk 1 Ltr','base_unit':'nos','group_id':g,'active':True,'units':[{'unit_name':'crate','factor':12}],'rates':rates},A)
call('POST','/distributors',{'name':'Sharma','city_id':1,'mobile':'9111111111','price_list_id':1,'password':'tmp12345','am_cutoff':'23:59','pm_cutoff':'23:59'},A)
t=call('POST','/auth/login',{'mobile':'9111111111','password':'tmp12345'})['token'];call('POST','/auth/change-password',{'old_password':'tmp12345','new_password':'dist1234'},t)
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory='/home/claude/distro/app');H.log_message=lambda *a:None
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8132),H).serve_forever,daemon=True).start()
errs=[]
with sync_playwright() as p:
    br=p.chromium.launch();pg=br.new_context(viewport={'width':390,'height':780}).new_page()
    pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None);pg.on('pageerror',lambda e:errs.append('PAGEERR '+str(e)))
    pg.goto('http://127.0.0.1:8132/index.html');pg.wait_for_selector('.login');pg.fill('input[type=tel]','9111111111');pg.fill('input[type=password]','dist1234');pg.click('button:has-text("Log in")');pg.wait_for_selector('nav.tabs')
    pg.click('nav >> text=Company');pg.wait_for_selector('text=My own demand');print('own demand card:',pg.inner_text('.card:has-text("My own demand")').replace('\n',' | ')[:110]);print('send button disabled with nothing to send:',pg.locator('#dock button').is_disabled())
    pg.click('.card:has-text("My own demand") button:has-text("+ Add")');pg.wait_for_selector('.sheet .prow');m=pg.locator('.sheet .prow:has-text("Milk 1 Ltr")');m.locator('select').select_option('crate');m.locator('input').fill('2');print('builder total:',pg.inner_text('.sheet .bar').replace('\n',' '))
    pg.click('.sheet .bar button:has-text("Save my demand")');pg.wait_for_timeout(800);print('panel closed:',pg.locator('.sheet').count()==0);print('own card now:',pg.inner_text('.card:has-text("My own demand")').replace('\n',' | ')[:130]);print('dock:',pg.inner_text('#dock').replace('\n',' '),'| send enabled:',not pg.locator('#dock button').is_disabled());pg.screenshot(path='/tmp/b3a.png')
    pg.click('#dock button:has-text("Send to company")');pg.wait_for_selector('.card:has-text("#1")');print('order in My orders:',pg.inner_text('.card:has-text("#1")').replace('\n',' | ')[:140])
    print('company side:',call('GET','/c/orders',None,A)[0]['items'][0]['qty_base'],'nos');print('errors:',errs);br.close()
