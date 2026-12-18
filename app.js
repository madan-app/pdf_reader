pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const $=id=>document.getElementById(id);
const el=(t,c)=>{const e=document.createElement(t);e.className=c;return e;};
const docs=[]; let act=null, nextId=1;

/* ---------- opening and closing documents ---------- */
async function openFiles(list){ for(const f of list) await openFile(f); }

async function openFile(file){
  if(!file||file.type!=="application/pdf") return alert(`"${file?file.name:"This file"}" is not a PDF.`);
  let pdf;
  try{ pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise; }
  catch(e){ return alert(`"${file.name}" couldn't be opened. It may be damaged or password-protected.`); }
  const d={id:nextId++,name:file.name,pdf,scale:1,pages:[],texts:[],term:"",q:"",hitsText:"",hitPages:[],hi:-1,cur:1,top:0,
    view:el("div","pane"),side:el("div","tpane")};
  $("viewer").appendChild(d.view); $("thumbs").appendChild(d.side);
  d.view.addEventListener("scroll",()=>onScroll(d),{passive:true});
  docs.push(d); activate(d);
  const w=(await pdf.getPage(1)).getViewport({scale:1}).width;
  d.scale=Math.max(.25,Math.min(2,(d.view.clientWidth-48)/w));
  await build(d,1);
}

function closeDoc(d){
  const i=docs.indexOf(d);
  d.closed=true; d.io&&d.io.disconnect(); d.tio&&d.tio.disconnect(); d.pdf.destroy();
  d.view.remove(); d.side.remove(); docs.splice(i,1);
  if(act===d){ act=null; docs.length?activate(docs[Math.min(i,docs.length-1)]):(renderTabs(),syncBar()); }
  else renderTabs();
}

function activate(d){
  if(act&&act!==d) act.top=act.view.scrollTop;
  act=d;
  docs.forEach(x=>{ x.view.hidden=x!==d; x.side.hidden=x!==d; });
  d.view.scrollTop=d.top;
  renderTabs(); syncBar();
}

function renderTabs(){
  const t=$("tabs"); t.innerHTML="";
  docs.forEach(d=>{
    const tab=el("div","tab"+(d===act?" on":""));
    const b=el("button","tname"); b.textContent=d.name; b.title=d.name; b.onclick=()=>activate(d);
    const x=el("button","x"); x.textContent="×"; x.setAttribute("aria-label","Close "+d.name); x.title="Close"; x.onclick=e=>{e.stopPropagation();closeDoc(d);};
    tab.append(b,x); t.appendChild(tab);
  });
  const n=el("button","newtab"); n.textContent="+"; n.title="Open another PDF"; n.setAttribute("aria-label","Open another PDF");
  n.onclick=()=>$("file").click(); t.appendChild(n);
}

function syncBar(){
  document.body.classList.toggle("empty",!act);
  if(!act) return;
  $("zoomLbl").textContent=Math.round(act.scale*100)+"%";
  $("pageTotal").textContent="/ "+act.pdf.numPages;
  $("pageNum").value=act.cur; $("search").value=act.q; $("hits").textContent=act.hitsText;
}

/* ---------- building and rendering pages ---------- */
async function build(d,goTo){
  const tk=d.tk=(d.tk||0)+1;
  d.view.innerHTML=""; d.side.innerHTML=""; d.pages=[];
  d.io&&d.io.disconnect(); d.tio&&d.tio.disconnect();
  d.io=new IntersectionObserver(es=>es.forEach(e=>e.isIntersecting&&render(d,+e.target.dataset.n)),{root:d.view,rootMargin:"600px 0px"});
  d.tio=new IntersectionObserver(es=>es.forEach(e=>e.isIntersecting&&thumb(d,+e.target.dataset.n)),{root:d.side,rootMargin:"300px 0px"});
  if(d===act) syncBar();
  for(let i=1;i<=d.pdf.numPages;i++){
    const p=await d.pdf.getPage(i);
    if(d.closed||d.tk!==tk) return;
    const vp=p.getViewport({scale:d.scale}), v1=p.getViewport({scale:1}), ts=108/v1.width;
    const box=el("div","page"); box.dataset.n=i; box.style.width=vp.width+"px"; box.style.height=vp.height+"px";
    d.view.appendChild(box); d.io.observe(box);
    const t=el("button","thumb"); t.dataset.n=i; t.textContent=i; t.style.minHeight=(v1.height*ts+28)+"px";
    t.onclick=()=>go(d,i); d.side.appendChild(t); d.tio.observe(t);
    d.pages.push({p,box,ts,done:false,tdone:false});
  }
  go(d,goTo||1);
}

async function render(d,i){
  const o=d.pages[i-1]; if(!o||o.done) return; o.done=true;
  const vp=o.p.getViewport({scale:d.scale}), dpr=window.devicePixelRatio||1, c=document.createElement("canvas");
  c.width=vp.width*dpr; c.height=vp.height*dpr; c.style.width=vp.width+"px"; c.style.height=vp.height+"px";
  o.box.appendChild(c);
  await o.p.render({canvasContext:c.getContext("2d"),viewport:vp,transform:dpr!==1?[dpr,0,0,dpr,0,0]:null}).promise;
  if(d.closed) return;
  const tl=el("div","textLayer"); tl.style.setProperty("--scale-factor",d.scale); o.box.appendChild(tl);
  await pdfjsLib.renderTextLayer({textContentSource:await o.p.getTextContent(),container:tl,viewport:vp,textDivs:[]}).promise;
  mark(d,i);
}

async function thumb(d,i){
  const o=d.pages[i-1]; if(!o||o.tdone) return; o.tdone=true;
  const vp=o.p.getViewport({scale:o.ts}), c=document.createElement("canvas");
  c.width=vp.width; c.height=vp.height;
  await o.p.render({canvasContext:c.getContext("2d"),viewport:vp}).promise;
  if(!d.closed&&d.side.children[i-1]) d.side.children[i-1].prepend(c);
}

/* ---------- navigation and zoom ---------- */
function go(d,i){
  i=Math.max(1,Math.min(d.pdf.numPages,i||1));
  if(d.pages[i-1]) d.view.scrollTo({top:d.pages[i-1].box.offsetTop-16});
  setCur(d,i);
}
function setCur(d,i){
  d.cur=i;
  [...d.side.children].forEach((t,k)=>t.classList.toggle("on",k+1===i));
  if(d===act){
    if(document.activeElement!==$("pageNum")) $("pageNum").value=i;
    const on=d.side.children[i-1]; on&&on.scrollIntoView({block:"nearest"});
  }
}
function onScroll(d){
  const y=d.view.scrollTop+d.view.clientHeight/3; let n=1;
  for(let k=0;k<d.pages.length;k++){ if(d.pages[k].box.offsetTop<=y) n=k+1; else break; }
  if(n!==d.cur) setCur(d,n);
}
function zoom(d,s){ if(!d) return; d.scale=Math.max(.25,Math.min(4,s)); build(d,d.cur); }
async function fit(d){ if(!d) return; const w=(await d.pdf.getPage(d.cur)).getViewport({scale:1}).width; zoom(d,(d.view.clientWidth-48)/w); }

/* ---------- search ---------- */
async function pageText(d,i){
  if(d.texts[i]==null){ const tc=await (await d.pdf.getPage(i)).getTextContent(); d.texts[i]=tc.items.map(x=>x.str).join(" ").toLowerCase(); }
  return d.texts[i];
}
function mark(d,i){
  d.pages[i-1].box.querySelectorAll(".textLayer span").forEach(s=>s.classList.toggle("hit",!!d.term&&s.textContent.toLowerCase().includes(d.term)));
}
async function search(d){
  if(!d) return;
  const q=$("search").value.trim().toLowerCase();
  if(q!==d.term){
    d.term=q; d.hitPages=[]; d.hi=-1; let n=0;
    if(q) for(let i=1;i<=d.pdf.numPages;i++){ const m=(await pageText(d,i)).split(q).length-1; if(m){ d.hitPages.push(i); n+=m; } }
    d.hitsText=q?(n?n+" matches":"No matches"):"";
    if(d===act) $("hits").textContent=d.hitsText;
    d.pages.forEach((o,k)=>o.done&&mark(d,k+1));
  }
  if(!d.hitPages.length) return;
  d.hi=(d.hi+1)%d.hitPages.length; go(d,d.hitPages[d.hi]);
}

/* ---------- controls ---------- */
const pick=()=>$("file").click();
$("homeOpen").onclick=pick;
$("file").onchange=async e=>{ const fs=[...e.target.files]; e.target.value=""; await openFiles(fs); };
$("zoomIn").onclick=()=>zoom(act,act.scale*1.2);
$("zoomOut").onclick=()=>zoom(act,act.scale/1.2);
$("fit").onclick=()=>fit(act);
$("pageNum").onchange=e=>act&&go(act,+e.target.value);
$("search").addEventListener("input",e=>{ if(act) act.q=e.target.value; });
$("search").addEventListener("keydown",e=>{ if(e.key==="Enter") search(act); });
["dragover","dragenter"].forEach(ev=>document.addEventListener(ev,e=>{e.preventDefault();document.body.classList.add("drag");}));
["dragleave","drop"].forEach(ev=>document.addEventListener(ev,e=>{e.preventDefault();document.body.classList.remove("drag");}));
document.addEventListener("drop",e=>openFiles([...e.dataTransfer.files]));
