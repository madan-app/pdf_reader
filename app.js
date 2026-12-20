pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const $=id=>document.getElementById(id);
const el=(t,c)=>{const e=document.createElement(t);e.className=c;return e;};
const docs=[]; let act=null, nextId=1, tool="select", nextAnn=1;

/* ---------- opening and closing documents ---------- */
async function openFiles(list){ for(const f of list) await openFile(f); }

async function openFile(file){
  if(!file||file.type!=="application/pdf") return alert(`"${file?file.name:"This file"}" is not a PDF.`);
  let pdf, bytes;
  try{ bytes=new Uint8Array(await file.arrayBuffer()); pdf=await pdfjsLib.getDocument({data:bytes.slice()}).promise; }
  catch(e){ return alert(`"${file.name}" couldn't be opened. It may be damaged or password-protected.`); }
  const d={id:nextId++,name:file.name,pdf,bytes,form:{},saved:'[[],{}]',scale:1,pages:[],texts:[],term:"",q:"",hitsText:"",hitPages:[],hi:-1,cur:1,top:0,ann:[],undo:[],redo:[],sel:null,
    view:el("div","pane"),side:el("div","tpane")};
  $("viewer").appendChild(d.view); $("thumbs").appendChild(d.side);
  d.view.addEventListener("scroll",()=>onScroll(d),{passive:true});
  docs.push(d); activate(d);
  const w=(await pdf.getPage(1)).getViewport({scale:1}).width;
  d.scale=Math.max(.25,Math.min(2,(d.view.clientWidth-48)/w));
  await build(d,1);
}

function closeDoc(d){
  if(dirty(d)&&!confirm(`"${d.name}" has unsaved annotations. Close it anyway?`)) return;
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
    d.tabEl=tab; tab.classList.toggle("dirty",dirty(d)); tab.append(b,x); t.appendChild(tab);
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
    const svg=S("svg",{class:"ann",viewBox:`0 0 ${v1.width} ${v1.height}`}); box.append(svg);
    d.view.appendChild(box); d.io.observe(box);
    const t=el("button","thumb"); t.dataset.n=i; t.textContent=i; t.style.minHeight=(v1.height*ts+28)+"px";
    t.onclick=()=>go(d,i); d.side.appendChild(t); d.tio.observe(t);
    d.pages.push({p,box,svg,ts,done:false,tdone:false}); draw(d,i);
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
  try{ await fields(d,o,vp); }catch(e){ console.warn("form fields:",e); }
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

/* ---------- annotations (coordinates are stored at 100% zoom, so zoom never moves them) ---------- */
const S=(t,a)=>{const e=document.createElementNS("http://www.w3.org/2000/svg",t);for(const k in a)e.setAttribute(k,a[k]);return e;};
const BOX=["rect","ellipse","text"], DRAWT=["pen","rect","ellipse","text","note"], MARK=["hl","ul","st"];
const TCOL={hl:"#ffd400",ul:"#e5383b",st:"#e5383b",pen:"#2f5bea",rect:"#e5383b",ellipse:"#e5383b",text:"#1c2230",note:"#ffd400"};
const copy=o=>JSON.parse(JSON.stringify(o));

function bbox(a){
  if(a.rects){const R=a.rects;return[Math.min(...R.map(r=>r[0])),Math.min(...R.map(r=>r[1])),Math.max(...R.map(r=>r[0]+r[2])),Math.max(...R.map(r=>r[1]+r[3]))];}
  if(a.pts) return[Math.min(...a.pts.map(p=>p[0])),Math.min(...a.pts.map(p=>p[1])),Math.max(...a.pts.map(p=>p[0])),Math.max(...a.pts.map(p=>p[1]))];
  if(a.type==="note") return[a.x,a.y,a.x+22,a.y+22];
  return[a.x,a.y,a.x+a.w,a.y+a.h];
}
function shift(a,dx,dy){
  if(a.rects) a.rects=a.rects.map(r=>[r[0]+dx,r[1]+dy,r[2],r[3]]);
  else if(a.pts) a.pts=a.pts.map(p=>[p[0]+dx,p[1]+dy]);
  else{a.x+=dx;a.y+=dy;}
}

function draw(d,i){
  updDot(d);
  const o=d.pages[i-1]; if(!o) return; const s=o.svg; s.replaceChildren();
  d.ann.filter(a=>a.page===i).forEach(a=>{
    const g=S("g",{"data-id":a.id}), c=a.color;
    if(a.rects) a.rects.forEach(r=>{
      if(a.type==="hl") g.append(S("rect",{x:r[0],y:r[1],width:r[2],height:r[3],fill:c,opacity:.4,style:"mix-blend-mode:multiply"}));
      else{ const y=a.type==="ul"?r[1]+r[3]-1:r[1]+r[3]/2;
        g.append(S("rect",{x:r[0],y:r[1],width:r[2],height:r[3],fill:"transparent"}),S("line",{x1:r[0],x2:r[0]+r[2],y1:y,y2:y,stroke:c,"stroke-width":1.5})); }
    });
    else if(a.type==="pen"){
      const pts=a.pts.join(" ");
      g.append(S("polyline",{points:pts,fill:"none",stroke:"transparent","stroke-width":10}),
        S("polyline",{points:pts,fill:"none",stroke:c,"stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round"}));
    }
    else if(a.type==="rect") g.append(S("rect",{x:a.x,y:a.y,width:a.w,height:a.h,fill:"none",stroke:c,"stroke-width":2}));
    else if(a.type==="ellipse") g.append(S("ellipse",{cx:a.x+a.w/2,cy:a.y+a.h/2,rx:a.w/2,ry:a.h/2,fill:"none",stroke:c,"stroke-width":2}));
    else if(a.type==="text"){
      const f=S("foreignObject",{x:a.x,y:a.y,width:a.w,height:a.h}), t=document.createElement("div");
      t.style.cssText=`font:14px/1.3 Figtree,sans-serif;color:${c};white-space:pre-wrap;padding:2px;width:100%;height:100%;overflow:hidden;outline:none;box-sizing:border-box`;
      t.textContent=a.text; f.append(t); g.append(f);
    }
    else if(a.type==="note"){
      const t=S("title",{}); t.textContent=a.text;
      g.append(S("rect",{x:a.x,y:a.y,width:22,height:22,rx:3,fill:c,stroke:"#0006"}),S("path",{d:`M${a.x+5} ${a.y+8}h12M${a.x+5} ${a.y+13}h8`,stroke:"#0008","stroke-width":1.5}),t);
    }
    s.append(g);
    if(d.sel===a.id){
      const b=bbox(a); s.append(S("rect",{x:b[0]-2,y:b[1]-2,width:b[2]-b[0]+4,height:b[3]-b[1]+4,fill:"none",stroke:"#2f5bea","stroke-dasharray":"4 3","stroke-width":1.2}));
      if(BOX.includes(a.type)) s.append(S("rect",{x:b[2]-4,y:b[3]-4,width:8,height:8,fill:"#2f5bea","data-handle":a.id}));
    }
  });
}
const drawAll=d=>d.pages.forEach((o,k)=>draw(d,k+1));
const snap=d=>{d.undo.push(JSON.stringify(d.ann));d.redo=[];if(d.undo.length>100)d.undo.shift();};
function add(d,a){snap(d);a.id=nextAnn++;d.ann.push(a);draw(d,a.page);return a;}
function undo(d){if(!d.undo.length)return;d.redo.push(JSON.stringify(d.ann));d.ann=JSON.parse(d.undo.pop());d.sel=null;drawAll(d);}
function redo(d){if(!d.redo.length)return;d.undo.push(JSON.stringify(d.ann));d.ann=JSON.parse(d.redo.pop());d.sel=null;drawAll(d);}
function delSel(d){if(!d.sel)return;snap(d);d.ann=d.ann.filter(a=>a.id!==d.sel);d.sel=null;drawAll(d);}

function setTool(t){
  tool=t; document.body.dataset.tool=t;
  if(TCOL[t]) $("color").value=TCOL[t];
  document.querySelectorAll("[data-tool]").forEach(b=>b.classList.toggle("on",b.dataset.tool===t));
}

function editText(d,a){
  const div=d.pages[a.page-1].svg.querySelector(`[data-id="${a.id}"] div`); if(!div) return;
  div.contentEditable="true"; div.focus();
  const r=document.createRange(); r.selectNodeContents(div); r.collapse(false);
  const sl=getSelection(); sl.removeAllRanges(); sl.addRange(r);
  div.onblur=()=>{
    div.contentEditable="false"; const t=div.innerText.replace(/\n$/,"");
    if(!t.trim()){ d.ann=d.ann.filter(x=>x!==a); d.sel=null; }
    else if(t!==a.text){ snap(d); a.text=t; }
    drawAll(d);
  };
}

function startDrag(e,d,a,resize){
  e.preventDefault();
  const x0=e.clientX,y0=e.clientY,orig=copy(a); let moved=false;
  if(d.sel!==a.id){ d.sel=a.id; drawAll(d); }
  const mv=ev=>{
    const dx=(ev.clientX-x0)/d.scale, dy=(ev.clientY-y0)/d.scale;
    if(!moved){ if(Math.abs(dx)+Math.abs(dy)<2/d.scale) return; moved=true; snap(d); }
    Object.assign(a,copy(orig));
    if(resize){a.w=Math.max(10,orig.w+dx);a.h=Math.max(10,orig.h+dy);} else shift(a,dx,dy);
    draw(d,a.page);
  };
  const up=()=>{removeEventListener("pointermove",mv);removeEventListener("pointerup",up);};
  addEventListener("pointermove",mv); addEventListener("pointerup",up);
}

function startShape(e,d,svg){
  e.preventDefault();
  const box=svg.parentNode, i=+box.dataset.n, r=box.getBoundingClientRect(), c=$("color").value, tl=tool;
  const P=ev=>[(ev.clientX-r.left)/d.scale,(ev.clientY-r.top)/d.scale], [x0,y0]=P(e);
  if(tl==="note"){ const t=prompt("Note text:"); if(t) add(d,{type:"note",page:i,x:x0,y:y0,color:c,text:t}); return; }
  const pts=[[x0,y0]];
  const tmp=tl==="pen"?S("polyline",{fill:"none",stroke:c,"stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round"})
    :S(tl==="ellipse"?"ellipse":"rect",{fill:"none",stroke:c,"stroke-width":tl==="text"?.8:2,"stroke-dasharray":tl==="text"?"4 3":"none"});
  svg.append(tmp); let cur=[x0,y0];
  const geo=()=>{const x=Math.min(x0,cur[0]),y=Math.min(y0,cur[1]),w=Math.abs(cur[0]-x0),h=Math.abs(cur[1]-y0);return{x,y,w,h};};
  const mv=ev=>{
    cur=P(ev);
    if(tl==="pen"){pts.push(cur);tmp.setAttribute("points",pts.join(" "));return;}
    const g=geo();
    if(tl==="ellipse"){tmp.setAttribute("cx",g.x+g.w/2);tmp.setAttribute("cy",g.y+g.h/2);tmp.setAttribute("rx",g.w/2);tmp.setAttribute("ry",g.h/2);}
    else{tmp.setAttribute("x",g.x);tmp.setAttribute("y",g.y);tmp.setAttribute("width",g.w);tmp.setAttribute("height",g.h);}
  };
  const up=()=>{
    removeEventListener("pointermove",mv); removeEventListener("pointerup",up); tmp.remove();
    if(tl==="pen"){ if(pts.length>1) add(d,{type:"pen",page:i,pts,color:c}); return; }
    let g=geo();
    if(tl==="text"){
      if(g.w<10&&g.h<10) g={x:x0,y:y0,w:160,h:40};
      const a=add(d,{type:"text",page:i,...g,color:c,text:"…"}); a.text=""; d.sel=a.id; setTool("select"); draw(d,i); editText(d,a); return;
    }
    if(g.w>=4&&g.h>=4) add(d,{type:tl,page:i,...g,color:c});
  };
  addEventListener("pointermove",mv); addEventListener("pointerup",up);
}

document.addEventListener("pointerdown",e=>{
  if(!act||e.button) return;
  const t=e.target, d=act; if(!t.closest) return;
  if(tool==="select"){
    if(t.isContentEditable) return;
    const h=t.closest("[data-handle]"), g=t.closest("[data-id]");
    if(h||g){ const a=d.ann.find(x=>x.id===+(h||g).dataset[h?"handle":"id"]); if(a) startDrag(e,d,a,!!h); return; }
    if(d.sel&&!t.closest(".annbar")){ d.sel=null; drawAll(d); }
  } else if(DRAWT.includes(tool)){ const svg=t.closest(".ann"); if(svg) startShape(e,d,svg); }
});
document.addEventListener("dblclick",e=>{
  const g=act&&e.target.closest&&e.target.closest("[data-id]"); if(!g) return;
  const a=act.ann.find(x=>x.id===+g.dataset.id);
  if(a&&a.type==="text") editText(act,a);
});
document.addEventListener("mouseup",()=>{
  if(!act||!MARK.includes(tool)) return;
  const sel=getSelection(); if(!sel||sel.isCollapsed) return;
  const by={}, seen=new Set();
  for(let k=0;k<sel.rangeCount;k++) for(const r of sel.getRangeAt(k).getClientRects()){
    if(r.width<1||r.height<1) continue;
    const cx=r.left+r.width/2, cy=r.top+r.height/2;
    const o=act.pages.find(o=>{const b=o.box.getBoundingClientRect();return cx>=b.left&&cx<=b.right&&cy>=b.top&&cy<=b.bottom;});
    if(!o) continue;
    const b=o.box.getBoundingClientRect(), n=o.box.dataset.n;
    if(r.width>b.width*.95&&r.height>b.height*.5) continue;
    const key=[n,r.left,r.top,r.width,r.height].map(v=>Math.round(v)).join();
    if(seen.has(key)) continue; seen.add(key);
    (by[n]=by[n]||[]).push([(r.left-b.left)/act.scale,(r.top-b.top)/act.scale,r.width/act.scale,r.height/act.scale]);
  }
  const ks=Object.keys(by); if(!ks.length) return;
  snap(act);
  ks.forEach(n=>{act.ann.push({id:nextAnn++,type:tool,page:+n,color:$("color").value,rects:by[n]});draw(act,+n);});
  sel.removeAllRanges();
});
document.addEventListener("keydown",e=>{
  if(!act) return;
  const t=e.target, typing=t.isContentEditable||/INPUT|TEXTAREA/.test(t.tagName), mod=e.ctrlKey||e.metaKey, k=e.key.toLowerCase();
  if(mod&&!typing&&k==="z"){e.preventDefault();e.shiftKey?redo(act):undo(act);}
  else if(mod&&!typing&&k==="y"){e.preventDefault();redo(act);}
  else if(!typing&&(e.key==="Delete"||e.key==="Backspace")&&act.sel){e.preventDefault();delSel(act);}
  else if(e.key==="Escape"){ if(t.isContentEditable) t.blur(); setTool("select"); if(act.sel){act.sel=null;drawAll(act);} }
});
$("annbar").addEventListener("click",e=>{
  const b=e.target.closest("button"); if(!b||!act) return;
  if(b.dataset.tool) setTool(b.dataset.tool);
  else if(b.id==="undo") undo(act); else if(b.id==="redo") redo(act); else if(b.id==="del") delSel(act);
});
$("color").addEventListener("change",e=>{
  const a=act&&act.sel&&act.ann.find(x=>x.id===act.sel); if(!a) return;
  snap(act); a.color=e.target.value; draw(act,a.page);
});
setTool("select");

/* ---------- saving: writes annotations into a copy of the PDF ---------- */
const hex=h=>PDFLib.rgb(parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255);
const state=d=>JSON.stringify([d.ann,d.form]);
const dirty=d=>state(d)!==d.saved;
const updDot=d=>d.tabEl&&d.tabEl.classList.toggle("dirty",dirty(d));
const clean=t=>t.replace(/[^\x20-\x7E\xA0-\xFF\n]/g,"?");
addEventListener("beforeunload",e=>{ if(docs.some(dirty)){e.preventDefault();e.returnValue="";} });

async function saveDoc(d){
  if(!d) return;
  const btn=$("save"); btn.disabled=true; btn.textContent="Saving…"; let ok=false;
  try{
    if(!d.bytes||!d.bytes.length) throw new Error("the original PDF data is missing; please reopen the file");
    const pd=await PDFLib.PDFDocument.load(d.bytes), font=await pd.embedFont(PDFLib.StandardFonts.Helvetica), pgs=pd.getPages(), vps={};
    if(pgs.length!==d.pdf.numPages) throw new Error("page count mismatch");
    const flat=$("flat").checked, skipped=[];
    if(flat||Object.keys(d.form).length){
      const form=pd.getForm();
      for(const [n,v] of Object.entries(d.form)){
        try{
          const f=form.getField(n);
          if(f instanceof PDFLib.PDFTextField){ try{f.setText(v);}catch(e){f.setText(clean(v));} }
          else if(f instanceof PDFLib.PDFCheckBox){ v?f.check():f.uncheck(); }
          else if(f instanceof PDFLib.PDFRadioGroup){ f.select(v); }
          else if(f instanceof PDFLib.PDFDropdown){ if(v) f.select(v); }
          else if(f instanceof PDFLib.PDFOptionList){ v.length?f.select(v):f.clear(); }
        }catch(e){ skipped.push(n); }
      }
      if(flat) form.flatten();
    }
    for(const a of d.ann){
      const pg=pgs[a.page-1]; if(!pg) continue;
      const vp=vps[a.page]||(vps[a.page]=(await d.pdf.getPage(a.page)).getViewport({scale:1}));
      const P=(x,y)=>vp.convertToPdfPoint(x,y), col=hex(a.color);
      const poly=(pts,o,closed)=>pg.drawSvgPath(pts.map((p,i)=>{const q=P(p[0],p[1]);return `${i?"L":"M"} ${q[0]} ${-q[1]}`;}).join(" ")+(closed?" Z":""),{x:0,y:0,...o});
      const box=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
      if(a.rects) a.rects.forEach(([x,y,w,h])=>{
        if(a.type==="hl") poly(box(x,y,w,h),{color:col,opacity:.4,blendMode:PDFLib.BlendMode.Multiply},true);
        else{ const yy=a.type==="ul"?y+h-1:y+h/2; poly([[x,yy],[x+w,yy]],{borderColor:col,borderWidth:1.5},false); }
      });
      else if(a.type==="pen") poly(a.pts,{borderColor:col,borderWidth:2,borderLineCap:PDFLib.LineCapStyle.Round},false);
      else if(a.type==="rect") poly(box(a.x,a.y,a.w,a.h),{borderColor:col,borderWidth:2},true);
      else if(a.type==="ellipse"){
        const pts=[]; for(let k=0;k<48;k++){const t=k/48*2*Math.PI;pts.push([a.x+a.w/2+a.w/2*Math.cos(t),a.y+a.h/2+a.h/2*Math.sin(t)]);}
        poly(pts,{borderColor:col,borderWidth:2},true);
      }
      else if(a.type==="text"){
        const lines=[];
        clean(a.text).split("\n").forEach(par=>{ let ln="";
          par.split(" ").forEach(w=>{ const t=ln?ln+" "+w:w; if(ln&&font.widthOfTextAtSize(t,14)>a.w-4){lines.push(ln);ln=w;} else ln=t; });
          lines.push(ln); });
        lines.forEach((ln,k)=>{
          if(18.2*k+18>a.h+4) return;
          const q=P(a.x+2,a.y+15+18.2*k);
          pg.drawText(ln,{x:q[0],y:q[1],size:14,font,color:col,rotate:PDFLib.degrees(vp.rotation)});
        });
      }
      else if(a.type==="note"){
        poly(box(a.x,a.y,22,22),{color:col,borderColor:hex("#555555"),borderWidth:.8},true);
        try{
          const p1=P(a.x,a.y), p2=P(a.x+22,a.y+22), ctx=pd.context;
          const an=ctx.obj({Type:"Annot",Subtype:"Text",Name:"Note",F:4,C:[1,.83,0],Contents:PDFLib.PDFString.of(clean(a.text)),
            Rect:[Math.min(p1[0],p2[0]),Math.min(p1[1],p2[1]),Math.max(p1[0],p2[0]),Math.max(p1[1],p2[1])]});
          pg.node.addAnnot(ctx.register(an));
        }catch(e){}
      }
    }
    const blob=new Blob([await pd.save()],{type:"application/pdf"}), u=URL.createObjectURL(blob), l=document.createElement("a");
    l.href=u; l.download=d.name.replace(/\.pdf$/i,"")+"-annotated.pdf"; document.body.appendChild(l); l.click(); l.remove(); setTimeout(()=>URL.revokeObjectURL(u),4000);
    d.saved=state(d); updDot(d); ok=true;
    if(skipped.length) alert("Saved, but these form fields could not be written: "+skipped.join(", "));
  }catch(e){ console.error(e); alert("Couldn't save this PDF: "+e.message); }
  finally{ btn.disabled=false; btn.textContent=ok?"Saved ✓":"Download PDF"; if(ok) setTimeout(()=>{btn.textContent="Download PDF";},2000); }
}
$("save").onclick=()=>saveDoc(act);
document.addEventListener("keydown",e=>{ if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"&&act){e.preventDefault();saveDoc(act);} });

/* ---------- fillable form fields ---------- */
function setF(d,n,v){ d.form[n]=v; updDot(d); }
async function fields(d,o,vp){
  const ws=(await o.p.getAnnotations({intent:"display"})).filter(a=>a.subtype==="Widget"&&a.fieldName&&!a.hidden&&!a.pushButton&&["Tx","Btn","Ch"].includes(a.fieldType));
  if(!ws.length||d.closed) return;
  ws.sort((a,b)=>b.rect[3]-a.rect[3]||a.rect[0]-b.rect[0]);
  const L=el("div","forms");
  for(const a of ws){
    const [x1,y1,x2,y2]=vp.convertToViewportRectangle(a.rect), n=a.fieldName, h=Math.abs(y2-y1);
    const cur=n in d.form?d.form[n]:null; let c;
    if(a.fieldType==="Tx"){
      c=document.createElement(a.multiLine?"textarea":"input"); if(!a.multiLine) c.type="text";
      c.value=cur!=null?cur:(Array.isArray(a.fieldValue)?a.fieldValue.join(""):(a.fieldValue||""));
      if(a.maxLen) c.maxLength=a.maxLen;
      c.style.fontSize=(a.multiLine?12*d.scale:Math.max(8,Math.min(h*.7,16*d.scale)))+"px";
      c.oninput=()=>setF(d,n,c.value);
    } else if(a.fieldType==="Btn"&&a.checkBox){
      c=document.createElement("input"); c.type="checkbox";
      c.checked=cur!=null?!!cur:(!!a.fieldValue&&a.fieldValue!=="Off");
      c.onchange=()=>setF(d,n,c.checked);
    } else if(a.fieldType==="Btn"&&a.radioButton){
      c=document.createElement("input"); c.type="radio"; c.name=`r${d.id}_${n}`;
      c.checked=(cur!=null?cur:a.fieldValue)===a.buttonValue;
      c.onchange=()=>{ if(c.checked) setF(d,n,a.buttonValue); };
    } else if(a.fieldType==="Ch"){
      c=document.createElement("select"); c.multiple=!a.combo;
      if(!a.combo) c.size=Math.max(2,Math.round(h/(16*d.scale)));
      else c.append(new Option("",""));
      const sel=[].concat(cur!=null?cur:(a.fieldValue||[]));
      (a.options||[]).forEach(op=>{ const e=new Option(op.displayValue,op.exportValue); e.selected=sel.includes(op.exportValue); c.append(e); });
      c.style.fontSize=Math.max(8,Math.min(h*.7,16*d.scale))+"px";
      c.onchange=()=>setF(d,n,a.combo?c.value:[...c.selectedOptions].map(e=>e.value));
    } else continue;
    c.className="f"; c.dataset.fname=n; c.disabled=!!a.readOnly;
    c.setAttribute("aria-label",a.alternativeText||n);
    Object.assign(c.style,{left:Math.min(x1,x2)+"px",top:Math.min(y1,y2)+"px",width:Math.abs(x2-x1)+"px",height:h+"px"});
    L.append(c);
  }
  o.box.append(L);
}
