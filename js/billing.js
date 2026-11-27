/* PlateJack Pro billing (Google Play Billing through RevenueCat, Android app only).
   OFF by default. This file does nothing at all unless ALL of these are true:
     1. it runs inside the native Android app (Capacitor) with the RevenueCat "Purchases" plugin,
     2. BILLING_ENABLED below is true,
     3. RC_ANDROID_KEY below holds the RevenueCat public Android SDK key (starts with "goog_"),
     4. PRO_ON_SALE in index.html is true (otherwise a purchase could not unlock anything).
   While any of these is false the Membership card and Pro sheet look exactly as before and no buy button exists.
   RevenueCat setup: entitlement "pro"; default (current) offering with products pro_monthly ($4.99/mo) and
   pro_yearly ($39.99/yr). Shown prices come from Google Play (localized) and fall back to PRO_PRICES. */
(function(){
"use strict";
const BILLING_ENABLED=false;          // flip to true only when Play subscriptions and RevenueCat are set up
const RC_ANDROID_KEY="";              // RevenueCat > Project > API keys > public Android SDK key ("goog_..."). Public key, safe in the app. Never put a secret key here.
const ENTITLEMENT="pro";
const PRODUCTS={month:"pro_monthly",year:"pro_yearly"};
const FALLBACK={month:"$4.99",year:"$39.99"};
const PKG="com.platejack.app";

const C=window.Capacitor;
const ANDROID=!!(C&&C.isNativePlatform&&C.isNativePlatform()&&C.getPlatform&&C.getPlatform()==="android");
const P=ANDROID&&C.Plugins?C.Plugins.Purchases:null;
const ON=!!(BILLING_ENABLED&&RC_ANDROID_KEY&&ANDROID&&P&&window.PRO_ON_SALE===true);
window.PJBilling={enabled:ON};
if(!ON)return;

const $=id=>document.getElementById(id);
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const say=m=>{try{if(typeof toast==="function")toast(m);}catch(e){}};
let ready=false,busy=false,pkgs={month:null,year:null},mgmtURL=null,activeProduct=null;

const planPrice=k=>{const p=pkgs[k]&&pkgs[k].product;if(p&&p.priceString)return p.priceString;const pp=(typeof PRO_PRICES==="object"&&PRO_PRICES)||{};return pp[k]||FALLBACK[k];};
const manageURL=()=>mgmtURL||("https://play.google.com/store/account/subscriptions?package="+PKG+(activeProduct?"&sku="+encodeURIComponent(String(activeProduct).split(":")[0]):""));
function openManage(){try{location.href=manageURL();}catch(e){}}

/* Apply the "pro" entitlement to S.pro and save. */
function apply(info){
 try{const ent=info&&info.entitlements&&info.entitlements.active&&info.entitlements.active[ENTITLEMENT];
  mgmtURL=(info&&info.managementURL)||null;
  const had=!!S.pro;
  if(ent){activeProduct=ent.productIdentifier||null;S.pro={src:"google_play",product:ent.productIdentifier||"",exp:ent.expirationDate||null,renews:!!ent.willRenew,checked:new Date().toISOString()};}
  else{activeProduct=null;delete S.pro;}
  save();
  if(had!==!!S.pro){try{if(typeof renderAll==="function")renderAll();}catch(e){}}else{try{renderPro();}catch(e){}}
  paintSheet();
 }catch(e){console.warn("billing apply",e);}}

function pick(off){pkgs={month:null,year:null};const list=(off&&off.availablePackages)||[];
 for(const p of list){const id=String((p.product&&p.product.identifier)||"").split(":")[0];
  if(id===PRODUCTS.month||(!pkgs.month&&p.packageType==="MONTHLY"))pkgs.month=p;
  if(id===PRODUCTS.year||(!pkgs.year&&p.packageType==="ANNUAL"))pkgs.year=p;}}

async function start(){
 try{await P.configure({apiKey:RC_ANDROID_KEY});ready=true;}catch(e){console.warn("billing configure",e);return;}
 try{P.addCustomerInfoUpdateListener(info=>apply(info));}catch(e){}
 try{const r=await P.getCustomerInfo();apply(r&&r.customerInfo);}catch(e){console.warn("billing customerInfo",e);}
 await loadOfferings();}
async function loadOfferings(){try{const o=await P.getOfferings();pick(o&&o.current);}catch(e){console.warn("billing offerings",e);}paintSheet();try{renderPro();}catch(e){}}

async function buy(k){
 if(busy)return;if(!ready){say("Google Play isn't ready yet. Try again in a moment.");return;}
 if(!pkgs[k])await loadOfferings();
 if(!pkgs[k]){say("Pro plans couldn't load from Google Play. Check your connection and try again.");return;}
 busy=true;paintSheet();
 try{const r=await P.purchasePackage({aPackage:pkgs[k]});apply(r&&r.customerInfo);if(S.pro){say("Welcome to PlateJack Pro");try{$("pay").close();}catch(e){}}}
 catch(e){if(!(e&&(e.userCancelled||(e.code+"")==="1"||/cancel/i.test(e.message||""))))say("The purchase didn't go through. You were not charged.");}
 finally{busy=false;paintSheet();}}

async function restore(){
 if(busy)return;if(!ready){say("Google Play isn't ready yet. Try again in a moment.");return;}
 busy=true;paintSheet();
 try{const r=await P.restorePurchases();apply(r&&r.customerInfo);say(S.pro?"Pro restored":"No Pro subscription found for this Google account");}
 catch(e){say("Couldn't restore purchases. Try again later.");}
 finally{busy=false;paintSheet();}}

/* ---------- UI (only when enabled) ---------- */
document.head.insertAdjacentHTML("beforeend",`<style>
#payBuy .pbtn{display:flex;justify-content:space-between;align-items:center;width:100%;margin-top:8px}
#payBuy .pbtn small{font-weight:500;opacity:.85}
#payBuy .plink{display:block;width:100%;margin-top:8px;background:none;border:0;color:var(--a1,#f08a24);font-weight:600;min-height:40px;cursor:pointer}
#payBuy .fine{text-align:left;margin:10px 0 0}
#proCard .prolinks{display:flex;gap:8px;margin-top:8px}#proCard .prolinks button{flex:1}
</style>`);

function paintSheet(){const d=$("pay");if(!d)return;
 const h=d.querySelector(".phero h2"),sub=d.querySelector(".phero h2+div"),secs=d.querySelectorAll(".paysec");
 const pro=!!S.pro;
 if(h)h.textContent=pro?"You have PlateJack Pro":"Get PlateJack Pro";
 if(sub)sub.textContent=pro?"Thanks for supporting PlateJack. Everything below is unlocked.":"Everything you use today stays free. Pro adds power tools on top.";
 if(secs[1])secs[1].textContent=pro?"Included in your Pro":"What Pro adds";
 const pp=$("payPrice");if(pp)pp.style.display="none";
 let b=$("payBuy");if(!b){b=document.createElement("div");b.id="payBuy";(pp||$("payClose")).after(b);}
 const dis=busy?" disabled":"";
 b.innerHTML=pro
  ?`<p class="fine">Your subscription is billed through Google Play. You can cancel or change it in Google Play at any time.</p>
    <button type="button" class="ghost pbtn" data-bill="manage"${dis}><span>Manage subscription</span></button>`
  :`<button type="button" class="pbtn" data-bill="year"${dis}><span>Yearly</span><small>${esc(planPrice("year"))} / year</small></button>
    <button type="button" class="ghost pbtn" data-bill="month"${dis}><span>Monthly</span><small>${esc(planPrice("month"))} / month</small></button>
    <button type="button" class="plink" data-bill="restore"${dis}>Restore purchases</button>
    <p class="fine">Billed through Google Play. Your subscription renews automatically until you cancel. Cancel anytime in Google Play at least 24 hours before it renews. <a href="#" data-bill="manage">Manage subscription</a></p>`;
 const c=$("payClose");if(c)c.textContent=pro?"Done":"Not now";}

function paintCard(){const c=$("proCard");if(!c)return;
 if(S.pro){c.innerHTML=`<h2><span class="probadge">PRO</span> PlateJack Pro</h2><p class="muted" style="margin:0 0 10px">Your Pro membership is active. It is billed through Google Play.</p>
  <div class="prolinks"><button type="button" class="ghost" data-bill="manage">Manage subscription</button><button type="button" class="ghost" data-bill="restore">Restore purchases</button></div>`;return;}
 c.innerHTML=`<h2>Your plan: Free</h2><p class="muted" style="margin:0 0 10px">Tracking, scanning, every recipe and all ready-made plans stay free. <b>PlateJack Pro</b> adds more photo scans, Budget Mode, full Insights and the full Jack Coach.</p>
  <button type="button" id="proBuy" style="width:100%">Get Pro from ${esc(planPrice("month"))} / month</button>
  <div class="prolinks"><button type="button" class="ghost" id="proSee">See what Pro adds</button><button type="button" class="ghost" data-bill="restore">Restore purchases</button></div>`;
 $("proBuy").onclick=()=>openPay("settings");$("proSee").onclick=()=>openPay("settings");}

const _rp=window.renderPro;
if(typeof _rp==="function")window.renderPro=function(){_rp.apply(this,arguments);try{paintCard();}catch(e){}};

/* Old "coming soon" labels on lock buttons read as an offer while billing is live. */
function relabel(){document.querySelectorAll("[data-pay]").forEach(b=>{if(b.textContent.trim()==="Pro, coming soon")b.textContent="Get Pro";});
 const w=$("whyGo");if(w&&w.textContent!=="See Pro plans")w.textContent="See Pro plans";}

document.addEventListener("click",e=>{const t=e.target.closest("[data-bill]");if(!t)return;e.preventDefault();const k=t.dataset.bill;
 if(k==="month"||k==="year")buy(k);else if(k==="restore")restore();else if(k==="manage")openManage();});
paintSheet();try{renderPro();}catch(e){}relabel();
try{new MutationObserver(()=>relabel()).observe(document.body,{childList:true,subtree:true});}catch(e){}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&ready)P.getCustomerInfo().then(r=>apply(r&&r.customerInfo)).catch(()=>{});});
window.PJBilling={enabled:true,buy,restore,manage:openManage,refresh:loadOfferings,get ready(){return ready;}};
start();
})();
