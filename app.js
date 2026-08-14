const API='https://v3.football.api-sports.io';
let refreshTimer=null,lastMode=null,lastItems=[];
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const tz=()=>$('timezone').value||'Africa/Johannesburg';
const key=()=>sessionStorage.getItem('odss_key')||$('apiKey').value.trim();
function setStatus(t,c=''){const e=$('status');e.textContent=t;e.className=c}
function dateAt(i){const d=new Date(new Date().toLocaleString('en-US',{timeZone:tz()}));d.setDate(d.getDate()+i);return new Intl.DateTimeFormat('en-CA',{timeZone:tz()}).format(d)}
async function api(path){
 if(!key())throw Error('Enter your API-Football key first.');
 const r=await fetch(API+path,{headers:{'x-apisports-key':key()}});
 if(!r.ok)throw Error('API HTTP '+r.status);
 const j=await r.json();
 if(j.errors&&Object.keys(j.errors).length)throw Error(JSON.stringify(j.errors));
 return j;
}
async function response(path){const j=await api(path);return j.response||[]}
function factorial(n){let x=1;for(let i=2;i<=n;i++)x*=i;return x}
function poisson(k,l){return Math.exp(-l)*Math.pow(l,k)/factorial(k)}
function clamp(x,a,b){return Math.max(a,Math.min(b,x))}
function normalize3(a,b,c){const s=a+b+c||1;return [a/s,b/s,c/s]}
function marketOdds(odds){
 const books=[];
 for(const r of odds||[]) for(const b of r.bookmakers||[]) for(const bet of b.bets||[]){
  const n=(bet.name||'').toLowerCase();
  if(!(n.includes('match winner')||n==='1x2'||n.includes('fulltime result')))continue;
  const find=t=>(bet.values||[]).find(v=>(v.value||'').toLowerCase()===t);
  const h=find('home'),d=find('draw'),a=find('away');
  if(h&&d&&a&&+h.odd>1&&+d.odd>1&&+a.odd>1)books.push({name:b.name,h:+h.odd,d:+d.odd,a:+a.odd});
 }
 if(!books.length)return null;
 // Median odds reduces the influence of one outlier bookmaker.
 const med=k=>{const v=books.map(x=>x[k]).sort((a,b)=>a-b),m=Math.floor(v.length/2);return v.length%2?v[m]:(v[m-1]+v[m])/2}
 const h=med('h'),d=med('d'),a=med('a');
 const raw=[1/h,1/d,1/a], over=raw.reduce((x,y)=>x+y,0), p=raw.map(x=>x/over);
 return {h,d,a,p,overround:over-1,bookmakers:books.length};
}
function scoreModel(p,independent){
 // Base goal total. Independent/API forecast can move it; market direction splits it.
 const baseTotal=clamp(2.45+(independent?.goalsHome??0+independent?.goalsAway??0-2.45)*0.45,1.65,3.55);
 const direction=clamp((p[0]-p[2])*1.15,-.65,.65);
 let lh=clamp(baseTotal/2+direction*.72,.25,3.8),la=clamp(baseTotal-lh,.2,3.8);
 if(independent?.goalsHome!=null&&independent?.goalsAway!=null){
  lh=lh*.65+clamp(independent.goalsHome,.2,3.5)*.35;
  la=la*.65+clamp(independent.goalsAway,.2,3.5)*.35;
 }
 const max=7, scores=[];let mass=0;
 for(let h=0;h<=max;h++)for(let a=0;a<=max;a++){const q=poisson(h,lh)*poisson(a,la);scores.push({h,a,q});mass+=q}
 scores.forEach(x=>x.q/=mass);scores.sort((a,b)=>b.q-a.q);
 let hw=0,dr=0,aw=0,btts=0,over25=0;
 for(const x of scores){if(x.h>x.a)hw+=x.q;else if(x.h===x.a)dr+=x.q;else aw+=x.q;if(x.h&&x.a)btts+=x.q;if(x.h+x.a>=3)over25+=x.q}
 return {lh,la,scores,hw,dr,aw,btts,over25};
}
function parseIndependent(pred){
 const p=pred?.predictions?.[0]?.predictions||pred?.predictions||null;
 if(!p)return null;
 const percent=p.percent||{};
 const hp=parseFloat(percent.home),dp=parseFloat(percent.draw),ap=parseFloat(percent.away);
 let probs=null;if([hp,dp,ap].every(Number.isFinite))probs=normalize3(hp,dp,ap);
 const sc=p.goals?.home?.value??p.goals?.home??null, sa=p.goals?.away?.value??p.goals?.away??null;
 const nums=v=>{const n=parseFloat(v);return Number.isFinite(n)?n:null};
 return {probs,goalsHome:nums(sc),goalsAway:nums(sa),winner:p.winner?.name||'',advice:p.advice||'',underOver:p.under_over||'',source:'API-Football independent model'};
}
async function loadOddsForDates(dates){
 const out=new Map();
 for(let i=0;i<dates.length;i++){
  let path=`/odds?date=${dates[i]}&timezone=${encodeURIComponent(tz())}&page=1`;
  if($('league').value)path+=`&league=${$('league').value}&season=${new Date().getFullYear()}`;
  try{const rows=await response(path);for(const r of rows)if(r.fixture?.id)out.set(r.fixture.id,r)}catch(e){}
 }
 return out;
}
async function load(mode){
 stopRefresh();lastMode=mode;setStatus('Loading fixtures and market data…');
 try{
  let fixtures=[];
  if(mode==='live') fixtures=await response('/fixtures?live=all');
  else{
   const days=mode==='today'?[dateAt(0)]:Array.from({length:7},(_,i)=>dateAt(i));
   for(const d of days){
    let p=`/fixtures?date=${d}&timezone=${encodeURIComponent(tz())}`;
    if($('league').value)p+=`&league=${$('league').value}&season=${new Date().getFullYear()}`;
    fixtures.push(...await response(p));
   }
   const seen=new Set();fixtures=fixtures.filter(x=>{if(!x.fixture?.id||seen.has(x.fixture.id))return false;seen.add(x.fixture.id);return !['FT','AET','PEN','CANC','PST','ABD','AWD','WO'].includes(x.fixture.status?.short||'')});
  }
  const oddsMap=mode==='live'?new Map():await loadOddsForDates((mode==='today'?[dateAt(0)]:Array.from({length:7},(_,i)=>dateAt(i))));
  let candidates=fixtures.map(f=>({f,odds:mode==='live'?null:oddsMap.get(f.fixture.id)||null})).filter(x=>mode==='live'||x.odds);
  candidates.sort((a,b)=>new Date(a.f.fixture.date)-new Date(b.f.fixture.date));
  const max=+$('maxMatches').value||20;candidates=candidates.slice(0,max);
  setStatus(`Found ${fixtures.length} fixtures. Analyzing ${candidates.length} selected matches…`);
  const items=[];
  for(let i=0;i<candidates.length;i++){
   const x=candidates[i], o=mode==='live'?null:marketOdds([x.odds]);
   let pred=null,inj=[];
   if(mode!=='live'){
    try{pred=parseIndependent(await api(`/predictions?fixture=${x.f.fixture.id}`))}catch(e){}
    try{inj=await response(`/injuries?fixture=${x.f.fixture.id}`)}catch(e){}
   }else{
    try{const full=await response(`/fixtures?id=${x.f.fixture.id}`);x.full=full[0]}catch(e){}
   }
   const market=o;
   const mp=market?.p||[.333,.334,.333], ip=pred?.probs;
   const blend=ip?normalize3(mp[0]*.58+ip[0]*.42,mp[1]*.58+ip[1]*.42,mp[2]*.58+ip[2]*.42):mp;
   const sm=scoreModel(blend,pred);
   // Confidence is agreement + probability concentration, capped; it is not a guarantee.
   const agreement=ip?1-(Math.abs(mp[0]-ip[0])+Math.abs(mp[1]-ip[1])+Math.abs(mp[2]-ip[2]))/2:0;
   const confidence=clamp(4.8+Math.max(...blend)*4.2+agreement*1.5+(o?0.5:0),1,10);
   const top=sm.scores[0];
   const fair=[1/blend[0],1/blend[1],1/blend[2]];
   const impliedValue=market?Math.max(market.h/blend[0]-1,market.d/blend[1]-1,market.a/blend[2]-1):0;
   items.push({...x,market,pred,inj,sm,blend,confidence,fair,value:impliedValue,top});
   if(i%3===0||i===candidates.length-1)setStatus(`Analyzing ${i+1}/${candidates.length}…`);
  }
  lastItems=items;render(items,mode);setStatus(`Updated ${new Date().toLocaleTimeString()} • ${items.length} matches analyzed.`);
  schedule();
 }catch(e){setStatus('Error: '+e.message,'error')}
}
function render(items,mode){
 const min=+$('minConfidence').value||0;
 const sort=$('sort').value;
 const rows=items.filter(x=>x.confidence>=min).sort((a,b)=>sort==='value'?b.value-a.value:sort==='kickoff'?new Date(a.f.fixture.date)-new Date(b.f.fixture.date):b.confidence-a.confidence);
 const withOdds=rows.filter(x=>x.market),strong=rows.filter(x=>x.confidence>=7),value=rows.filter(x=>x.value>0.05);
 $('summary').innerHTML=[['Matches',rows.length],['With 1X2 odds',withOdds.length],['Confidence 7+',strong.length],['Value >5%',value.length],['Updated',new Date().toLocaleTimeString()]].map(x=>`<div class="stat"><div class="muted">${x[0]}</div><div class="big">${x[1]}</div></div>`).join('');
 $('matches').innerHTML=rows.map(card).join('')||`<section class="panel">No matches meet the current filters. Try lowering confidence or increasing Max matches.</section>`;
}
function pct(x){return (x*100).toFixed(1)+'%'}
function card(x){
 const f=x.f,h=f.teams?.home?.name||'Home',a=f.teams?.away?.name||'Away',st=f.fixture?.status||{},live=['1H','HT','2H','ET','BT','P','LIVE'].includes(st.short);
 const kickoff=f.fixture?.date?new Date(f.fixture.date).toLocaleString([],{weekday:'short',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';
 const top=x.top, inj=x.inj||[], miss=inj.filter(z=>(z.player?.reason||'').toLowerCase().includes('missing')).length;
 const border=x.confidence>=7?'green':x.confidence>=5.5?'amber':'';
 const score=live?`${f.goals?.home??0} : ${f.goals?.away??0}`:`${top.h}-${top.a}`;
 const label=live?'LIVE SCORE':'PREDICTED SCORE';
 const independent=x.pred?.probs?`<div class="section"><b>Independent model</b><div class="grid2"><div class="kv">Home ${pct(x.pred.probs[0])}</div><div class="kv">Draw ${pct(x.pred.probs[1])}</div><div class="kv">Away ${pct(x.pred.probs[2])}</div><div class="kv">${esc(x.pred.advice||'No advice')}</div></div></div>`:'';
 const market=x.market?`<div class="section"><b>Market consensus</b><div class="grid2"><div class="kv">${h} ${x.market.h.toFixed(2)} → fair ${x.fair[0].toFixed(2)}</div><div class="kv">Draw ${x.market.d.toFixed(2)} → fair ${x.fair[1].toFixed(2)}</div><div class="kv">${a} ${x.market.a.toFixed(2)} → fair ${x.fair[2].toFixed(2)}</div><div class="kv">Overround ${(x.market.overround*100).toFixed(1)}% • ${x.market.bookmakers} book source(s)</div></div></div>`:`<span class="badge warning">No 1X2 odds available</span>`;
 const scores=x.sm.scores.slice(0,8).map(s=>`<tr><td>${s.h}-${s.a}</td><td>${pct(s.q)}</td></tr>`).join('');
 return `<article class="match ${border}">
 <div class="matchhead"><div><div class="league">${esc(f.league?.name||'Football')} • ${esc(kickoff)}</div><div class="teams">${esc(h)} vs ${esc(a)}</div></div><div class="score">${score}<div class="muted tiny">${label}${live&&st.elapsed?` • ${st.elapsed}'`:''}</div></div></div>
 <div class="chips"><span class="chip">🎯 ${live?'LIVE':'PREDICTION'} <b>${score}</b></span><span class="chip">Confidence <b>${x.confidence.toFixed(1)}/10</b></span><span class="chip">1X2 ${pct(x.blend[0])} / ${pct(x.blend[1])} / ${pct(x.blend[2])}</span><span class="chip">BTTS ${pct(x.sm.btts)}</span><span class="chip">O2.5 ${pct(x.sm.over25)}</span>${x.value>0.05?`<span class="chip">💎 Value +${pct(x.value)}</span>`:''}${miss?`<span class="chip warning">⚠ ${miss} missing</span>`:''}</div>
 ${market}${independent}
 <div class="section"><b>Ensemble goal model</b><div class="grid2"><div class="kv">Expected home goals <b>${x.sm.lh.toFixed(2)}</b></div><div class="kv">Expected away goals <b>${x.sm.la.toFixed(2)}</b></div></div></div>
 <details class="section"><summary>Top exact-score probabilities</summary><table class="scoretable"><tr><th>Score</th><th>Probability</th></tr>${scores}</table></details>
 ${inj.length?`<details class="section"><summary>Availability (${inj.length})</summary><div class="tiny">${inj.slice(0,12).map(z=>`${esc(z.player?.name||'Player')} — ${esc(z.player?.reason||z.player?.type||'Unavailable')}`).join('<br>')}</div></details>`:''}
 ${x.pred?.underOver?`<p class="tiny"><b>API model total:</b> ${esc(x.pred.underOver)} • ${esc(x.pred.winner||'')}</p>`:''}
 </article>`;
}
function schedule(){const sec=+$('refresh').value;if(!sec)return;refreshTimer=setTimeout(()=>{if(lastMode)load(lastMode)},sec*1000)}
function stopRefresh(){if(refreshTimer){clearTimeout(refreshTimer);refreshTimer=null}}
$('apiKey').addEventListener('change',()=>{const k=$('apiKey').value.trim();if(k)sessionStorage.setItem('odss_key',k)});
$('upcomingBtn').onclick=()=>load('upcoming');$('todayBtn').onclick=()=>load('today');$('liveBtn').onclick=()=>load('live');$('stopBtn').onclick=()=>{stopRefresh();setStatus('Auto refresh stopped.')};
setInterval(()=>{$('clock').textContent=new Date().toLocaleString()},1000);
