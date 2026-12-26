import json,urllib.request,http.server,threading,functools
from playwright.sync_api import sync_playwright
P=11001
def call(m,p,b=None,t=None):
    r=urllib.request.Request(f'http://localhost:{P}/api'+p,method=m,data=json.dumps(b).encode() if b is not None else None,headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+t} if t else {})});return json.loads(urllib.request.urlopen(r).read())
call('POST','/setup',{'setup_key':'k','name':'Admin','mobile':'9000000001','password':'admin123'})
A=call('POST','/auth/login',{'mobile':'9000000001','password':'admin123'})['token']
call('POST','/routes',{'name':'Ratlam City'},A);call('POST','/cities',{'name':'Ratlam','route_id':1},A)
for n,t in [('Distributor','distributor'),('Inst','institutional'),('MRP','mrp')]:call('POST','/price-lists',{'name':n,'type':t,'active':1},A)
g=call('POST','/groups',{'name':'Milk'},A)['id'];rates=[{'price_list_id':i+1,'rate_paise':r} for i,r in enumerate((5000,5500,5600))]
call('POST','/products',{'name':'Milk 1 Ltr','base_unit':'nos','group_id':g,'active':True,'units':[{'unit_name':'crate','factor':12}],'rates':rates},A)
call('POST','/customers',{'name':'Inst A','type':'institution','city_id':1,'price_list_id':2},A);call('POST','/customers',{'name':'DCS 1','type':'dcs','price_list_id':1},A)
call('POST','/distributors',{'name':'Sharma','city_id':1,'mobile':'9111111111','price_list_id':1,'password':'tmp12345'},A)
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory='/home/claude/distro/app');H.log_message=lambda *a:None
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8131),H).serve_forever,daemon=True).start()
errs=[]
with sync_playwright() as p:
    br=p.chromium.launch();pg=br.new_context(viewport={'width':390,'height':780}).new_page()
    pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None);pg.on('pageerror',lambda e:errs.append('PAGEERR '+str(e)))
    pg.goto('http://127.0.0.1:8131/index.html');pg.wait_for_selector('.login');pg.fill('input[type=tel]','9000000001');pg.fill('input[type=password]','admin123');pg.click('button:has-text("Log in")');pg.wait_for_selector('nav.tabs')
    pg.click('nav >> text=Orders');pg.wait_for_selector('.seg >> text=Customer orders');pg.click('.seg >> text=Customer orders');pg.wait_for_selector('h2:has-text("Customer orders")')
    pg.click('button:has-text("+ New")');pg.wait_for_selector('.sheet');pg.mouse.click(190,20);pg.wait_for_timeout(300);print('tap outside keeps the panel:',pg.locator('.sheet').count()==1)
    pg.go_back();pg.wait_for_timeout(500);print('Back closes the panel:',pg.locator('.sheet').count()==0,'| still on Orders:',pg.evaluate('location.hash')=='#orders' and pg.locator('h2:has-text("Customer orders")').count()==1)
    pg.click('button:has-text("+ New")');pg.wait_for_selector('.sheet input[type=search]');pg.fill('.sheet input[type=search]','inst');print('customer search shows:',pg.locator('.sheet .card').count(),'card');pg.click('.sheet .card:has-text("Inst A")')
    pg.wait_for_selector('.sheet:has-text("Order for Inst A")');pg.click('.sheet .btns button:has-text("Next")');pg.wait_for_selector('.sheet:has-text("New order")')
    pg.locator('.sheet select').last.select_option(label='Milk 1 Ltr');pg.wait_for_selector('.arow');pg.locator('.arow input').first.fill('50');print('sheet total:',pg.inner_text('.sheet .row:has-text("Total")').replace('\n',' '));pg.click('.sheet .btns button:has-text("Create order")')
    pg.wait_for_selector('.card:has-text("Inst A")');print('after stacked panels closed, still on Orders:',pg.evaluate('location.hash')=='#orders');print('card:',pg.inner_text('.card:has-text("Inst A")').replace('\n',' | ')[:150])
    pg.click('.card:has-text("Inst A") button:has-text("Dispatch")');pg.wait_for_selector('.sheet .arow');pg.locator('.sheet .arow input').first.fill('30');pg.click('.sheet .btns button:has-text("Dispatch")');pg.wait_for_timeout(700)
    print('after dispatch:',pg.inner_text('.card:has-text("Inst A")').replace('\n',' | ')[:170])
    pg.click('nav >> text=Ledger');pg.wait_for_selector('.card.row:has-text("Inst A")');print('ledger list:',[x.split('\n')[0] for x in pg.locator('.card.row:has-text("·")').all_inner_texts()][:4]);pg.fill('input[type=search]','inst');print('search leaves',pg.locator('.card.row:has-text("Institution")').count(),'institution card(s)')
    pg.click('.card.row:has-text("Inst A")');pg.wait_for_selector('table.led');print('balance:',pg.inner_text('.card.row:has-text("Balance")').replace('\n',' '))
    pg.click('button:has-text("+ Payment received")');pg.wait_for_selector('.sheet');pg.fill('.sheet input[type=number]','500');pg.click('.sheet .btns button:has-text("Save")');pg.wait_for_timeout(700);print('balance after payment:',pg.inner_text('.card.row:has-text("Balance")').replace('\n',' '))
    print('ledger rows:',pg.locator('table.led tr').count()-1,'| errors:',errs);br.close()
