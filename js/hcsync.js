/* Phone health data (opt-in, read-only): Health Connect in the Android app, Apple Health in the iPhone app.
   One interface, two native bridges with the same methods (checkAvailability, requestHealthPermissions, readSummary,
   revokeHealthPermissions, openSettings):
   - Android: PlateJack's own Capacitor plugin "HealthConnect" (android/.../HealthConnectPlugin.kt). It can only
     ask for READ_STEPS, READ_EXERCISE, READ_ACTIVE_CALORIES_BURNED and READ_WEIGHT.
   - iPhone: PlateJack's own Capacitor plugin "AppleHealth" (ios/App/App/AppleHealthPlugin.swift). It can only ask to
     read step count, active energy, workouts and body mass. Apple never tells apps whether read access was allowed,
     so on iPhone "granted" means "returned data" (readStatusKnown:false) and turning off cannot revoke access in iOS.
   Neither ever writes health data or reads in the background. Reads happen while the app is open and the user has
   turned it on in Settings.
   Website (and a native build without the plugin): nothing here shows. window.pjHealthPlatform() says which applies.
   Storage: settings in localStorage "pj_hc", last read in "pj_hc_real". Both stay on this phone and are never synced.
   (Below, "Health Connect" also means Apple Health on iPhone: same storage, same rules.)
   The only Health Connect value that can become part of the user's log is a weight they choose to add to the weight
   log (then it is saved and synced like any other weight entry).
   Burned: Health Connect active calories are shown on their own line. Which number counts toward Burned is the user's
   choice (pj_hc.burn): "max" (default for new users, saved choices are kept) the higher of logged workouts or Health Connect, "log" logged workouts only,
   "hc" Health Connect only. Never both added together, so a workout logged by hand and by a watch is not counted twice. */
(function(){
const $=id=>document.getElementById(id);
const I=d=>`<svg class="lic" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const IC={pulse:"M22 12h-4l-3 9L9 3l-3 9H2",heart:"M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z",
 steps:"M4 16v-2.4C4 11.5 3 10.5 3 8c0-2.7 1.5-6 4.5-6C9.4 2 10 3.8 10 5.5c0 3.1-2 5.7-2 8.7V16a2 2 0 1 1-4 0zM20 20v-2.4c0-2.1 1-3.1 1-5.6 0-2.7-1.5-6-4.5-6C14.6 6 14 7.8 14 9.5c0 3.1 2 5.7 2 8.7V20a2 2 0 1 0 4 0z",
 run:"M14 4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3M5 21l4-6 3 2 1 5M6 11l3-3 4 1 2 4 4 1M9 15l2-7",flame:"M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z",
 scale:"M12 3v18M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0zM8 21h8",check:"M20 6L9 17l-5-5",refresh:"M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5",
 lock:"M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",x:"M18 6L6 18M6 6l12 12",ext:"M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"};
const e=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const C=window.Capacitor;
const PLAT=(C&&C.isNativePlatform&&C.isNativePlatform()&&C.getPlatform)?C.getPlatform():"web";
/* Everything that differs between the two phones lives here. */
const PROVIDERS={
 android:{plugin:"HealthConnect",name:"Health Connect",manage:"Health Connect",phone:"phone",os:"Android",known:true,
  fit:"Works with Health Connect, including Google Fit data synced to Health Connect.",
  about:"PlateJack can read your steps, exercise sessions, active calories and weight from Health Connect, which collects them from your phone, watch and fitness apps. Read only: PlateJack never writes to Health Connect.",
  exercise:["Exercise sessions","Runs, rides, lifts and more"],
  next:"Next, Android shows the Health Connect screen where you choose what to allow. You can change this later.",
  none:"PlateJack doesn't have access to any Health Connect data. Allow it in Health Connect, or turn this off.",
  denied:"No access was given, so nothing is read. You can allow it any time from here or in Health Connect.",
  unsupported:"Health Connect isn't supported on this phone, so PlateJack can't read from it. You can still log workouts yourself.",
  noActive:"Burned uses your logged workouts. Allow active calories in Health Connect to count them instead.",
  off:"Health Connect turned off. Its data is no longer used",
  openBtn:"Open Health Connect",openFail:"Open the Health Connect app to change access"},
 ios:{plugin:"AppleHealth",name:"Apple Health",manage:"the Health app",phone:"iPhone",os:"iOS",known:false,
  fit:"Works with Apple Health, including your Apple Watch and fitness apps that share with Health.",
  about:"PlateJack can read your steps, workouts, active calories and weight from Apple Health, which collects them from your iPhone, Apple Watch and fitness apps. Read only: PlateJack never writes to Apple Health.",
  exercise:["Workouts","Runs, rides, lifts and more"],
  next:"Next, iOS shows the Apple Health screen where you choose what to allow. You can change this later in the Health app.",
  none:"No Apple Health data found for the last 30 days. If you expected some, check PlateJack's access in the Health app: tap your profile picture, then Apps, then PlateJack.",
  denied:"Nothing was read from Apple Health. You can allow access any time in the Health app.",
  unsupported:"Apple Health isn't available on this device, so PlateJack can't read from it. You can still log workouts yourself.",
  noActive:"Burned uses your logged workouts. If Apple Health has active calories, you can count them instead once PlateJack can read them.",
  off:"Apple Health turned off. PlateJack stopped reading it and deleted what it saved. To remove access fully, use the Health app",
  openBtn:"Open the Health app",openFail:"Open the Health app to change access"}};
const PV=PROVIDERS[PLAT]||null;
const HCP=PV&&C.Plugins?C.Plugins[PV.plugin]:null;
const NATIVE=!!HCP;window.PJ_HC_NATIVE=NATIVE;
window.pjHealthPlatform=()=>NATIVE?PLAT:"none";
if(!NATIVE){document.documentElement.classList.add("pjhcweb");return;} // website, or a native build without the plugin: no health UI at all
document.documentElement.classList.add("pjnative");document.documentElement.classList.add("pjhc-"+PLAT);
const HN=PV.name;

const SK="pj_hc",RK="pj_hc_real";
const st=()=>{try{return JSON.parse(localStorage.getItem(SK))||{}}catch(x){return {}}};
const put=s=>{try{localStorage.setItem(SK,JSON.stringify(s));}catch(x){}};
const set=o=>{const s=Object.assign(st(),o);put(s);return s;};
const rget=()=>{try{return JSON.parse(localStorage.getItem(RK))||{days:{},sessions:[]}}catch(x){return {days:{},sessions:[]}}};
const rput=x=>{try{localStorage.setItem(RK,JSON.stringify(x));}catch(y){}};
const on=()=>!!st().on;
const DEFAULT_BURN="max"; // new users: whichever is higher. A choice a user already saved (log / hc / max) is kept as is.
const mode=()=>({log:1,hc:1,max:1}[st().burn]?st().burn:DEFAULT_BURN);
const PLAY="https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata";
const NAMES={steps:"Steps",exercise:"Exercise sessions",activeCalories:"Active calories",weight:"Weight"};
const APPS={"com.google.android.apps.fitness":"Google Fit","com.sec.android.app.shealth":"Samsung Health","com.fitbit.FitbitMobile":"Fitbit","com.strava":"Strava","com.garmin.android.apps.connectmobile":"Garmin Connect","com.google.android.apps.healthdata":"Health Connect","com.ouraring.oura":"Oura","com.whoop.android":"WHOOP","com.google.android.apps.fitness.wear":"Fitbit","com.samsung.android.wear.shealth":"Samsung Health","com.withings.wiscale2":"Withings","com.platejack.app":"PlateJack"};
const appName=(p,n)=>APPS[p]||n||(p?"another app":HN);
const kgToLb=kg=>Math.round(kg/0.45359237*10)/10;
const fmtDate=k=>{try{const [y,m,d]=k.split("-").map(Number);return new Date(y,m-1,d).toLocaleDateString(undefined,{month:"short",day:"numeric"});}catch(x){return k;}};
const ago=()=>{const t=rget().sync;if(!t)return "not yet";const m=Math.round((Date.now()-t)/6e4);return m<1?"just now":m<60?m+" min ago":m<1440?Math.round(m/60)+" h ago":Math.round(m/1440)+" d ago";};
const say=m=>{try{toast(m);}catch(x){}};
const rerender=()=>{try{renderCap();}catch(x){}try{renderToday();}catch(x){}};

/* ---- native calls ---- */
let avail=null,notice=null,busy=false; // notice: {text, btn:"install"|"update"|"settings"|null}
async function checkAvail(){try{const a=await HCP.checkAvailability();avail=a&&a.availability||"NotSupported";}catch(x){avail="NotSupported";}return avail;}
function availNotice(a){
 if(a==="NotInstalled")return {text:"Health Connect isn't installed on this phone. Get it free from Google Play, then come back and turn this on.",btn:"install"};
 if(a==="NeedsUpdate")return {text:"Health Connect needs an update before PlateJack can read from it. Update it on Google Play, then try again.",btn:"update"};
 if(a!=="Available")return {text:PV.unsupported,btn:null};
 return null;}
async function sync(force){
 if(!on()||busy)return;const R=rget();if(!force&&R.sync&&Date.now()-R.sync<10*6e4)return;
 busy=true;
 try{const r=await HCP.readSummary({days:30});const days={};(r.days||[]).forEach(d=>{days[d.date]={steps:d.steps!=null?+d.steps:null,active:d.activeKcal!=null?+d.activeKcal:null};});
  const granted=r.granted||[];
  rput({days,sessions:(r.sessions||[]).map(s=>({date:s.date,start:s.start,min:+s.minutes||0,act:s.act||"other",title:s.title||"",app:s.app||"",appName:s.appName||"",kcal:s.activeKcal!=null?+s.activeKcal:null})),weight:r.weight?{kg:+r.weight.kg,date:r.weight.date,app:r.weight.app||"",appName:r.weight.appName||""}:null,granted,known:r.readStatusKnown!==false,sync:Date.now()});
  notice=granted.length?null:{text:PV.none,btn:"settings"};
 }catch(x){const code=x&&x.code;
  if(code==="NO_PERMISSION")notice={text:`${HN} access was turned off. Allow it again in ${PV.manage}, or turn this off.`,btn:"settings"};
  else if(code==="UNAVAILABLE"){await checkAvail();notice=availNotice(avail)||{text:`Couldn't reach ${HN}. Try again in a moment.`,btn:null};}
  else{console.warn(HN+" read failed",x);if(force)say(`Couldn't read from ${HN}. Try again`);}}
 busy=false;rerender();}

async function connect(){
 const a=await checkAvail();const n=availNotice(a);if(n){notice=n;set({on:false});rerender();return false;}
 let g;try{g=await HCP.requestHealthPermissions();}catch(x){console.warn(x);notice={text:`Couldn't open ${HN}. Try again in a moment.`,btn:null};rerender();return false;}
 const granted=(g&&g.granted)||[];
 if(!granted.length){set({on:false});notice={text:PV.denied,btn:"settings"};rerender();return false;}
 set({on:true,at:Date.now()});notice=null;await sync(true);
 say(PV.known&&granted.length<4?HN+" connected with limited access":HN+" connected");return true;}
async function disconnect(){set({on:false});try{await HCP.revokeHealthPermissions();}catch(x){}localStorage.removeItem(RK);notice=null;rerender();say(PV.off);}
const openInstall=()=>{Promise.resolve(HCP.openInstall()).catch(()=>{location.href=PLAY;});};
const openSettings=()=>{Promise.resolve(HCP.openSettings()).catch(()=>say(PV.openFail));};

document.addEventListener("visibilitychange",()=>{if(!document.hidden&&on()){notice=null;sync(false);}});
setTimeout(()=>{if(on())sync(false);},1500);

/* ---- Burned: one source, never both added ---- */
function hcDay(k){if(!on())return null;const R=rget();const d=R.days&&R.days[k];const ss=(R.sessions||[]).filter(s=>s.date===k);
 if(!d&&!ss.length)return null;return {steps:d?d.steps:null,active:d?d.active:null,sessions:ss};}
function hcBurn(k){const d=hcDay(k);return d&&d.active!=null?d.active:null;}
const _bo=burnOf;
burnOf=window.burnOf=function(k=cur){const logged=_bo(k),h=hcBurn(k);if(h==null)return logged;const m=mode();return m==="log"?logged:m==="hc"?Math.round(h):Math.max(logged,Math.round(h));};
window.pjHC={day:hcDay,burn:hcBurn,mode,logged:k=>_bo(k)};
/* Workout estimates may use the latest Health Connect / Apple Health weight when no weight is logged (read only, nothing saved). */
const _bk=bodyKg;bodyKg=window.bodyKg=function(){const v=_bk();if(v)return v;if(!on())return 0;const w=rget().weight;return w&&w.kg?w.kg:0;};
const MODES=[["max","Whichever is higher"],["log","Logged workouts"],["hc",HN]];
function burnNote(k){const h=hcBurn(k);if(h==null)return "";const L=_bo(k),m=mode();
 if(m==="log")return `Burned uses your logged workouts (${L.toLocaleString()} cal). ${HN} is shown here only.`;
 if(m==="hc")return `Burned uses ${HN} active calories (${h.toLocaleString()} cal). Logged workouts are not added on top.`;
 return `Burned uses the higher of logged workouts (${L.toLocaleString()} cal) and ${HN} (${h.toLocaleString()} cal), never both added.`;}
const actName=a=>{try{return (ACT[a]||ACT.other)[1];}catch(x){return "Workout";}};
const sessLine=s=>`${e(s.act==="other"&&s.title?s.title:actName(s.act))} · ${s.min} min${s.kcal!=null?` · ${s.kcal.toLocaleString()} cal`:""} · ${e(appName(s.app,s.appName))}`;

/* ---- Today: separate Health Connect line inside the Activity card ---- */
const _rb=renderBurnCard;renderBurnCard=window.renderBurnCard=function(){_rb.apply(this,arguments);const el=$("burnCard");if(!el)return;
 const old=$("hcRow");if(old)old.remove();
 const box=document.createElement("div");box.id="hcRow";const d=hcDay(cur);
 if(on()&&d){
  box.className="hcrow";
  box.innerHTML=`<div class="hch"><span class="hci">${I(IC.pulse)}</span><span class="hcht"><b>From ${e(HN)}</b><small>Read ${ago()}</small></span><button type="button" class="ghost hcre" aria-label="Read again">${I(IC.refresh)}</button></div>
  <div class="hcg"><div><b>${d.steps!=null?d.steps.toLocaleString():"–"}</b><span>Steps</span></div><div><b>${d.active!=null?d.active.toLocaleString():"–"}</b><span>Active cal</span></div><div><b>${d.sessions.length}</b><span>Session${d.sessions.length==1?"":"s"}</span></div></div>
  ${d.sessions.length?`<div class="hcsl">${d.sessions.map(s=>`<div>${I(IC.run)}<span>${sessLine(s)}</span></div>`).join("")}</div>`:""}
  ${burnNote(cur)?`<p class="hcn">${e(burnNote(cur))} <button type="button" class="linkb" id="hcMode">Change</button></p>`:`<p class="hcn">${e(HN)} numbers are shown here and do not change Burned.</p>`}`;
  box.querySelector(".hcre").onclick=()=>sync(true).then(()=>say("Read from "+HN));
  const hm=box.querySelector("#hcMode");if(hm)hm.onclick=()=>{try{showTab("settings");}catch(x){}setTimeout(()=>{const c=$("capCard");if(c)c.scrollIntoView({behavior:"smooth",block:"center"});},120);};}
 else if(!on()&&!st().hideRow){
  box.className="hcrow off";box.innerHTML=`<span class="hci">${I(IC.pulse)}</span><div class="hco"><b>Steps and workouts from your ${PV.phone}</b><small>Optional: read them from ${e(HN)}</small></div><button type="button" class="small" id="hcGo">Set up</button><button type="button" class="ghost hcx" aria-label="Hide">${I(IC.x)}</button>`;
  box.querySelector("#hcGo").onclick=()=>{try{showTab("settings");}catch(x){}setTimeout(()=>{const c=$("capCard");if(c)c.scrollIntoView({behavior:"smooth",block:"center"});},120);};
  box.querySelector(".hcx").onclick=()=>{set({hideRow:true});box.remove();};}
 else return;
 const anchor=el.querySelector(".bhd");if(anchor)anchor.after(box);else el.prepend(box);};

/* ---- Settings: Health Connect card ---- */
let wtAsk=false;
function weightBlock(){const R=rget(),w=R.weight;if(!w||!w.kg)return "";const lb=kgToLb(w.kg);const have=(S.weights||{})[w.date];
 if(have!=null&&Math.abs(have-lb)<0.05)return `<p class="capw">${I(IC.scale)}<span>Latest ${e(HN)} weight <b>${lb} lb</b> (${fmtDate(w.date)}) is already in your weight log.</span></p>`;
 if(wtAsk)return `<div class="capw ask">${I(IC.scale)}<span>Add <b>${lb} lb</b> for ${fmtDate(w.date)} to your weight log?${have!=null?` This replaces the ${have} lb you logged that day.`:""}</span></div><div class="capact"><button type="button" id="hcWtYes">Add to weight log</button><button type="button" class="ghost" id="hcWtNo">Cancel</button></div>`;
 return `<div class="capw">${I(IC.scale)}<span>Latest ${e(HN)} weight <b>${lb} lb</b> (${fmtDate(w.date)}, from ${e(appName(w.app,w.appName))})</span></div><button type="button" class="ghost hcwb" id="hcWtAdd">Add to weight log</button>`;}
function renderCap(){let c=$("capCard");if(!c){const L=$("sList");if(!L)return;c=document.createElement("div");c.className="card";c.id="capCard";L.after(c);}
 const isOn=on(),R=rget(),g=R.granted||[],d=hcDay(ymd(new Date()));
 const nb=notice?`<div class="hcnote"><span>${e(notice.text)}</span>${notice.btn==="install"?`<button type="button" class="small" id="hcInst">${I(IC.ext)}Get Health Connect on Google Play</button>`:notice.btn==="update"?`<button type="button" class="small" id="hcInst">${I(IC.ext)}Update Health Connect on Google Play</button>`:notice.btn==="settings"?`<button type="button" class="small" id="hcSet">${e(PV.openBtn)}</button>`:""}</div>`:"";
 c.innerHTML=`<div class="caph"><span class="capic">${I(IC.heart)}</span><span class="capt">${e(HN)}</span></div>
 <label class="tog hctog"><input type="checkbox" id="hcOn"${isOn?" checked":""}> Connect ${e(HN)}</label>
 <p class="capp hcfit">${e(PV.fit)}</p>
 <p class="capp">Optional. ${e(PV.about)}</p>
 ${nb}
 ${isOn?`<p class="capok">${I(IC.check)}Connected · read ${ago()}</p>
  ${PV.known&&g.length&&g.length<4?`<p class="capp">Allowed: ${g.map(x=>NAMES[x]||x).join(", ")}. The rest is off. <button type="button" class="linkb" id="hcSet2">Change access</button></p>`:""}
  ${d?`<div class="capws">Today</div><div class="hcg"><div><b>${d.steps!=null?d.steps.toLocaleString():"–"}</b><span>Steps</span></div><div><b>${d.active!=null?d.active.toLocaleString():"–"}</b><span>Active cal</span></div><div><b>${d.sessions.length}</b><span>Session${d.sessions.length==1?"":"s"}</span></div></div>${d.sessions.length?`<div class="hcsl">${d.sessions.map(s=>`<div>${I(IC.run)}<span>${sessLine(s)}</span></div>`).join("")}</div>`:""}`:""}
  ${weightBlock()}
  ${g.includes("activeCalories")?`<div class="capws">Count toward Burned</div><div class="hcmode">${MODES.map(([k,n])=>`<button type="button" class="${mode()===k?"on":""}" data-m="${k}">${n}</button>`).join("")}</div>
  <p class="fine capf" style="margin-top:6px!important">${e(HN)} active calories usually include workouts your watch or phone tracked, so they are never added on top of workouts you logged.</p>`:`<p class="fine capf">${e(PV.noActive)}</p>`}
  <div class="capact"><button type="button" class="ghost" id="capSync">${I(IC.refresh)}Read now</button><button type="button" class="ghost" id="hcSet3">Manage access</button></div>`:""}
 <p class="fine capf">${I(IC.lock)}Health data from ${e(HN)} stays on this ${PV.phone} and is never used for ads. If you add a weight to your weight log, it is saved like any other entry and synced when you're signed in. Turn this off any time.</p>`;
 const t=$("hcOn");t.onchange=()=>{if(t.checked){t.checked=false;openPerm();}else disconnect();};
 const bi=$("hcInst");if(bi)bi.onclick=openInstall;
 ["hcSet","hcSet2","hcSet3"].forEach(id=>{const b=$(id);if(b)b.onclick=openSettings;});
 const sy=$("capSync");if(sy)sy.onclick=()=>sync(true).then(()=>say("Read from "+HN));
 c.querySelectorAll("[data-m]").forEach(b=>b.onclick=()=>{set({burn:b.dataset.m});rerender();});
 const wa=$("hcWtAdd");if(wa)wa.onclick=()=>{wtAsk=true;renderCap();};
 const wn=$("hcWtNo");if(wn)wn.onclick=()=>{wtAsk=false;renderCap();};
 const wy=$("hcWtYes");if(wy)wy.onclick=()=>{const w=rget().weight;wtAsk=false;if(!w||!w.kg){renderCap();return;}
  if(!S.weights)S.weights={};S.weights[w.date]=kgToLb(w.kg);save();try{renderHistory();}catch(x){}renderCap();say("Weight added to your weight log");};}

/* ---- Connect sheet: explains what is read, then Android / iOS shows its own health access screen ---- */
const TYPES=[["Steps","Daily step count",IC.steps],[PV.exercise[0],PV.exercise[1],IC.run],["Active calories","Calories burned moving",IC.flame],["Weight","Your latest weigh-in",IC.scale]];
document.body.insertAdjacentHTML("beforeend",`<dialog id="hcPerm"><div class="hcpi">${I(IC.heart)}</div><h2>Connect ${e(HN)}</h2><p>PlateJack will ask to read these. It never writes to ${e(HN)}.</p>
 <div class="hcpl">${TYPES.map(([n,s,ic])=>`<div>${I(ic)}<span>${n}</span><small>${s}</small></div>`).join("")}</div>
 <p class="fine" style="text-align:left;margin:8px 0 0">${e(PV.next)}</p>
 <button type="button" id="hcpGo">Continue</button><button type="button" class="ghost" id="hcpX">Not now</button></dialog>`);
async function openPerm(){const a=await checkAvail();const n=availNotice(a);if(n){notice=n;rerender();return;}
 $("hcpGo").disabled=false;$("hcpGo").textContent="Continue";$("hcPerm").showModal();}
$("hcpX").onclick=()=>$("hcPerm").close();
$("hcpGo").onclick=()=>{const b=$("hcpGo");b.disabled=true;b.textContent="Opening "+HN+"…";
 connect().then(()=>{$("hcPerm").close();rerender();}).catch(x=>{console.warn(x);$("hcPerm").close();say("Couldn't connect to "+HN);});};

document.head.insertAdjacentHTML("beforeend",`<style id="hcsync">
.hcrow{margin:12px 0 4px;padding:12px;border-radius:16px;background:rgba(255,255,255,.035);border:1px solid rgba(var(--accrgb),.35)}
.hcrow .lic{width:16px;height:16px;flex:none}
.hch{display:flex;align-items:center;gap:8px}.hcht{flex:1;display:flex;flex-direction:column;min-width:0}.hch b{font-size:.7rem;letter-spacing:.07em;text-transform:uppercase;color:var(--acc-hi);font-weight:800;white-space:nowrap}.hch small{color:var(--muted);font-size:.68rem}.hch .pvtag{margin-left:0}
.hci{width:28px;height:28px;border-radius:9px;display:grid;place-items:center;background:rgba(var(--accrgb),.14);border:1px solid rgba(var(--accrgb),.35);color:var(--acc);flex:none}
.hcre{width:28px;height:28px;min-height:0!important;padding:0!important;display:grid;place-items:center;border-radius:9px!important}.hcre .lic{width:14px!important;height:14px!important}
.hcg{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:10px 0 8px}.hcg div{display:flex;flex-direction:column;align-items:center;padding:8px 4px;border-radius:12px;background:rgba(0,0,0,.18)}
.hcg b{font-family:"PJ Cond","Bahnschrift","Oswald",sans-serif;font-weight:650;font-size:1.3rem;font-variant-numeric:tabular-nums}.hcg span{font-size:.66rem;color:var(--muted);text-transform:uppercase;letter-spacing:.08em}
.hcbar{height:5px;border-radius:9px;background:rgba(255,255,255,.1);overflow:hidden}.hcbar i{display:block;height:100%;background:var(--acc);border-radius:9px}
.hcn{margin:7px 0 0;font-size:.72rem;color:var(--muted);line-height:1.35}
.hcrow.off{display:flex;align-items:center;gap:10px;border-style:dashed}.hco{flex:1;display:flex;flex-direction:column;min-width:0}.hco b{font-size:.86rem}.hco small{font-size:.72rem;color:var(--muted)}
.hctag{display:inline-flex;align-items:center;gap:4px;font-size:.66rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--acc-hi);padding:4px 7px;border-radius:8px;border:1px solid rgba(var(--accrgb),.4);flex:none}.hctag .lic{width:11px;height:11px}
#capCard{padding:14px}#capCard .lic{width:16px;height:16px;flex:none}
.caph{display:flex;align-items:center;gap:4px}.capt{font-family:"PJ Cond","Bahnschrift","Oswald",sans-serif;font-weight:650;text-transform:uppercase;letter-spacing:.05em;font-size:1rem}
.capp{margin:4px 0 8px;color:var(--muted);font-size:.78rem;line-height:1.4}
.caprow{display:flex;align-items:center;gap:12px;padding:10px 2px;border-top:1px solid rgba(170,185,200,.12)}.caprow .rl{flex:1;display:flex;flex-direction:column;min-width:0}.caprow b{font-size:.9rem}.caprow small{font-size:.72rem;color:var(--muted);line-height:1.3}
.capic{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;background:rgba(var(--accrgb),.12);border:1px solid rgba(var(--accrgb),.3);color:var(--acc);flex:none}.capic .lic{width:20px!important;height:20px!important}
.capok{display:flex;align-items:center;gap:4px;color:var(--acc-hi)!important;margin-top:2px}.capok .lic{width:12px!important;height:12px!important}
.cappill{display:inline-flex;align-items:center;gap:4px;padding:6px 9px;border-radius:99px;font-size:.7rem;font-weight:800;color:#fff;background:var(--grad);flex:none}.cappill .lic{width:12px!important;height:12px!important}
.capws{font-size:.7rem;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-weight:800;margin:10px 2px 6px}
.capgrid{display:grid;grid-template-columns:1fr 1fr;gap:6px}.captog{display:flex;align-items:center;gap:8px;padding:9px 10px!important;min-height:0!important;border-radius:12px!important;text-align:left;font-size:.78rem!important;font-weight:700;background:rgba(255,255,255,.04)!important;border:1px solid rgba(170,185,200,.18)!important;color:var(--text)!important;box-shadow:none!important}
.captog span{flex:1}.captog>.lic{color:var(--acc-hi)}.captog i{width:16px;height:16px;border-radius:5px;border:1.5px solid rgba(170,185,200,.4);display:grid;place-items:center}.captog.on i{background:var(--acc);border-color:var(--acc);color:#fff}.captog i .lic{width:11px!important;height:11px!important;stroke-width:3}
.captog.dim{opacity:.6}
.capw{display:flex;align-items:center;gap:6px;font-size:.74rem;color:var(--muted);margin:10px 2px 0;line-height:1.35}.capw b{color:var(--text)}.capw .lic{color:var(--acc-hi)}
.capact{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}.capact button{display:flex;align-items:center;justify-content:center;gap:6px}
.capf{display:flex;align-items:flex-start;gap:6px;text-align:left!important;margin:10px 2px 0!important}.capf .lic{width:13px!important;height:13px!important;margin-top:1px}
#hcPerm{max-width:360px;padding:20px 18px 16px;border-radius:20px}#hcPerm h2{text-align:center;margin:8px 0 6px;font-size:1.1rem}#hcPerm>p{color:var(--muted);font-size:.84rem;line-height:1.45;margin:0 0 10px;text-align:center}
.hcpi{width:48px;height:48px;margin:0 auto;border-radius:50%;display:grid;place-items:center;background:rgba(var(--accrgb),.14);color:var(--acc);border:1px solid rgba(var(--accrgb),.35)}.hcpi .lic{width:22px;height:22px}
.hcpl{display:grid;gap:6px}.hcpl div{display:grid;grid-template-columns:20px 1fr;column-gap:10px;align-items:center;padding:8px 10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(170,185,200,.14)}.hcpl .lic{grid-row:span 2;width:18px;height:18px;color:var(--acc-hi)}.hcpl span{font-weight:700;font-size:.84rem}.hcpl small{color:var(--muted);font-size:.72rem}
#hcPerm button{width:100%;margin-top:8px}
html.pjnative #hcRow .pvtag,html.pjnative #capCard .pvtag{display:none}
.capsoon{margin:0 0 6px;font-size:.74rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--acc-hi)}
.capand{font-size:.68rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);padding:5px 8px;border-radius:8px;border:1px solid rgba(170,185,200,.25);flex:none;white-space:nowrap}
.hcsl{display:grid;gap:4px;margin:0 0 6px}.hcsl div{display:flex;align-items:center;gap:8px;font-size:.78rem;padding:6px 8px;border-radius:10px;background:rgba(0,0,0,.14)}.hcsl .lic{width:14px!important;height:14px!important;color:var(--acc-hi);flex:none}
.hcx{width:28px;height:28px;min-height:0!important;padding:0!important;display:grid;place-items:center;border-radius:9px!important;flex:none}.hcx .lic{width:14px!important;height:14px!important}
.linkb{background:none!important;border:0!important;box-shadow:none!important;padding:0!important;min-height:0!important;color:var(--acc-hi)!important;font:inherit!important;font-weight:700!important;text-decoration:underline;cursor:pointer;width:auto!important}
.hctog{font-size:.92rem!important;font-weight:700;margin:10px 0 2px!important}.hcfit{margin:0 0 6px!important}
.hcnote{display:grid;gap:8px;margin:8px 0;padding:10px 12px;border-radius:12px;background:rgba(244,180,60,.08);border:1px solid rgba(244,180,60,.35);font-size:.8rem;line-height:1.4}.hcnote button{display:flex;align-items:center;justify-content:center;gap:6px}
.hcmode{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.hcmode button{min-height:0!important;padding:9px 6px!important;font-size:.74rem!important;font-weight:700;border-radius:12px!important;background:rgba(255,255,255,.04)!important;border:1px solid rgba(170,185,200,.18)!important;color:var(--text)!important;box-shadow:none!important}.hcmode button.on{background:rgba(var(--accrgb),.18)!important;border-color:var(--acc)!important}
.capw{align-items:flex-start!important;font-size:.8rem!important;margin:10px 2px 6px!important}.capw .lic{width:16px!important;height:16px!important;flex:none;margin-top:1px}.hcwb{width:100%}
#capCard .caph .capic{width:30px;height:30px;border-radius:10px}#capCard .caph{gap:10px}
</style>`);
setTimeout(()=>{renderCap();try{renderToday();}catch(x){}},60);
const _ss=window.showTab;window.showTab=showTab=function(t){_ss.apply(this,arguments);if(t==="settings")renderCap();};
})();
