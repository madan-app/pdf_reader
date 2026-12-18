pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const $=id=>document.getElementById(id), viewer=$("viewer"), thumbs=$("thumbs");
let pdf=null, scale=1, pages=[], texts=[], term="", hitPages=[], hi=-1, cur=1, io, tio;

async function openFile(file){
  if(!file||file.type!=="application/pdf") return alert("Choose a PDF file.");
  const data=new Uint8Array(await file.arrayBuffer());
  try{ pdf=await pdfjsLib.getDocument({data}).promise; }
  catch(e){ return alert("This file couldn't be opened. It may be damaged or password-protected."); }
  $("docName").textContent=file.name; $("pageTotal").textContent="/ "+pdf.numPages;
  texts=[]; term=""; hitPages=[]; $("hits").textContent=""; $("search").value="";
  const w=(await pdf.getPage(1)).getViewport({scale:1}).width;
  scale=Math.min(2,(viewer.clientWidth-48)/w); await build(1);
}

async function build(goTo){
  viewer.innerHTML=""; thumbs.innerHTML=""; pages=[];
  io&&io.disconnect(); tio&&tio.disconnect();
  io=new IntersectionObserver(es=>es.forEach(e=>e.isIntersecting&&render(+e.target.dataset.n)),{root:viewer,rootMargin:"600px 0px"});
  tio=new IntersectionObserver(es=>es.forEach(e=>e.isIntersecting&&thumb(+e.target.dataset.n)),{root:thumbs,rootMargin:"300px 0px"});
  $("zoomLbl").textContent=Math.round(scale*100)+"%";
  for(let i=1;i<=pdf.numPages;i++){
    const p=await pdf.getPage(i), vp=p.getViewport({scale}), v1=p.getViewport({scale:1}), ts=108/v1.width;
    const box=document.createElement("div"); box.className="page"; box.dataset.n=i;
    box.style.width=vp.width+"px"; box.style.height=vp.height+"px"; viewer.appendChild(box); io.observe(box);
    const t=document.createElement("button"); t.className="thumb"; t.dataset.n=i; t.textContent=i;
    t.style.minHeight=(v1.height*ts+28)+"px"; t.onclick=()=>go(i); thumbs.appendChild(t); tio.observe(t);
    pages.push({p,box,ts,done:false,tdone:false});
  }
  go(goTo||1);
}

async function render(i){
  const o=pages[i-1]; if(!o||o.done) return; o.done=true;
  const vp=o.p.getViewport({scale}), dpr=window.devicePixelRatio||1, c=document.createElement("canvas");
  c.width=vp.width*dpr; c.height=vp.height*dpr; c.style.width=vp.width+"px"; c.style.height=vp.height+"px";
  o.box.appendChild(c);
  await o.p.render({canvasContext:c.getContext("2d"),viewport:vp,transform:dpr!==1?[dpr,0,0,dpr,0,0]:null}).promise;
  const tl=document.createElement("div"); tl.className="textLayer"; tl.style.setProperty("--scale-factor",scale); o.box.appendChild(tl);
  await pdfjsLib.renderTextLayer({textContentSource:await o.p.getTextContent(),container:tl,viewport:vp,textDivs:[]}).promise;
  mark(i);
}

async function thumb(i){
  const o=pages[i-1]; if(!o||o.tdone) return; o.tdone=true;
  const vp=o.p.getViewport({scale:o.ts}), c=document.createElement("canvas");
  c.width=vp.width; c.height=vp.height;
  await o.p.render({canvasContext:c.getContext("2d"),viewport:vp}).promise;
  thumbs.children[i-1].prepend(c);
}

function go(i){
  i=Math.max(1,Math.min(pdf.numPages,i||1));
  viewer.scrollTo({top:pages[i-1].box.offsetTop-16}); setCur(i);
}
function setCur(i){
  cur=i; if(document.activeElement!==$("pageNum")) $("pageNum").value=i;
  [...thumbs.children].forEach((t,k)=>t.classList.toggle("on",k+1===i));
  const on=thumbs.children[i-1]; on&&on.scrollIntoView({block:"nearest"});
}
viewer.addEventListener("scroll",()=>{
  if(!pdf) return;
  const y=viewer.scrollTop+viewer.clientHeight/3; let n=1;
  for(let k=0;k<pages.length;k++){ if(pages[k].box.offsetTop<=y) n=k+1; else break; }
  if(n!==cur) setCur(n);
},{passive:true});

function zoom(s){ if(!pdf) return; scale=Math.max(.25,Math.min(4,s)); build(cur); }
async function fit(){ if(!pdf) return; const w=(await pdf.getPage(cur)).getViewport({scale:1}).width; zoom((viewer.clientWidth-48)/w); }

async function pageText(i){
  if(texts[i]==null){ const tc=await (await pdf.getPage(i)).getTextContent(); texts[i]=tc.items.map(x=>x.str).join(" ").toLowerCase(); }
  return texts[i];
}
function mark(i){
  pages[i-1].box.querySelectorAll(".textLayer span").forEach(s=>s.classList.toggle("hit",!!term&&s.textContent.toLowerCase().includes(term)));
}
async function search(){
  if(!pdf) return;
  const q=$("search").value.trim().toLowerCase();
  if(q!==term){
    term=q; hitPages=[]; hi=-1; let n=0;
    if(q) for(let i=1;i<=pdf.numPages;i++){ const m=(await pageText(i)).split(q).length-1; if(m){ hitPages.push(i); n+=m; } }
    $("hits").textContent=q?(n?n+" matches":"No matches"):"";
    pages.forEach((o,k)=>o.done&&mark(k+1));
  }
  if(!hitPages.length) return;
  hi=(hi+1)%hitPages.length; go(hitPages[hi]);
}

$("openBtn").onclick=()=>$("file").click();
$("file").onchange=e=>openFile(e.target.files[0]);
$("zoomIn").onclick=()=>zoom(scale*1.2);
$("zoomOut").onclick=()=>zoom(scale/1.2);
$("fit").onclick=fit;
$("pageNum").onchange=e=>pdf&&go(+e.target.value);
$("search").onkeydown=e=>e.key==="Enter"&&search();
["dragover","dragenter"].forEach(ev=>document.addEventListener(ev,e=>{e.preventDefault();document.body.classList.add("drag");}));
["dragleave","drop"].forEach(ev=>document.addEventListener(ev,e=>{e.preventDefault();document.body.classList.remove("drag");}));
document.addEventListener("drop",e=>openFile(e.dataTransfer.files[0]));
