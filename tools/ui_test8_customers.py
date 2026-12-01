import json,http.server,threading,functools,urllib.request
from playwright.sync_api import sync_playwright
P=8787
def call(m,p,b=None,t=None):
    r=urllib.request.Request(f'http://localhost:{P}/api'+p,method=m,data=json.dumps(b).encode() if b is not None else None,headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+t} if t else {})});return json.loads(urllib.request.urlopen(r).read())
call('POST','/setup',{'setup_key':'k','name':'Admin','mobile':'9000000001','password':'admin123'})
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory='/home/claude/distro/app');H.log_message=lambda *a:None
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8130),H).serve_forever,daemon=True).start()
STUB="window.XLSX={read:(b)=>{const j=JSON.parse(new TextDecoder().decode(b));return {SheetNames:Object.keys(j),Sheets:j}},utils:{sheet_to_json:(ws)=>ws}};"
errs=[]
with sync_playwright() as p:
    br=p.chromium.launch();pg=br.new_context(viewport={'width':390,'height':780}).new_page()
    pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None);pg.on('pageerror',lambda e:errs.append('PAGEERR '+str(e)))
    pg.route('**/xlsx.full.min.js',lambda r:r.fulfill(status=200,content_type='application/javascript',body=STUB))
    pg.goto('http://127.0.0.1:8130/index.html');pg.wait_for_selector('.login');pg.fill('input[type=tel]','9000000001');pg.fill('input[type=password]','admin123');pg.click('button:has-text("Log in")');pg.wait_for_selector('nav.tabs')
    pg.click('nav >> text=Settings');pg.wait_for_selector('text=Staff logins');pg.click('button:has-text("Import")');pg.wait_for_selector('text=Import from Excel')
    pg.set_input_files('input[type=file]',{'name':'real.xlsx','mimeType':'application/octet-stream','buffer':open('/tmp/combined.json','rb').read()});pg.wait_for_selector('text=Customers (no login)')
    print('sheets detected:',[x.split(' (')[0] for x in pg.locator('.card.row').all_inner_texts()])
    pg.click('button:has-text("Import now")');pg.wait_for_selector('text=Result',timeout=120000);pg.wait_for_timeout(800)
    print('RESULT:',pg.inner_text('.card:has-text("Result")').replace('\n',' | ')[:330]);print('warnings/problems:',pg.inner_text('.card:has-text("not imported")').replace('\n',' | ')[:200] if pg.locator('.card:has-text("not imported")').count() else 'none');print(pg.inner_text('.card:has-text("new logins")').replace('\n',' | ')[:60])
    pg.click('nav >> text=Masters');pg.wait_for_selector('.seg');pg.click('.seg >> text=Customers');pg.wait_for_selector('h2:has-text("Customers (")');print('screen:',pg.inner_text('h2:has-text("Customers (")'),'|',[b.strip().replace('\n',' ') for b in pg.locator('.seg button').all_inner_texts()])
    pg.click('.seg >> text=DCS');pg.wait_for_selector('.card:has-text("DCS")');print('DCS cards shown:',pg.locator('.card:has-text("no city")').count(),'| first:',pg.inner_text('.card >> nth=1').replace('\n',' | ')[:110])
    pg.fill('input[type=search]','mali');pg.wait_for_timeout(300);print('search "mali":',pg.locator('.card:has-text("DCS")').count(),'cards');pg.fill('input[type=search]','')
    pg.click('.seg >> text=Institution');pg.wait_for_selector('.card:has-text("Institution")');print('Institutions:',[c.replace('\n',' | ')[:95] for c in pg.locator('.card:has-text("Balance")').all_inner_texts()][:4]);pg.screenshot(path='/tmp/c1.png')
    pg.click('.card:has-text("Railway") button:has-text("Edit")');pg.wait_for_selector('.sheet');pg.fill('.sheet input[type=tel]','9876501234');pg.click('.sheet .btns button:has-text("Save")');pg.wait_for_timeout(700);print('edit saved, mobile now on card:',pg.locator('.card:has-text("9876501234")').count()==1)
    pg.click('summary:has-text("Rules")');pg.wait_for_timeout(200);pg.screenshot(path='/tmp/c2.png')
    pg.click('.seg >> text=Routes');pg.wait_for_selector('h2:has-text("Routes")');print('routes with open tag:',[x.split('\n')[0] for x in pg.locator('.card.row:has-text("open route")').all_inner_texts()])
    print('errors:',errs);br.close()
