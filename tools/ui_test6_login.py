import json,urllib.request,http.server,threading,functools
from playwright.sync_api import sync_playwright
def call(m,p,b=None):
    r=urllib.request.Request('http://localhost:8797/api'+p,method=m,data=json.dumps(b).encode() if b is not None else None,headers={'Content-Type':'application/json'});return json.loads(urllib.request.urlopen(r).read())
call('POST','/setup',{'setup_key':'k','name':'Admin','mobile':'9000000001','password':'admin123'})
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory='/home/claude/distro/app');H.log_message=lambda *a:None
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8126),H).serve_forever,daemon=True).start()
def login(pg,keep):
    pg.goto('http://127.0.0.1:8126/index.html');pg.wait_for_selector('.login');pg.fill('input[type=tel]','9000000001');pg.fill('input[type=password]','admin123')
    pg.click('.pwtoggle');print('  after Show: type =',pg.locator('.login .pwwrap input').get_attribute('type'),'| button =',pg.inner_text('.pwtoggle'))
    box=pg.locator('input[type=checkbox]');
    if box.is_checked()!=keep:box.click()
    pg.click('button:has-text("Log in")');pg.wait_for_selector('nav.tabs')
errs=[]
with sync_playwright() as p:
    br=p.chromium.launch()
    for keep in (True,False):
        ctx=br.new_context(viewport={'width':390,'height':780});pg=ctx.new_page();pg.on('pageerror',lambda e:errs.append(str(e)))
        print('remember =',keep);login(pg,keep)
        st=pg.evaluate("[!!localStorage.getItem('tk'),!!sessionStorage.getItem('tk'),localStorage.getItem('lastMobile')]");print('  token in localStorage/sessionStorage, saved mobile:',st)
        pg2=ctx.new_page();pg2.goto('http://127.0.0.1:8126/index.html');pg2.wait_for_timeout(1200);print('  new tab auto-logged-in:',pg2.locator('nav.tabs').count()>0,'| login form shown with saved mobile:',(pg2.locator('input[type=tel]').input_value() if pg2.locator('.login').count() else '-'))
        pg.reload();pg.wait_for_timeout(1200);print('  same tab after reload still logged in:',pg.locator('nav.tabs').count()>0)
        ctx.close()
    print('errors:',errs);br.close()
