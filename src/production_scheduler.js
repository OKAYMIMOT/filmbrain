const iso=d=>d.toISOString().slice(0,10), z=n=>String(n).padStart(2,'0');
function plus(time,minutes){const [h,m]=String(time).split(':').map(Number),v=h*60+m+minutes;return `${z(Math.floor(v/60)%24)}:${z(v%60)}`}
function minus(time,minutes){return plus(time,1440-minutes)}
function dayOf(value){const n=Number(value);return Number.isFinite(n)&&n>0?n:null}
function scheduleProduction(scenes,o={}){
  if(!scenes.length)throw new Error('Add a storyboard, shot list, or schedule file first. A screenplay is optional.');
  const warnings=[], hinted=scenes.some(s=>dayOf(s.day_hint)); let buckets=[];
  if(hinted){const map=new Map();for(const s of scenes){const n=dayOf(s.day_hint)||Math.max(1,...map.keys(),0);if(!map.has(n))map.set(n,[]);map.get(n).push(s)}buckets=[...map].sort((a,b)=>a[0]-b[0]).map(([hint,items])=>({hint,items}))}
  else {const map=new Map();for(const s of scenes){const k=`${s.location||'Location TBD'}|${/NIGHT/i.test(s.tod||'')?'night':'day'}`;if(!map.has(k))map.set(k,[]);map.get(k).push(s)}buckets=[...map.values()].map(items=>({hint:null,items}))}
  let date=new Date(`${o.startDate||iso(new Date())}T00:00:00Z`);const days=[];
  for(let di=0;di<buckets.length;di++){
    const {hint,items}=buckets[di];if(o.skipWeekends!==false)while([0,6].includes(date.getUTCDay()))date=new Date(date.getTime()+86400000);
    const n=di+1, groups=[];for(const s of items){const key=`${(s.location||'Location TBD').toUpperCase()}|${/NIGHT/i.test(s.tod||'')?'night':'day'}`;let g=groups.find(x=>x.key===key);if(!g){g={key,location:s.location||'Location TBD',type:/NIGHT/i.test(s.tod||'')?'NIGHT':'DAY',scenes:[]};groups.push(g)}g.scenes.push(s)}
    const crewCall=o.crewCall||'07:00';let clock=crewCall,elapsed=0,lunch=false;const events=[{kind:'Production Call',start:o.productionCall||minus(crewCall,60),end:o.productionCall||minus(crewCall,60)},{kind:'Breakfast RTS',start:minus(crewCall,30),end:minus(crewCall,30)},{kind:'General Crew Call',start:crewCall,end:crewCall}];
    const lunchIfDue=()=>{if(!lunch&&elapsed>=330){const start=clock<'12:00'?'12:00':clock;events.push({kind:'Lunch',start,end:plus(start,60)});elapsed+=60;clock=plus(start,60);lunch=true}};
    for(const [gi,g] of groups.entries()){
      lunchIfDue();
      if(gi&&groups[gi-1].location!==g.location){events.push({kind:'Company Move',start:clock,end:plus(clock,30),location:g.location});clock=plus(clock,30);elapsed+=30}
      const first=clock,setup=15;events.push({kind:'SET',start:clock,end:plus(clock,setup),location:g.location,type:g.type,sceneNumbers:g.scenes.map(s=>s.number)});clock=plus(clock,setup);elapsed+=setup;
      const frames=g.scenes.reduce((n,s)=>n+(Array.isArray(s.frames)?s.frames.length:1),0),shoot=Math.max(30,Math.ceil(frames*10/15)*15),shootStart=clock;clock=plus(clock,shoot);elapsed+=shoot;
      events.push({kind:'SHOOT',start:shootStart,end:clock,location:g.location,type:g.type,sceneNumbers:g.scenes.map(s=>s.number),scenes:g.scenes});
      lunchIfDue();
    }
    if(!lunch){const start=clock<'12:00'?'12:00':clock;events.push({kind:'Lunch',start,end:plus(start,60)});clock=plus(start,60);}
    events.push({kind:'Camera Wrap',start:clock,end:clock});events.push({kind:'Crew Out',start:plus(clock,30),end:plus(clock,60)});
    const flat=items,locations=[...new Set(flat.map(s=>s.location||'Location TBD'))],cast=[...new Set(flat.flatMap(s=>s.characters||[]))];
    for(const s of flat){if(!s.location||s.location==='Location TBD')warnings.push(`Scene ${s.number}: confirm location.`);if(!s.characters?.length)warnings.push(`Scene ${s.number}: confirm cast.`);if(!s.tod)warnings.push(`Scene ${s.number}: confirm time of day.`)}
    const mins=t=>{const [h,m]=t.split(':').map(Number);return h*60+m};
    const span=(mins(events.at(-1).end)-mins(events[0].start)+1440)%1440;
    days.push({number:n,storyboardDay:hint,date:iso(date),type:groups.some(g=>g.type==='NIGHT')?'MIXED':(groups[0]?.type||'DAY'),locations,scenes:flat.map(s=>s.number),cast,eighths:0,timing:{totalHours:Math.round(span/6)/10,companyMoves:Math.max(0,locations.length-1)},events});
    date=new Date(date.getTime()+86400000);
  }
  return {days,warnings,source:'production attachments',estimated:true};
}
module.exports={scheduleProduction,plus};
