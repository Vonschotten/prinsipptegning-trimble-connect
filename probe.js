"use strict";
const ModelProbe=(()=>{
 const regions=new Set(["eu","us-east","eu-gb","ap-au","ap-sg"]);
 const tok=s=>typeof s==="string"&&s.length>=48&&s.length<=16000&&/^[\w.+/=~-]+$/.test(s);
 const id=s=>typeof s==="string"&&/^[0-9A-Za-z_-]{1,100}$/.test(s);
 const isSTEP=s=>/^\s*(?:\uFEFF\s*)?ISO-10303-21\s*;/i.test(s);
 const safeDownload=s=>{
  try{
   const u=new URL(s),h=u.hostname;
   return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&(h.endsWith(".tdata-cdn.com")||h.endsWith(".trimble.com"))?u:null;
  }catch{return null;}
 };
 function attach(el,getApi){
  const $=x=>el.querySelector("[data-"+x+"]");
  const menu=$("model"),button=$("run"),lines=$("rows"),summary=$("summary");
  let active=null, selectedName="", candidates=[], seq=0, busy=false, token=null, waiter=null;
  function refresh(){button.disabled=busy||!active||!menu.value||menu.value===active;menu.disabled=!candidates.length;}
  function selected(m,n){const unchanged=active===m&&selectedName===(n||"");active=m;selectedName=n||"";if(!unchanged){seq++;lines.replaceChildren();summary.textContent="";}$("selected").textContent=m?"Valgt stikkrenne: "+selectedName:"Velg stikkrenna i 3D.";refresh();}
  function permission(event){
   const t=typeof event==="string"?event:event?.data;
   if(tok(t))token=t;
   if(waiter&&(tok(t)||t==="denied"))waiter(t);
  }
  async function authorize(){
   if(token)return token;
   if(typeof getApi()?.extension?.requestPermission!=="function")return null;
   let done=null;let tm=null;
   const wait=new Promise(resolve=>{done=resolve;waiter=resolve;});
   try{
    const r=await getApi().extension.requestPermission("accesstoken");
    const t=typeof r==="string"?r:r?.data;
    if(tok(t)){token=t;return token;}
    if(t==="pending"){tm=setTimeout(()=>done(null),45000);const s=await wait;if(tok(s)){token=s;return token;}}
    return null;
   }finally{clearTimeout(tm);waiter=null;}
  }
  async function models(){
   try{
    const rows=await getApi().viewer.getModels();
    candidates=(Array.isArray(rows)?rows:[]).map(m=>({name:m.name,version:m.versionId||m.id}))
      .filter(m=>typeof m.name==="string"&&/\.ifc$/i.test(m.name)&&id(m.version));
    const prior=menu.value;
    menu.replaceChildren(new Option("Velg modell",""),...candidates.map(m=>new Option(m.name,m.version)));
    if(candidates.some(m=>m.version===prior))menu.value=prior;
    if(!candidates.length)summary.textContent="Last inn veg-IFC-en i 3D og åpne panelet på nytt.";
   }catch{summary.textContent="Kunne ikke hente modelloversikten fra 3D-visningen.";}
   refresh();
  }
  menu.onchange=()=>{seq++;lines.replaceChildren();summary.textContent="";refresh();};
  $("region").onchange=()=>{seq++;lines.replaceChildren();summary.textContent="";};
  async function model(version){
   try{
    const f=await getApi().viewer.getLoadedModel(version);
    if(!f||f.versionId!==version)return {error:"Modellversjonen kunne ikke bekreftes."};
    const name=f.name||f.file?.name||"Ukjent modell";
    if(!/\.ifc$/i.test(name))return {name,error:"Velg en modell som er lastet inn fra IFC."};
    let head="";
    if(f.blob instanceof Blob)head=await f.blob.slice(0,512).text();
    else if(typeof f.blob==="string"){
     if(isSTEP(f.blob.slice(0,512)))head=f.blob.slice(0,512);
     else {try{head=atob(f.blob.slice(0,684));}catch{}}
    }
    return {name,version,fileId:f.file?.id||f.id,ok:isSTEP(head)};
   }catch{return {error:"ViewerAPI svarte ikke med modellinformasjon."};}
  }
  async function core(m,t,region){
   if(!id(m.fileId)||!id(m.version)||!regions.has(region))return "Manglende fil-ID, versjon eller region.";
   const u="https://"+region+".api.trimble.com/connect/v2/files/fs/"+encodeURIComponent(m.fileId)+"/downloadurl?versionId="+encodeURIComponent(m.version);
   let res;
   try{
    res=await fetch(u,{headers:{Authorization:"Bearer "+t,Accept:"application/json"},credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
   }catch{return "Kunne ikke kontakte Trimble Core API fra panelet.";}
   if(!res.ok){if(res.status===401)token=null;return "Core API svarte HTTP "+res.status+".";}
   let d;try{d=await res.json();}catch{return "Core API svarte uten gyldig filinformasjon.";}
   const target=d?.id===m.fileId&&d?.versionId===m.version?safeDownload(d.url):null;
   if(!target)return "Mottok ikke en Trimble-lenke til nøyaktig valgt filversjon.";
   try{
    const rr=await fetch(target,{headers:{Range:"bytes=0-511"},credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(12000)});
    const cr=rr.headers.get("content-range");
    if(rr.status!==206||(cr&&!/^bytes 0-\d+\/\d+$/.test(cr))){
     await rr.body?.cancel();return "Trimble ga filtilgang, men del-lesing kunne ikke bekreftes.";
    }
    const rd=rr.body?.getReader();if(!rd)return "Tom filrespons.";
    let b=new Uint8Array(512),pos=0;
    try{while(pos<512){const {value,done}=await rd.read();if(done)break;const n=Math.min(value.length,512-pos);b.set(value.subarray(0,n),pos);pos+=n;}} finally{await rd.cancel().catch(()=>{});}
    return isSTEP(new TextDecoder().decode(b.subarray(0,pos)))?"IFC lesbar via Trimble Core API.":"Filresponsen begynte ikke med et IFC-hode.";
   }catch{return "Trimble ga en filreferanse, men nettleseren kunne ikke lese IFC-hodet.";}
  }
  button.onclick=async()=>{
   const k=++seq, a=active, b=menu.value, region=$("region").value;if(!a||!b||a===b||busy)return;
   busy=true;refresh();lines.replaceChildren();summary.textContent="Sjekker de to modellene …";
   try{
    const mm=await Promise.all([model(a),model(b)]);if(k!==seq)return;
    if(mm.some(m=>!m.ok&&!m.error)){summary.textContent="Sjekker Core API. Godkjenn lesetilgang i Trimble hvis du blir spurt.";}
    const t=mm.some(m=>!m.ok&&!m.error)?await authorize().catch(()=>null):null;if(k!==seq)return;
    const rr=await Promise.all(mm.map(m=>m.error|| (m.ok?"IFC lesbar direkte fra 3D-visningen.":!t?"Ingen IFC-fil via visningen, og ingen godkjent Core API-tilgang.":core(m,t,region))));
    if(k!==seq)return;
    rr.forEach((r,i)=>{const li=document.createElement("li");li.textContent=(i?"Vegmodell":"Stikkrennemodell")+(mm[i].name?" ("+mm[i].name+")":"")+": "+r;lines.append(li);});
    summary.textContent=rr.every(r=>r.startsWith("IFC lesbar"))?"Begge IFC-filene er lesbare.":"Lesetesten kunne ikke bekrefte begge IFC-filene.";
   }catch{if(k===seq)summary.textContent="Lesetesten ble avbrutt.";}
   finally{busy=false;refresh();}
  };
  return {models,selected,permission};
 }
 return {attach};
})();
