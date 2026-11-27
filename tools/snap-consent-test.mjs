// usage: node tools/snap-consent-test.mjs [baseUrl]
// Headless Chrome checks: no recognize-plate/Gemini call before Allow; declining opens manual pick; Settings can withdraw consent.
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {existsSync,mkdirSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let base=process.argv[2],server;

async function startServer(){
  const types={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2','.ttf':'font/ttf','.webmanifest':'application/manifest+json','.ico':'image/x-icon'};
  server=createServer(async(req,res)=>{
    let u=decodeURIComponent((req.url||'/').split('?')[0]);
    if(u.endsWith('/'))u+='index.html';
    const f=path.normalize(path.join(root,u.replace(/^\//,'')));
    if(!f.startsWith(root)){res.writeHead(403);res.end();return;}
    try{const st=await stat(f);if(!st.isFile())throw new Error('dir');
      res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream','Cache-Control':'no-store'});
      res.end(await readFile(f));
    }catch(e){res.writeHead(404);res.end('not found');}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const {port}=server.address();
  base=`http://127.0.0.1:${port}/index.html`;
  return base;
}

const spy=`(function(){window.__pjNet=[];
  const orig=window.fetch;
  window.fetch=function(url,opts){const u=typeof url==='string'?url:(url&&url.url)||String(url);
    window.__pjNet.push({url:u,method:(opts&&opts.method)||'GET'});
    if(/recognize-plate|generativelanguage|gemini\\.google/i.test(u)){
      return Promise.resolve(new Response(JSON.stringify({error:'blocked_by_test',message:'consent test blocked Gemini'}),{status:599,headers:{'Content-Type':'application/json'}}));
    }
    return orig.apply(this,arguments);
  };
})();`;

function isGemini(n){return /recognize-plate|generativelanguage|gemini\\.google/i.test(n.url||'');}

async function session(fn){
  const dir=`/tmp/pjgem-${Date.now()}-${Math.random().toString(16).slice(2)}`;mkdirSync(dir,{recursive:true});
  const p=9500+Math.floor(Math.random()*400);
  const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu',`--remote-debugging-port=${p}`,`--user-data-dir=${dir}`,'--window-size=412,900','about:blank'],{stdio:'ignore'});
  let tabs;for(let i=0;i<60;i++){try{tabs=await(await fetch(`http://127.0.0.1:${p}/json`)).json();if(tabs.find(t=>t.type==='page'))break;}catch(e){}await sleep(200);}
  if(!tabs||!tabs.find(t=>t.type==='page')){ch.kill();throw new Error('chrome did not start');}
  const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
  let id=0;const pend=new Map();const errs=[];
  ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id&&pend.has(d.id)){pend.get(d.id)(d);pend.delete(d.id);return;}
    if(d.method==='Runtime.exceptionThrown')errs.push('EXC '+(d.params.exceptionDetails.exception?.description||d.params.exceptionDetails.text));
    if(d.method==='Runtime.consoleAPICalled'&&d.params.type==='error')errs.push('error '+d.params.args.map(a=>a.value??a.description).join(' '));};
  const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}));});
  await send('Runtime.enable');await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument',{source:spy});
  await send('Page.navigate',{url:base});await sleep(4000);
  const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true});if(r.result.exceptionDetails)throw new Error('eval '+e+': '+(r.result.exceptionDetails.exception?.description||r.result.exceptionDetails.text));return r.result.result.value;};
  // dismiss intro / onboarding overlays
  await ev(`(function(){document.querySelectorAll('dialog[open]').forEach(d=>{try{d.close()}catch(e){}});
    const sk=[...document.querySelectorAll('button')].find(b=>/skip/i.test(b.textContent||'')&&b.offsetParent);if(sk)sk.click();
    try{localStorage.removeItem('pj_gemini_consent');}catch(e){}
    return 1;})()`);
  await sleep(400);
  let fails=0,passes=0;
  const check=async(name,f)=>{try{await f();passes++;console.log('  ok  ',name);}catch(x){fails++;console.log('  FAIL',name,'\n       ',(x&&x.message||x).toString().split('\n')[0]);}};
  try{await fn(ev,check);}finally{
    await check('no unexpected page errors',async()=>assert.deepEqual(errs.filter(e=>!/Failed to load resource|supabase|net::|fetch|599/i.test(e)),[]));
    ch.kill();await sleep(300);try{await import('node:fs').then(fs=>fs.promises.rm(dir,{recursive:true,force:true}));}catch(e){}
  }
  return {passes,fails};
}

if(!base){await startServer();console.log('serving',base);}
else console.log('using',base);

const {passes,fails}=await session(async(ev,check)=>{
  await check('PJGemini API is present, no consent yet',async()=>{
    const v=await ev(`[typeof PJGemini,PJGemini.version,PJGemini.has(),PJGemini.title,PJGemini.body,PJGemini.key]`);
    assert.equal(v[0],'object');assert.equal(v[1],1);assert.equal(v[2],false);
    assert.match(v[3],/Google Gemini/);
    assert.match(v[4],/Google Gemini \(Google's AI\) to identify foods/);
    assert.match(v[4],/free tier/);
    assert.match(v[4],/improve its products/);
    assert.match(v[4],/pick foods manually/);
    assert.equal(v[5],'pj_gemini_consent');
  });

  await check('opening Snap a plate does not call Gemini',async()=>{
    await ev(`openSnapPlate();1`);await sleep(300);
    const r=await ev(`[!!document.getElementById('psnap').open,(__pjNet||[]).filter(x=>/recognize-plate|generativelanguage|gemini/i.test(x.url)).length]`);
    assert.equal(r[0],true);assert.equal(r[1],0);
  });

  await check('Take photo shows Allow dialog, no Gemini call, no file picker yet',async()=>{
    await ev(`document.getElementById('psTake').click();1`);await sleep(300);
    const r=await ev(`({open:!!(document.getElementById('psConsent')||{}).open,
      t:(document.getElementById('psConsent')||{}).innerText||'',
      allow:(document.getElementById('psAllow')||{}).textContent,
      man:(document.getElementById('psConsMan')||{}).textContent,
      net:(__pjNet||[]).filter(x=>/recognize-plate|generativelanguage|gemini/i.test(x.url)).length,
      has:PJGemini.has()})`);
    assert.equal(r.open,true);
    assert.match(r.t,/Google Gemini \(Google's AI\)/);
    assert.match(r.t,/identify foods/);
    assert.match(r.t,/free tier/);
    assert.match(r.t,/improve its products/);
    assert.match(r.t,/pick foods manually/i);
    assert.equal(r.allow,'Allow');
    assert.equal(r.man,'Pick foods manually');
    assert.equal(r.net,0);
    assert.equal(r.has,false);
  });

  await check('Escape / cancel does not grant consent and sends nothing',async()=>{
    await ev(`document.getElementById('psConsent').dispatchEvent(new Event('cancel'));document.getElementById('psConsent').close();1`);
    await sleep(200);
    const r=await ev(`[PJGemini.has(),!!(document.getElementById('psConsent')||{}).open,(__pjNet||[]).filter(x=>/recognize-plate|generativelanguage|gemini/i.test(x.url)).length]`);
    assert.deepEqual(r,[false,false,0]);
  });

  await check('recognize() without Allow throws and does not fetch',async()=>{
    const r=await ev(`(async()=>{const before=(__pjNet||[]).length;let code=null;try{await PJVision.recognize('img/r/teri-d.webp','photo');}catch(e){code=e.code||e.message;}
      return {code,net:(__pjNet||[]).slice(before).filter(x=>/recognize-plate|generativelanguage|gemini/i.test(x.url)).length,has:PJGemini.has()};})()`);
    assert.equal(r.code,'consent');assert.equal(r.net,0);assert.equal(r.has,false);
  });

  await check('run(photo) without Allow shows the dialog and does not fetch',async()=>{
    await ev(`(__pjNet.length=0,PJGemini.scan('img/r/teri-d.webp','photo'),1)`);await sleep(400);
    const r=await ev(`({open:!!(document.getElementById('psConsent')||{}).open,step:document.getElementById('psnap').dataset.step,net:(__pjNet||[]).filter(x=>/recognize-plate|generativelanguage|gemini/i.test(x.url)).length,has:PJGemini.has()})`);
    assert.equal(r.open,true);assert.notEqual(r.step,'scan');assert.equal(r.net,0);assert.equal(r.has,false);
  });

  await check('Pick foods manually opens the manual snap, still no Gemini call',async()=>{
    await ev(`document.getElementById('psConsMan').click();1`);await sleep(400);
    const r=await ev(`({consent:!!(document.getElementById('psConsent')||{}).open,psnap:!!document.getElementById('psnap').open,manual:!!document.getElementById('snap').open,has:PJGemini.has(),net:(__pjNet||[]).filter(x=>/recognize-plate|generativelanguage|gemini/i.test(x.url)).length,title:(document.querySelector('#snap h2')||{}).innerText||''})`);
    assert.equal(r.consent,false);assert.equal(r.psnap,false);assert.equal(r.manual,true);
    assert.equal(r.has,false);assert.equal(r.net,0);assert.match(r.title,/Snap/i);
  });

  await check('sample plate works without consent and does not call Gemini',async()=>{
    await ev(`(document.getElementById('snap').open&&document.getElementById('snap').close(),openSnapPlate(),1)`);
    await sleep(200);
    await ev(`(__pjNet.length=0,document.getElementById('psSample').click(),1)`);
    await sleep(800);
    const r=await ev(`({step:document.getElementById('psnap').dataset.step,has:PJGemini.has(),net:(__pjNet||[]).filter(x=>/recognize-plate|generativelanguage|gemini/i.test(x.url)).length,consent:!!(document.getElementById('psConsent')||{}).open})`);
    assert.equal(r.consent,false);assert.equal(r.has,false);assert.equal(r.net,0);
    assert.ok(r.step==='scan'||r.step==='results', 'sample should scan/results, got '+r.step);
  });

  await check('Allow stores versioned consent; a later recognize() may call the endpoint',async()=>{
    await ev(`(document.getElementById('psnap').open&&document.getElementById('psnap').close(),document.getElementById('psConsent')&&document.getElementById('psConsent').open&&document.getElementById('psConsent').close(),1)`);
    await ev(`openSnapPlate();1`);await sleep(200);
    await ev(`document.getElementById('psTake').click();1`);await sleep(200);
    await ev(`document.getElementById('psAllow').click();1`);await sleep(200);
    const stored=await ev(`({has:PJGemini.has(),raw:JSON.parse(localStorage.pj_gemini_consent||'null')})`);
    assert.equal(stored.has,true);assert.equal(stored.raw.ok,true);assert.equal(stored.raw.v,1);assert.ok(stored.raw.at>0);
    // token() normally returns null when signed out and bails before fetch; stub it so we can prove the network call is now allowed
    const r=await ev(`(async()=>{const prev=PJVision.token.bind(PJVision);PJVision.token=async()=> 'test-token';__pjNet.length=0;let code=null;
      try{await PJVision.recognize('img/r/teri-d.webp','photo');}catch(e){code=e.code||String(e.message||e);}
      finally{PJVision.token=prev;}
      return {code,net:(__pjNet||[]).filter(x=>/recognize-plate|generativelanguage|gemini/i.test(x.url)),has:PJGemini.has()};})()`);
    assert.ok(r.net.length>=1,'expected a recognize-plate attempt after Allow, got '+JSON.stringify(r));
    assert.ok(r.net.every(x=>/recognize-plate/.test(x.url)));
    assert.ok(r.code!=='consent','recognize should not be blocked by consent after Allow, got '+r.code);
  });

  await check('Settings row exists and toggle can withdraw consent',async()=>{
    const row=await ev(`({row:!!document.getElementById('gemRow'),label:(document.getElementById('gemRow')||{}).innerText||'',panel:!!document.querySelector('#tab-settings .sp[data-p="snapgemini"]')})`);
    assert.equal(row.row,true);assert.match(row.label,/Snap a plate/);assert.match(row.label,/Google Gemini/);assert.equal(row.panel,true);
    await ev(`showTab('settings');setGo('snapgemini');1`);await sleep(300);
    const on=await ev(`({checked:document.getElementById('gemOn').checked,has:PJGemini.has(),text:document.querySelector('.sp[data-p="snapgemini"]').innerText})`);
    assert.equal(on.checked,true);assert.equal(on.has,true);
    assert.match(on.text,/Google Gemini \(Google's AI\)/);
    await ev(`(document.getElementById('gemOn').checked=false,document.getElementById('gemOn').dispatchEvent(new Event('change')),1)`);
    await sleep(200);
    const off=await ev(`({checked:document.getElementById('gemOn').checked,has:PJGemini.has(),stored:localStorage.pj_gemini_consent||null})`);
    assert.equal(off.checked,false);assert.equal(off.has,false);assert.equal(off.stored,null);
  });

  await check('after withdrawal, a photo scan asks again and sends nothing until Allow',async()=>{
    await ev(`(showTab('today'),openSnapPlate(),__pjNet.length=0,PJGemini.scan('img/r/teri-d.webp','photo'),1)`);
    await sleep(400);
    const r=await ev(`({open:!!(document.getElementById('psConsent')||{}).open,has:PJGemini.has(),net:(__pjNet||[]).filter(x=>/recognize-plate|generativelanguage|gemini/i.test(x.url)).length})`);
    assert.equal(r.open,true);assert.equal(r.has,false);assert.equal(r.net,0);
  });

  await check('stale consent version is ignored',async()=>{
    await ev(`(document.getElementById('psConsent')&&document.getElementById('psConsent').open&&document.getElementById('psConsent').close(),localStorage.setItem('pj_gemini_consent',JSON.stringify({ok:true,v:0,at:Date.now()})),1)`);
    const r2=await ev(`(async()=>{const before=(__pjNet||[]).length;let code;try{await PJVision.recognize('img/r/teri-d.webp','photo');code='ok';}catch(e){code=e.code;}
      return {has:PJGemini.has(),code,net:(__pjNet||[]).slice(before).filter(x=>/recognize-plate|generativelanguage|gemini/i.test(x.url)).length};})()`);
    assert.equal(r2.has,false);assert.equal(r2.code,'consent');assert.equal(r2.net,0);
  });
});

if(server)server.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails?1:0);
