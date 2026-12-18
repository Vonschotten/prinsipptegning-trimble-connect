"use strict";
const LengthProfile=(()=>{
 const fmt=(x,n=2)=>x.toLocaleString("nb-NO",{minimumFractionDigits:n,maximumFractionDigits:n});
 const esc=x=>String(x).replace(/[&<>"']/g,v=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[v]));
 const NS="http://www.w3.org/2000/svg";
 const fin=Number.isFinite;
 const ext=g=>{
  if(typeof g!=="string")return "";
  if(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(g)) return g.toLowerCase();
  if(!/^[0-3][0-9A-Za-z_$]{21}$/.test(g)) return "";
  let b=0n;for(const c of g)b=b*64n+BigInt("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$".indexOf(c));
  return b.toString(16).padStart(32,"0").replace(/^(........)(....)(....)(....)(............)$/,"$1-$2-$3-$4-$5");
 };
 const safe=v=>typeof v==="string"&&v.length>0&&v.length<400;
 function check(d){
  if(d?.format!=="va-lengdeprofil/1"||!safe(d.name)||!safe(d.va)||!safe(d.vaExport)||!safe(d.basis)||!ext(d.pipe)||!ext(d.line)||d.pipe===d.line||!Array.isArray(d.axis)||d.axis.length<2||d.axis.length>10000||d.axis[0][0]!==0)throw Error("Ugyldig profilfil.");
  if(d.axis.some((a,i)=>!Array.isArray(a)||a.length!==2||!a.every(fin)||Math.abs(a[1])>1e5||(i>0&&a[0]<=d.axis[i-1][0]))) throw Error("Profilaksen er ugyldig.");
  const L=d.axis.at(-1)[0];
  const valid=rs=>Array.isArray(rs)&&rs.length<100000&&rs.every(r=>Array.isArray(r)&&r.length===4&&r.every(fin)&&r[0]>=-1e-5&&r[0]<r[1]&&r[1]<=L+1e-5&&r.slice(2).every(z=>Math.abs(z)<1e5));
  if(!valid(d.crown)||!d.crown.length||!Array.isArray(d.roads)||d.roads.length>25||!Array.isArray(d.terrain)||d.terrain.length>25)throw Error("Ugyldige profilkurver.");
  for(const m of [...d.roads,...d.terrain]) if(!safe(m.name)||!safe(m.file)||!valid(m.segments))throw Error("Ugyldig profilgrunnlag.");
  if(d.trench!=null){
   const t=d.trench;
   if(!safe(t.material)||![t.idMm,t.odMm].every(Number.isFinite)||t.idMm<=0||t.idMm>=t.odMm||t.odMm>12000)throw Error("Ugyldige tverrsnittsmål.");
  }
  return d;
 }
 function split(rs){
  const lines=[];
  for(const [a,b,z0,z1] of rs){
   const l=lines.at(-1),p=l?.at(-1);
   if(p&&Math.abs(p[0]-a)<0.00001&&Math.abs(p[1]-z0)<.001) l.push([b,z1]);
   else lines.push([[a,z0],[b,z1]]);
  }
  return lines;
 }
 const val=(r,s)=>r[2]+(s-r[0])/(r[1]-r[0])*(r[3]-r[2]);
 const at=(rs,s)=>{
  const tz=rs.filter(r=>r[0]-1e-7<=s&&r[1]+1e-7>=s).map(r=>val(r,s));
  return tz.length&&Math.max(...tz)-Math.min(...tz)<.001?tz[0]:null;
 };
 function cover(rs,top){
  let best=null;
  for(const r of rs) for(const p of top){
   const a=Math.max(r[0],p[0]),b=Math.min(r[1],p[1]);
   if(b-a<1e-7)continue;
   for(const s of [a,b]){
    const z=val(r,s),c=val(p,s);
    if(!best||z-c<best[0])best=[z-c,s,z,c];
   }
  }
  return best;
 }
 function draw(d,road,alt,ground){
  const all=[d.crown,...d.roads.map(r=>r.segments),ground?.segments||[]];
  const values=[...d.axis.map(p=>p[1])];
  for(const a of all)for(const r of a)values.push(r[2],r[3]);
  let lo=Infinity,hi=-Infinity;for(const v of values){lo=Math.min(lo,v);hi=Math.max(hi,v);}
  lo-=.48;hi+=.73;
  const W=880,H=452,L=d.axis.at(-1)[0], A=90,B=832,T=95,C=320;
  const x=s=>A+(B-A)*s/L,y=z=>C-(C-T)*(z-lo)/(hi-lo);
  const f=n=>n.toFixed(2);
  const line=(xx,yy,x2,y2,c="#191919",w=1,dash="")=>`<line x1="${f(xx)}" y1="${f(yy)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${c}" stroke-width="${w}" ${dash?'stroke-dasharray="'+dash+'"':''}/>`;
  const tt=(a,b,tx,opts="")=>`<text x="${f(a)}" y="${f(b)}" ${opts}>${esc(tx)}</text>`;
  const pl=(ps,c,w,dash="")=>`<polyline points="${ps.map(([s,z])=>f(x(s))+","+f(y(z))).join(" ")}" fill="none" stroke="${c}" stroke-width="${w}" ${dash?'stroke-dasharray="'+dash+'"':''}/>`;
  const start=d.axis[0][1],end=d.axis.at(-1)[1],fall=100*(end-start)/L;
  const flag='Kontrollutkast · vertikalt overdrevet · ikke arbeidsgrunnlag';
  let svg=`<svg xmlns="${NS}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Målsatt lengdeprofil ${esc(d.name)}"><title>Lengdeprofil ${esc(d.name)}</title><desc>Sort-hvitt, horisontal stasjon fra start av stikningslinje. Veg mangler i områder uten treff.</desc><rect width="${W}" height="${H}" fill="white"/><g font-family="Arial, sans-serif" font-size="13" fill="#191919">`;
  svg+=tt(24,35,d.name+" / Lengdeprofil",'font-size="24" font-weight="bold"')+tt(24,58,flag,'fill="#555"');
  for(let i=Math.ceil(lo);i<=Math.floor(hi);i++){
   if((hi-lo)/1>12&&i%Math.ceil((hi-lo)/7)!==0)continue;
   svg+=line(A,y(i),B,y(i),"#d5d5d5")+tt(A-10,y(i)+4,fmt(i,0),'text-anchor="end"');
  }
  svg+=line(A,T,A,C)+line(A,C,B,C)+tt(25,T-11,"Kote [m]");
  const count=6, step=[1,2,5,10].map(x=>x*Math.pow(10,Math.floor(Math.log10(L/count)))).find(x=>L/x<=8)||L;
  for(let i=0;i<L-.07*L;i+=step) svg+=line(x(i),C,x(i),C+5)+tt(x(i),C+22,fmt(i,0),'text-anchor="middle"');
  svg+=line(B,C,B,C+5)+tt(B,C+22,fmt(L),'text-anchor="middle"')+tt((A+B)/2,C+45,"Horisontal avstand langs stikningslinje [m]",'text-anchor="middle"');
  const legend=[
   ["#171717",2.5,"","Slitelag "+(road?.name||"–"),road?.segments||[]],
   ...(alt?[["#505050",2,"8 4",alt.name,alt.segments]]:[]),
   ...(ground?[["#555",2,"2 4",ground.name,ground.segments]]:[]),
   ["#222",1.9,"","Utvendig topp rør",d.crown],
   ["#333",1.5,"5 4","Innvendig rørbunn",d.axis.slice(1).map((p,i)=>[d.axis[i][0],p[0],d.axis[i][1],p[1]])]
  ];
  for(const [c,w,dash,_,rs] of legend)for(const l of split(rs))svg+=pl(l,c,w,dash);
  svg+=tt(A+5,y(start)+18,"Start "+fmt(start,3),'font-size="12"')+tt(B-5,y(end)+18,"Slutt "+fmt(end,3),'font-size="12" text-anchor="end"');
  const q=road?cover(road.segments,d.crown):null;
  const cmp=alt?cover(alt.segments,d.crown):null;
  for(const [result,label,style] of [[q,"", ""],[cmp,alt?.name||"", "3 2"]]){
   if(!result)continue;
   const [mm,s,z,p]=result,xx=x(s), yy=(y(z)+y(p))/2, dir=xx>B-205?-1:1;
   svg+=line(xx,y(z),xx,y(p),"#fff",5)+line(xx,y(z),xx,y(p),"#141414",1.2,style)+line(xx-5,y(z),xx+5,y(z))+line(xx-5,y(p),xx+5,y(p));
   const tx=xx+dir*9;
   svg+=tt(tx,yy-2,(label?label+": ":"")+(mm>=0?"Min. overdekning ":"Overlapp ")+fmt(Math.abs(mm),2)+" m",'font-weight="bold" paint-order="stroke" stroke="white" stroke-width="4" '+(dir===-1?'text-anchor="end"':''));
   svg+=tt(tx,yy+15,"s = "+fmt(s,2)+" m",'font-size="12" paint-order="stroke" stroke="white" stroke-width="4" '+(dir===-1?'text-anchor="end"':''));
  }
  svg+=tt(A,C+67,"Horisontal lengde "+fmt(L)+" m  ·  Høydeforskjell "+fmt(end-start,3)+" m  ·  Fall "+fmt(Math.abs(fall),2)+" %");
  legend.forEach(([c,w,dash,label],i)=>{
   const ux=A+(i%3)*243, uy=C+91+Math.floor(i/3)*21;
   svg+=line(ux,uy-4,ux+26,uy-4,c,w,dash)+tt(ux+31,uy,label,'font-size="12"');
  });
  svg+=tt(24,445,"VA-IFC eksport "+d.vaExport+(road?.export?"  /  "+road.name+" eksport "+road.export:"")+(alt?.export?"  /  "+alt.name+" eksport "+alt.export:""),'font-size="10" fill="#555"');
  return {svg:svg+"</g></svg>",q,x,A,B,W,L};
 }
 function attach(el,viewer,{embedded=null}={}){
  const $=s=>el.querySelector("[data-"+s+"]");
  const [r,a,g]=["road","alt","ground"].map($);
  const ab=el.querySelector("#lp-long-tab"),bb=el.querySelector("#lp-cut-tab");
  const input=$("import").querySelector("input"), ver=$("version").querySelector("input");
  let d=null,current=null,seq=0,fileSeq=0,ready=false,trench=null,tab=0,binding=null;
  const opt=(text,value)=>new Option(text,value);
  const model=()=>r.value===""?null:d.roads[Number(r.value)];
  const restoreTab=(idx,focus=false)=>{
   tab=idx;
   for(const [i,b] of [ab,bb].entries()){b.setAttribute("aria-selected",String(i===idx));b.tabIndex=i===idx?0:-1;}
   $("long").hidden=idx!==0;$("cut").hidden=idx!==1;
   if(focus)[ab,bb][idx].focus();
  };
  [ab,bb].forEach((b,i)=>{
   b.onclick=()=>restoreTab(i);
   b.onkeydown=e=>{if(["ArrowLeft","ArrowRight","Home","End"].includes(e.key)){e.preventDefault();restoreTab(e.key==="Home"?0:e.key==="End"?1:1-i,true);}};
  });
  function init(data){
   d=check(data);binding=null;trench=null;$("trench").replaceChildren();
   r.replaceChildren(...d.roads.map((m,i)=>opt(m.name+(m.segments.length?"":" (ingen treff)"),i)));
   if(!r.options.length)r.add(opt("Ingen vegdata",""));
   const m=d.roads.findIndex(o=>o.name==="P5_V31"&&o.segments.length),f=d.roads.findIndex(o=>o.segments.length);
   r.selectedIndex=Math.max(0,m<0?f:m);
   a.replaceChildren(opt("Ingen",""),...d.roads.filter(o=>o.segments.length).map(o=>opt(o.name,d.roads.indexOf(o))));
   g.replaceChildren(opt(d.terrain.length?"Ingen":"Mangler terrengflate",""),...d.terrain.map((o,i)=>opt(o.name,i)));
  }
  function initTrench(){
   if(!d.trench){$("cutstatus").textContent="Denne profilfila inneholder ikke verifiserte innvendige og utvendige rørmål til snittet.";return;}
   if(trench)return;
   const ax=d.axis,z=s=>{
    const i=ax.findIndex(([x],i)=>i>0&&x>=s);
    if(i<1)return ax.at(-1)[1];
    const [x,z]=ax[i], [p,a]=ax[i-1];
    return a+(z-a)*(s-p)/(x-p);
   };
   $("cutstatus").textContent="Velg stasjon og angi grøftemål. Mål fra IFC og brukerens forutsetninger holdes atskilt.";
   $("trench").replaceChildren(document.querySelector("#trench-template").content.cloneNode(true));
   trench=Trench.mount($("trench"),{...d.trench,name:d.name,source:d.va,exported:d.vaExport,lenPlan:ax.at(-1)[0]},z,s=>{
    const m=model(), z=at(m?.segments||[],s),crown=at(d.crown,s);
    return m&&z!==null&&crown!==null&&z>crown?{s,z,crown,model:m.name+" · Slitelag",export:m.export||""}:null;
   });
  }
  function paint(){
   if(!d||!ready)return;
   const road=model(), alt=a.value===""||a.value===r.value?null:d.roads[Number(a.value)],ground=g.value===""?null:d.terrain[Number(g.value)];
   const c=draw(d,road,alt,ground);$("chart").innerHTML=c.svg;
   const parts=[];
   if(road){
    parts.push(road.segments.length?(c.q?"Minste mål langs stikningslinja i "+road.name+": "+fmt(c.q[0])+" m ved "+fmt(c.q[1])+" m.":"Ingen overlapp mellom slitelag og rørgeometri."):"Ingen slitelagstreff langs røret i "+road.name+".");
    if(road.ambiguous>.001)parts.push("Områder med flere ulike flatekoter er utelatt.");
   }
   if(alt){const av=cover(alt.segments,d.crown);if(av)parts.push(alt.name+": "+fmt(av[0])+" m ved "+fmt(av[1])+" m. Minima kan ligge på ulike steder.");}
   parts.push(ground?"Terreng: "+ground.file+".":"Eksisterende terreng er ikke valgt.");
   $("note").textContent=parts.join(" ");
   $("min").disabled=!c.q||!trench;
   $("min").onclick=()=>{if(c.q&&trench){trench.station(c.q[1]);restoreTab(1,true);}};
   const s=$("chart").querySelector("svg");
   const guide=document.createElementNS(NS,"line");guide.setAttribute("stroke","#999");guide.setAttribute("stroke-dasharray","3 3");guide.setAttribute("visibility","hidden");guide.setAttribute("y1","95");guide.setAttribute("y2","320");s.append(guide);
   function off(){guide.setAttribute("visibility","hidden");$("cursor").textContent="Pek i grafen for å lese av kote og avstand.";}
   off();s.addEventListener("pointermove",e=>{
    const b=s.getBoundingClientRect(),xp=(e.clientX-b.left)*c.W/b.width;
    if(xp<c.A||xp>c.B)return off();
    const st=(xp-c.A)/(c.B-c.A)*c.L,z=at(road?.segments||[],st),z2=at(alt?.segments||[],st),t=at(d.crown,st);
    guide.setAttribute("x1",xp);guide.setAttribute("x2",xp);guide.setAttribute("visibility","visible");
    $("cursor").textContent="s "+fmt(st)+" m"+(t===null?"":" · topp rør "+fmt(t))+(z===null?"":" · "+road.name+" kote "+fmt(z)+(t===null?"":" ("+fmt(z-t)+" m overdekning)"))+(z2===null?"":" · "+alt.name+" kote "+fmt(z2));
   });s.addEventListener("pointerleave",off);
   $("save").onclick=()=>{
    const u=URL.createObjectURL(new Blob([c.svg],{type:"image/svg+xml"}));const h=document.createElement("a");h.href=u;h.download=d.name.replace(/[^a-z0-9_-]/gi,"_")+"_lengdeprofil.svg";h.click();setTimeout(()=>URL.revokeObjectURL(u),2000);
   };
  }
  r.onchange=()=>{trench?.roadChanged();paint();};a.onchange=g.onchange=paint;
  async function selected(id,modelId){
   current=[id,modelId];const k=++seq;
   ready=false;$("tabs").hidden=true;$("version").hidden=true;$("bind").hidden=true;
   if(!d){$("msg").textContent="Last profilfila lokalt og velg røret eller stikningslinja.";return;}
   if(!id){$("msg").textContent="Velg røret eller stikningslinja i 3D.";return;}
   if(![ext(d.pipe),ext(d.line)].includes(ext(id))){$("msg").textContent="Den lastede profilfila gjelder et annet objekt.";return;}
   if(!embedded){
    try{
     const m=await viewer().getLoadedModel(modelId);if(k!==seq)return;
     if(!(d.modelVersionId||binding)||(d.modelVersionId||binding)!==m.versionId){
      if(typeof m.versionId==="string"&&m.versionId){ver.value=m.versionId;$("version").hidden=false;}
      const name=typeof m.name==="string"?m.name.toLowerCase():"";
      if(!d.modelVersionId&&!binding&&name&&Array.isArray(d.reviewFileNames)&&d.reviewFileNames.some(n=>typeof n==="string"&&n.toLowerCase()===name)&&typeof m.versionId==="string"&&m.versionId){
       $("bind").hidden=false;
       $("bindconfirm").onclick=()=>{if(k!==seq)return;binding=m.versionId;selected(id,modelId);};
      }
      throw Error("Profilfila er ikke knyttet til gjeldende modellversjon.");
     }
    }catch(e){if(k===seq)$("msg").textContent=e.message||"Kan ikke kontrollere modellversjon.";return;}
   }
   ready=true;initTrench();$("tabs").hidden=false;restoreTab(tab);
   $("msg").textContent=d.name+" · "+(ext(id)===ext(d.line)?"Stikningslinje":"Rør")+" · "+d.basis;
   paint();
  }
  input.onchange=async()=>{
   const k=++fileSeq;
   try{
    const file=input.files[0];if(!file)return;if(file.size>3e6)throw Error("Profilfila er for stor.");
    const json=JSON.parse(await file.text());if(k!==fileSeq)return;
    init(json);selected(...(current||[]));
   }catch(e){if(k!==fileSeq)return;d=null;trench=null;++seq;ready=false;$("tabs").hidden=true;$("version").hidden=true;$("bind").hidden=true;$("msg").textContent=e.message||"Ugyldig profilfil.";}
  };
  if(embedded){
   $("import").hidden=true;$("demo").hidden=false;init(embedded);
   $("pipe").onclick=()=>selected(d.pipe);$("line").onclick=()=>selected(d.line);$("other").onclick=()=>selected("unmatched");
   selected(d.pipe);
  }else selected();
  return {set:selected};
 }
 return {attach,check,draw};
})();
