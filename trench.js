"use strict";
const Trench={mount(root,data,getInvert,getRoad){
'use strict';
const get=id=>root.querySelector("[data-xs="+id+"]");
const P=data;
const keys=['width','bed','cover','cap','slope'];
let demo=false, atRoad=false, ROAD=null, coverRoad=0;
const fmt=(x,n=0)=>Number(x).toFixed(n).replace('.',',');
const mm=x=>fmt(x)+' mm';
const metros=x=>fmt(x,2)+' m';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function readNumber(id){
 const raw=get(id).value.trim();
 if(!raw)return null;
 if(!/^\d+(?:[.,]\d+)?$/.test(raw))return NaN;
 return Number(raw.replace(',','.'));
}
function read(){
 let v=Object.fromEntries(keys.map(k=>[k,readNumber(k)]));
 if(Object.values(v).some(x=>x!==null&&!Number.isFinite(x)))return {error:'Bruk ikke-negative tall, for eksempel 1,5 for sidehelning.'};
 if(Object.values(v).some(x=>x===null))return {error:'Angi alle fem grøftemålene for å tegne grøfta.'};
 if(v.width<=P.odMm)return {error:'Bunnbredden må være større enn rørets utvendige diameter.'};
 if(v.bed<=0||v.cover<=0||v.cap<=0)return {error:'Fundament, overdekning og laget over rørtopp må være større enn null.'};
 if(v.cover<v.cap)return {error:'Laget over rørtopp kan ikke være tykkere enn total overdekning.'};
 if(v.width>12000||Math.max(v.bed,v.cover,v.cap)>12000||v.slope>5)return {error:'Utenfor pilotens område (12 m eller sidehelning 1:5).'};
 return {d:{...v,depth:v.bed+P.odMm+v.cover,clear:(v.width-P.odMm)/2,topWidth:v.width+2*v.slope*(v.bed+P.odMm+v.cover)}};
}
function svg(st,bunn,d){
 const A=[];
 const num=x=>Number(x.toFixed(3));
 const add=s=>A.push(s);
 const line=(x,y,X,Y,sw=1,p='')=>add('<line x1="'+num(x)+'" y1="'+num(y)+'" x2="'+num(X)+'" y2="'+num(Y)+'" stroke-width="'+sw+'" '+p+'/>');
 const text=(x,y,s,o={})=>add('<text x="'+num(x)+'" y="'+num(y)+'" font-size="'+(o.size||13)+'" text-anchor="'+(o.anchor||'start')+'" '+(o.heavy?'font-weight="700" ':'')+(o.halo?'stroke="#fff" stroke-width="4" paint-order="stroke fill" ':'')+'>'+esc(s)+'</text>');
 const circ=(x,y,r,f='#fff',sw=1)=>add('<circle cx="'+num(x)+'" cy="'+num(y)+'" r="'+num(r)+'" stroke-width="'+sw+'" fill="'+f+'"/>');
 const polygon=(pts,fill,sw=1)=>add('<polygon points="'+pts.map(p=>p.map(num).join(',')).join(' ')+'" fill="'+fill+'" stroke-width="'+sw+'"/>');
 const tick=(x,y)=>line(x-3,y+3,x+3,y-3,1.1);
 const dimH=(x,X,y,start,label)=>{line(x,start,x,y+5,.65);line(X,start,X,y+5,.65);line(x,y,X,y,.75);tick(x,y);tick(X,y);text((x+X)/2,y-5,label,{anchor:'middle',halo:true});};
 const dimV=(x,y,Y,label,start,ty=(y+Y)/2+4)=>{line(start,y,x+5,y,.6);line(start,Y,x+5,Y,.6);line(x,y,x,Y,.75);tick(x,y);tick(x,Y);if(Math.abs(ty-(y+Y)/2)>8){line(x,(y+Y)/2,x+8,ty-4,.6);}text(x+10,ty,label,{halo:true});};
 add('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 596" width="900" height="596" role="img" aria-label="Målsatt tverrsnitt" font-family="Arial,Helvetica,sans-serif">');
 add('<title>Grøftetverrsnitt</title><desc>Rørmål fra IFC. Ved angitte grøftemål vises disse med målstreker og kilde.</desc>');
 add('<defs><pattern id="groft-bed" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M -1 1 L 1 -1 M 0 7 L 7 0 M 6 8 L 8 6" stroke="#787878" stroke-width=".8" fill="none"/></pattern><pattern id="groft-zone" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r=".7" fill="#777"/></pattern></defs>');
 add('<rect width="900" height="596" fill="white"/><g stroke="#151515" fill="#151515">');
 // Text inherits fill but not line stroke.
 add('<style>text{stroke:none}text[paint-order]{stroke:#fff}</style>');
 line(38,31,862,31,3);text(39,51,'VA  /  PROSJEKTERINGSKONTROLL', {size:12,heavy:true});
 text(39,80,P.name+'  ·  Grøftetverrsnitt',{size:25,heavy:true});
 text(39,102,'Snitt ved '+metros(st)+' fra IFC-start  ·  '+P.material+'  ·  Ø'+P.idMm+' innv.',{size:13});
 text(861,51,'KONTROLLSKISSE',{size:12,heavy:true,anchor:'end'});
 line(39,113,861,113,.75);
 if(d){
  const cx=336, gy=164, sy=Math.min(455/d.topWidth,273/d.depth), bottom=gy+d.depth*sy;
  const r=P.odMm*sy/2, ry=bottom-d.bed*sy-r, bed=bottom-d.bed*sy, crown=ry-r, cap=crown-d.cap*sy;
  const half=y=>(d.width/2+d.slope*(bottom-y)/sy)*sy;
  const L=y=>cx-half(y),R=y=>cx+half(y);
  polygon([[L(gy),gy],[R(gy),gy],[R(bottom),bottom],[L(bottom),bottom]],'#f6f6f6',1.15);
  polygon([[L(cap),cap],[R(cap),cap],[R(bed),bed],[L(bed),bed]],'url(#groft-zone)',.85);
  polygon([[L(bed),bed],[R(bed),bed],[R(bottom),bottom],[L(bottom),bottom]],'url(#groft-bed)',.95);
  line(54,gy,616,gy,1.5);dimH(L(gy),R(gy),143,gy,'Toppbredde '+mm(d.topWidth));
  text(55,gy-6,'Valgt nivå',{size:11,halo:true});
  line(cx,gy+6,cx,bottom+10,.85,'stroke-dasharray="7 4"');
  circ(cx,ry,r,'#eee',1.55);circ(cx,ry,sy*P.idMm/2,'#fff',1.2);
  const step=Math.max(16,r*1.15);
  const invY=ry+sy*P.idMm/2;
  const ri=r*P.idMm/P.odMm;
  const noteX=56;
  let pipeNotes=Math.min(335,Math.max(215,ry));
  const pipeTips=[[cx-ri*.78,ry-ri*.626,'Ø'+P.idMm+' innv. (mm)'],[cx-r*.78,ry+r*.626,'Ø'+P.odMm+' utv. (mm)'],[cx,invY,'Bunn innvendig kote '+fmt(bunn,3)]];
  pipeTips.forEach(([sx,Y,label],k)=>{
   const tY=pipeNotes+18*k;
   line(sx,Y,153,tY-4,.75);line(153,tY-4,noteX,tY-4,.75);
   circ(sx,Y,1.6,'#151515',.5);
   text(noteX,tY-7,label,{size:12,halo:true});
  });
  const dwLeft=L(bottom), dwRight=R(bottom);
  dimH(dwLeft,dwRight,bottom+23,bottom,'Bunnbredde '+mm(d.width));
  const midy=(gy+cap)/2;
  if(d.slope!==0&&R(midy)>cx+step){
   line(R(midy),midy,Math.min(590,R(midy)+14),midy-12,.65);
   text(Math.min(590,R(midy)+14),midy-15,'1 : '+fmt(d.slope,2),{size:12,halo:true});
  }else text(dwRight+5,bottom+42,'Sider 1 : '+fmt(d.slope,2),{size:12,halo:true});
  // Dimension lines use actual section ordinates; crowded text is lifted via a short leader.
  const y0=gy+19, y1=Math.max(y0+22,(gy+crown)/2), y2=Math.max(y1+21,(cap+crown)/2),y3=Math.max(y2+23,(bed+bottom)/2);
  dimV(642,gy,bottom,'Totaldybde '+mm(d.depth),R(bottom),y0);
  dimV(657,gy,crown,'Overdekning '+mm(d.cover),Math.max(R(gy),cx+r),y1);
  dimV(670,cap,crown,'Lag over rørtopp '+mm(d.cap),Math.max(R(cap),cx+r),y2);
  dimV(683,bed,bottom,'Fundament '+mm(d.bed),Math.max(R(bed),R(bottom)),y3);
  text(55,490,'Nominell plass per side: '+mm(d.clear)+'  ·  Rørvegg: '+mm((P.odMm-P.idMm)/2),{size:12});
 }else{
  const cx=342, cy=301, r=103, ri=r*P.idMm/P.odMm;
  line(cx,177,cx,430,.75,'stroke-dasharray="6 4"');
  line(214,cy,463,cy,.75,'stroke-dasharray="6 4"');
  circ(cx,cy,r,'#eee',1.8);circ(cx,cy,ri,'white',1.2);
  line(cx-ri,cy,cx+ri,cy,.75);tick(cx-ri,cy);tick(cx+ri,cy);
  text(cx,cy-6,'Ø'+P.idMm+' mm',{anchor:'middle',halo:true});
  dimH(cx-r,cx+r,453,cy,'Ø'+P.odMm+' mm utvendig');
  line(cx,cy+ri,498,379,.8);circ(cx,cy+ri,2,'#151515');text(508,382,'Bunn innvendig kote '+fmt(bunn,3),{halo:true});
  text(520,216,'Grøft: ingen mål angitt',{heavy:true,size:16});text(520,238,'Rørvegg: '+mm((P.odMm-P.idMm)/2));text(520,260,'Rørprofil kontrollert mot IFC-geometrien');
 }
 line(39,509,861,509,.75);
 text(39,530,'KILDE · '+P.source+' · IFC-eksport '+P.exported.replace('T',' '),{size:11});
 text(39,550,atRoad?('REFERANSE · '+ROAD.model+' · eksport '+ROAD.export+' · vertikal overdekning '+mm(coverRoad)+(demo?' · øvrige grøftemål er fiktive.':'')):(d?(demo?'FIKTIVE EKSEMPELMÅL · ikke et prosjektforslag. Måltall for rør kommer fra IFC.':'INNDATA · grøftemål angitt av bruker; rørmål fra IFC.'):'Ingen grøftebredde, lagtykkelse eller overdekning er antatt.'),{heavy:true,size:11});
 text(39,569,'Rørmål gjelder ordinært tverrsnitt, ikke skråskjærte ender. Ikke arbeidsgrunnlag.',{size:11});
 text(861,569,'01 / SNITT',{anchor:'end',size:11,heavy:true});
 add('</g></svg>');return A.join('');
}
function update(){
 let st=atRoad?ROAD.s:Math.min(P.lenPlan,Number(get('station').value));
 const bunn=getInvert(st);
 get('stationRead').textContent=metros(st)+' / '+metros(P.lenPlan)+' · innv. bunn kote '+fmt(bunn,3)+(atRoad?' · slitelag kote '+fmt(ROAD.z,3):'');
 get('station').setAttribute('aria-valuetext',metros(st));
 const {d,error}=read();
 const road=getRoad(st);get('from-road').disabled=!road;
 get('road-status').textContent=road?"Slitelag: "+road.model+" ved valgt stasjon.":"Ingen entydig veg- og rørtoppkote ved valgt stasjon.";
 
 get('sheet').innerHTML=svg(st,bunn,d);
 get('status').textContent=(atRoad?ROAD.model+': '+mm(coverRoad)+' i modellens høydegrunnlag. '+(demo?'Øvrige grøftemål er fiktive. ':''):'')+(error||(atRoad?'Vegsiden er tegnet skjematisk.':demo?'Fiktive grøftemål. Ikke hentet fra kundetegning.':'Tegningen er oppdatert med dine forutsetninger.'));
}
for(const id of keys)get(id).addEventListener('input',()=>{if(id==='cover')atRoad=false;update();});
get('station').addEventListener('input',()=>{if(atRoad){atRoad=false;get('cover').value='';}update();});
get('from-road').addEventListener('click',()=>{
 const ref=getRoad(Number(get('station').value));
 if(!ref)return;
 ROAD=ref;coverRoad=Math.round((ROAD.z-ROAD.crown)*1000);atRoad=true;
 get('cover').value=String(coverRoad);update();
});
get('example').addEventListener('click',()=>{atRoad=false;demo=true;[1700,150,1150,300,1.25].forEach((n,i)=>get(keys[i]).value=String(n).replace('.',','));update();});
get('clear').addEventListener('click',()=>{atRoad=false;demo=false;keys.forEach(k=>get(k).value='');update();});
get('export').addEventListener('click',()=>{
 const data=get('sheet').innerHTML;
 const url=URL.createObjectURL(new Blob([data],{type:'image/svg+xml;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=P.name.replace(/[^a-z0-9_-]/gi,'_')+'_Groftesnitt_'+Number(get('station').value).toFixed(2).replace('.','_')+'m.svg';
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
});
get('station').max=P.lenPlan;
get('station').step='any';
get('station').value=Math.min(P.lenPlan, P.lenPlan/2);
update();
return {
 station(s){if(atRoad)get('cover').value='';atRoad=false;get('station').value=Math.min(P.lenPlan,Math.max(0,s));update();},
 roadChanged(){if(atRoad)get('cover').value='';atRoad=false;update();}
};

}};
