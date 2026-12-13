'use strict';
const $=id=>document.getElementById(id);
const ui={
 branch:'M8 5h6m0 0v14m0-7H8m6 7h3 M3 3h5v4H3z M3 10h5v4H3z M17 17h4v4h-4z',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 fit:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',
 chat:'M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-9l-6 4v-4a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2ZM8 8h8m-8 5h5',
 search:'M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0Zm-2 5 6 6',
 external:'M14 4h6v6m0-6L10 14m0-10H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5',
 download:'M4 16v4h16v-4M12 3v13m-5-5 5 5 5-5',
 close:'M5 5l14 14M5 19 19 5',up:'M6 15l6-6 6 6',next:'M9 6l6 6-6 6',add:'M5 12h14M12 5v14',back:'M5 12h14M11 6l-6 6 6 6',check:'M4 13l5 5L20 6',
 cloud:'M6 18a4.5 4.5 0 1 1 .5-9A6 6 0 0 1 18 10a4 4 0 1 1 0 8H6Z',
 play:'M6 4l13 8-13 8Z'
};
const icon=k=>ui[k]?'<svg aria-hidden="true" class="ic" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" fill="'+(k==='play'?'currentColor':'none')+'"><path d="'+ui[k]+'"/></svg>':art[k]||art.box;
document.querySelectorAll('[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i))
const glyph={dispatch:'quick',hire:'person',sabjob:'hazard',builder:'customize',hat:'head',body:'suit',back:'backpack',colours:'palette',saves:'award',complete:'check',guest:'friend',lobby:'crew','lb-job':'job','lb-crew':'crew','lb-mover':'mover',playing:'controller',truck:'load',inspect:'search',meeting:'people',duel:'hand',feedback:'chat',report:'contract',quit:'exit',set:'settings',advanced:'settings',rules:'info',unranked:'public',results:'awards',sabotage:'hazard',join:'link'};
const symbol=k=>icon(glyph[k]||(k.startsWith('board-')?'award':k.startsWith('touch-')?'hand':k));
const mobile=matchMedia('(max-width:900px)');
let syncId=0;
let nodes={},keys=[],selected='home',all=false,notes=[],loaded=false,tab='notes',pending=false,historyStack=[],edit=null,outbox=null;
let ww=0,wh=0,z=1,x=0,y=0,boxes={},drawn=[],initZ=1;
const esc=t=>String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const incoming=k=>keys.filter(id=>Object.hasOwn(nodes[id].links,k))
const outgoing=k=>Object.keys(nodes[k].links)
const neighbors=k=>[...new Set([...outgoing(k),...incoming(k)])]
const thread=k=>notes.filter(n=>n.node===k)
const stamp=n=>new Date(n.updated).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
const pic=k=>'/map/shots/'+k+'.jpg'
const serial=k=>String(keys.indexOf(k)+1).padStart(2,'0')
function warn(msg){$('alert').textContent=msg;$('alert').hidden=false;clearTimeout(warn.t);warn.t=setTimeout(()=>$('alert').hidden=true,4800)}
function place(k,left,top,w,h,side=''){boxes[k]={k,left,top,w,h,side,cx:left+w/2,cy:top+h/2}}
function layout(){
 boxes={};drawn=[];
 const vp=$('viewport'),small=vp.clientWidth<590
 if(!all){
  const items=selected==='home'?outgoing('home'):neighbors(selected);
  let left=[],right=[];
  if(selected==='home'){left=items.slice(0,5);right=items.slice(5)}
  else {
   for(const k of items){
    if((!nodes[selected].links[k]||k===nodes[selected].parent)&&nodes[k].parent!==selected)left.push(k);else right.push(k)
   }
   while(right.length-left.length>1)left.push(right.shift())
   while(left.length-right.length>1)right.unshift(left.pop())
  }
  if(small){
   ww=410;const rows=Math.max(left.length,right.length);wh=114+rows*69
   place(selected,104,0,202,95,'hub')
   for(const [s,arr] of [[0,left],[1,right]])arr.forEach((k,i)=>{place(k,s?225:0,114+i*69,185,58,s?'right':'left');drawn.push([selected,k])})
  }else{
   ww=902;const rows=Math.max(left.length,right.length);wh=Math.max(342,rows*112-30)
   place(selected,320,(wh-201)/2,262,201,'hub')
   for(const [s,arr] of [[0,left],[1,right]])arr.forEach((k,i)=>{place(k,s?664:0,wh/2+(i-(arr.length-1)/2)*112-41,238,82,s?'right':'left');drawn.push([selected,k])})
  }
 }else{
  // The full tree shows first entry paths. Selecting a node also draws its cross-links.
  const children=k=>keys.filter(id=>nodes[id].parent===k)
  let row=0;ww=0
  function tree(id,depth){
    const kids=children(id),ys=kids.map(c=>tree(c,depth+1)),cy=ys.length?(ys[0]+ys.at(-1))/2:row++*88+34;
    const lx=depth*303;place(id,lx,cy-34,224,68,depth%2?'right':'left');ww=Math.max(ww,lx+224)
    for(const k of kids)drawn.push([id,k])
    return cy
  }
  tree('home',0);wh=row*88
  for(const k of neighbors(selected))if(nodes[k].parent!==selected&&nodes[selected].parent!==k)drawn.push([selected,k,'cross'])
 }
 $('world').style.width=ww+'px';$('world').style.height=wh+'px';
 $('world').className=(!all&&small?'compact ':'')+(all?'tree':'')
 renderGraph()
}
function dot(x,y,c){return '<circle cx="'+x+'" cy="'+y+'" r="5" fill="'+c+'" stroke="#0d1827" stroke-width="2"/>'}
function wire([a,b,extra]){
 let u=boxes[a],v=boxes[b],rev=u.cx>v.cx,active=a===selected||b===selected,c=all?(active?(extra?'#ffb65a':'#59e0d0'):'#50687f'):v.side==='left'?'#45dacb':'#ffa445'
 let x1=u.left+(rev?0:u.w),x2=v.left+(rev?v.w:0),y1=u.cy,y2=v.cy,d
 if(!all && $('world').classList.contains('compact')){
  x1=u.cx;y1=u.top+u.h;let bend=rev?199:211
  d='M'+x1+' '+y1+' Q'+bend+' '+y1+' '+bend+' '+(y1+12)+' V'+(y2-10)+' Q'+bend+' '+y2+' '+x2+' '+y2
 }else if(extra&&u.cx===v.cx){
  x1=u.left+u.w;x2=x1;d='M'+x1+' '+y1+' C'+(x1+91)+' '+y1+' '+(x2+91)+' '+y2+' '+x2+' '+y2
 }else{
  let bend=(x1+x2)/2
  d='M'+x1+' '+y1+' C'+bend+' '+y1+' '+bend+' '+y2+' '+x2+' '+y2
 }
 const direction=nodes[a].links[b]?1:-1
 return '<path d="'+d+'" fill="none" stroke="'+c+'" opacity="'+(active?'.9':'.65')+'" stroke-width="'+(active?2.6:2)+'" '+(extra?'stroke-dasharray="7 5"':'')+(!all?' data-dir="'+direction+'"':'')+'/>'+(all?dot(x1,y1,c)+dot(x2,y2,c):'')
}
function arrows(){
 if(all||$('world').classList.contains('compact'))return
 let html=''
 for(const p of $('wires').querySelectorAll('[data-dir]')){
  const t=p.getTotalLength()-16,point=p.getPointAtLength(t),last=p.getPointAtLength(t-1)
  const angle=Math.atan2(point.y-last.y,point.x-last.x)*180/Math.PI+(p.dataset.dir==='-1'?180:0)
  html+='<path d="M-4 -5L2 0L-4 5" transform="translate('+point.x+' '+point.y+') rotate('+angle+')" stroke="'+p.getAttribute('stroke')+'" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
 }
 $('wires').insertAdjacentHTML('beforeend',html)
}
function renderGraph(){
 $('wires').innerHTML=drawn.map(wire).join('');arrows()
 $('nodes').innerHTML=Object.values(boxes).map(({k,left,top,w,h,side})=>{
  const n=nodes[k],hub=side==='hub',num=outgoing(k).length;
  let title=n.title
  const content=hub?'<img src="'+pic(k)+'" alt=""><div>'+symbol(k)+title+'</div>':'<span class="symbol">'+symbol(k)+'</span><div><strong>'+title+'</strong><small>'+n.group+' · '+num+' route'+(num===1?'':'s')+'</small></div>'
  const ports=all?'':(side!=='left'?'<i class="port l"></i>':'')+(side!=='right'?'<i class="port r"></i>':'')
  return '<button class="node '+(side==='right'?'amber ':'')+(hub?'hub ':'')+(selected===k?'active':'')+'" style="left:'+left+'px;top:'+top+'px;width:'+w+'px;height:'+h+'px" data-node="'+k+'" aria-label="'+title+'" title="'+esc(k===selected?'Write a note':nodes[selected].links[k]||nodes[k].links[selected]||n.title)+'">'+content+ports+'<b class="bubble" hidden></b></button>'
 }).join('')
 badges()
}
function badges(){
 for(const el of document.querySelectorAll('[data-node]')){
  const a=thread(el.dataset.node),b=el.querySelector('.bubble')
  b.hidden=!a.length;b.textContent=a.length;b.classList.toggle('done',a.every(m=>m.resolved))
 }
}
function transform(){
 $('world').style.transform='translate('+x+'px,'+y+'px) scale('+z+')'
 $('scale').textContent=Math.round(z*100)+'%'
}
function fit(center=false){
 const v=$('viewport'),w=v.clientWidth,h=v.clientHeight
 initZ=Math.max(.06,Math.min((w-(w<590?26:72))/ww,(h-(h<410?87:w<590?144:185))/wh,all?1:1.26))
 z=center?Math.max(initZ,.79):initZ
 x=w/2-(center?boxes[selected].cx:ww/2)*z;y=h/2-(center?boxes[selected].cy:wh/2)*z;transform()
}
function zoom(f,px=$('viewport').clientWidth/2,py=$('viewport').clientHeight/2){
 const q=Math.min(2.8,Math.max(Math.min(initZ,.32),z*f))
 x=px-(px-x)*q/z;y=py-(py-y)*q/z;z=q;transform()
}
function mode(v){all=v;$('overview').setAttribute('aria-pressed',v);$('connections').setAttribute('aria-pressed',!v);$('tip').innerHTML=v?'Entry paths <i></i> Dashed links show other routes':'Drag to pan <i></i> Scroll to zoom';layout();fit(v)}
$('overview').onclick=()=>mode(true);$('connections').onclick=()=>mode(false)
$('less').onclick=()=>zoom(.8);$('more').onclick=()=>zoom(1.25);$('fit').onclick=()=>fit();$('scale').onclick=()=>fit(all)
let touches=new Map(),dragged=false,dist=0,start
const vp=$('viewport')
vp.addEventListener('wheel',e=>{e.preventDefault();let r=vp.getBoundingClientRect();zoom(Math.exp(Math.max(-.35,Math.min(.35,-e.deltaY*.002))),e.clientX-r.left,e.clientY-r.top)},{passive:false})
vp.onpointerdown=e=>{
 if(e.button!==0)return
 if(!touches.size){dragged=false;start=[e.clientX,e.clientY]}
 touches.set(e.pointerId,[e.clientX,e.clientY]);dist=0
}
vp.onpointermove=e=>{
 let last=touches.get(e.pointerId);if(!last)return
 if(!dragged&&Math.hypot(e.clientX-start[0],e.clientY-start[1])<5)return
 dragged=true;vp.setPointerCapture(e.pointerId);vp.classList.add('dragging')
 touches.set(e.pointerId,[e.clientX,e.clientY])
 if(touches.size>1){
  let [a,b]=touches.values(),d=Math.hypot(a[0]-b[0],a[1]-b[1]),r=vp.getBoundingClientRect()
  if(dist>0)zoom(d/dist,(a[0]+b[0])/2-r.left,(a[1]+b[1])/2-r.top)
  dist=d
 }else{x+=e.clientX-last[0];y+=e.clientY-last[1];transform()}
}
function end(e){touches.delete(e.pointerId);if(!touches.size)vp.classList.remove('dragging')}
window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end)
vp.onclick=e=>{
 const k=e.target.closest('[data-node]')?.dataset.node
 if(!k||dragged&&e.detail)return
 if(k===selected){if(all)mode(false);else{switchTab('notes');$('entry').focus()}}
 else choose(k,false,all)
}
const draftKey=k=>'starside-draft-'+k
const drafts={}
function draft(k){
 try{return drafts[k]??localStorage.getItem(draftKey(k))??''}catch{return drafts[k]||''}
}
function remember(k,v){
 drafts[k]=v
 try{if(v)localStorage.setItem(draftKey(k),v);else localStorage.removeItem(draftKey(k))}catch{}
}
function state(s,w=false){$('state').className=w?'warn':'';$('state').innerHTML=(w?'':icon('cloud'))+esc(s)}
function compose(){
 edit=null;$('entry').value=draft(selected);$('label').textContent='Add a note';$('cancel').hidden=true;$('save').innerHTML=icon('add')+'Save note'
 state($('entry').value?'Unsent draft':loaded?'Workspace connected':'Connecting…')
}
$('entry').oninput=()=>{
 if(!edit)remember(selected,$('entry').value)
 state($('entry').value?'Not saved':'Workspace connected')
}
$('cancel').onclick=compose
function switchTab(v,expand=true){
 tab=v
 for(const k of ['notes','routes']){$(k).hidden=k!==v;$(k+'Tab').classList.toggle('on',k===v)}
 if(expand&&mobile.matches)$('panel').classList.add('expanded')
 $('scroll').scrollTop=0
}
$('notesTab').onclick=()=>switchTab('notes')
$('routesTab').onclick=()=>switchTab('routes')
$('head').onclick=e=>{if(mobile.matches&&!e.target.closest('a'))$('panel').classList.toggle('expanded')}
function renderPanel(){
 const n=nodes[selected]
 $('serial').textContent='Screen '+serial(selected)+' / '+keys.length+'  ·  '+n.group
 $('name').textContent=n.title
 $('preview').href='/demo/?screen='+selected
 $('shot').src=pic(selected);$('shot').alt=n.title+' preview'
 $('launch').href='/demo/?screen='+selected
 $('back').disabled=!historyStack.length
 let html=''
 for(const dir of ['out','in']){
  const items=dir==='out'?outgoing(selected):incoming(selected)
  if(!items.length)continue
  html+='<h3>'+(dir==='out'?'Goes to':'Opens from')+' · '+items.length+'</h3>'
  for(const k of items){
   let label=dir==='out'?n.links[k]:nodes[k].links[selected]
   html+='<button class="route" data-route="'+k+'">'+symbol(k)+'<div>'+nodes[k].title+'<small>'+esc(label)+'</small></div>'+icon('next')+'</button>'
  }
 }
 $('routes').innerHTML=html;$('routesTab').querySelector('b').textContent=outgoing(selected).length+incoming(selected).length
 compose();renderThread()
}
function choose(k,back=false,keep=false,expand=false){
 if(!Object.hasOwn(nodes,k)||pending)return
 if(edit&&$('entry').value!==edit.text&&!confirm('Discard unsaved changes to this note?'))return
 if(k!==selected&&!back)historyStack.push(selected)
 selected=k
 history.replaceState(null,'','#'+k)
 $('matches').hidden=true;$('search').value='';$('search').blur()
 if(!keep&&all)mode(false);else if(all)renderGraph();else{layout();fit()}
 if(!expand)$('panel').classList.remove('expanded')
 renderPanel();switchTab(expand?'notes':tab,expand)
}
$('back').onclick=()=>{if(!pending&&historyStack.length)choose(historyStack.pop(),true)}
$('home').onclick=()=>choose('home')
$('routes').onclick=e=>{let id=e.target.closest('[data-route]')?.dataset.route;if(id)choose(id)}
function renderThread(){
 $('total').textContent=notes.length
 let a=thread(selected).reverse()
 $('notesTab').querySelector('b').textContent=a.length
 $('thread').innerHTML=a.length?a.map(n=>'<article class="note" data-id="'+n.id+'"><div class="meta"><b class="'+(n.resolved?'resolved':'')+'">'+(n.resolved?'Resolved':'Open')+'</b><time>'+stamp(n)+'</time></div><p>'+esc(n.text)+'</p><div class="actions"><button data-action="edit">Edit</button><button data-action="'+(n.resolved?'reopen':'resolve')+'">'+(n.resolved?'Reopen':icon('check')+'Resolve')+'</button></div></article>').join(''):'<div class="empty">'+icon('chat')+(loaded?'No notes on this screen yet.':'Waiting for workspace…')+'</div>'
 badges();if($('inbox').open)renderList()
}
async function reload(){
 if(pending)return
 const request=++syncId
 try{
  const r=await fetch('/map/notes',{cache:'no-store'})
  if(!r.ok)throw Error()
  const data=await r.json()
  if(pending||request!==syncId)return
  notes=data.notes;loaded=true;renderThread()
  if(!edit&&!$('entry').value)state('Workspace connected')
 }catch{loaded=false;state('Could not load notes',true);warn('Workspace unavailable. Reconnect and reload to see saved notes.')}
}
async function submit(data){
 if(pending)return
 syncId++;pending=true;$('save').disabled=true;$('entry').readOnly=true;$('cancel').disabled=true
 state('Saving…')
 try{
  const r=await fetch('/map/notes',{method:'POST',headers:{'Content-Type':'application/json','X-Menu-Review':'1'},body:JSON.stringify(data)})
  if(r.status===409){
   notes=(await r.json()).notes;renderThread()
   state('Note changed elsewhere',true);warn('The latest version is below. Copy any edits before reopening it.');return
  }
  if(!r.ok)throw Error()
  const result=await r.json()
  notes=result.notes;loaded=true
  if(data.action==='add'){remember(selected,'');outbox=null}
  if(['add','edit'].includes(data.action))compose()
  renderThread();state($('entry').value?'Unsent draft':'Saved to workspace');if(data.action==='add')$('scroll').scrollTo(0,Math.max(0,$('thread').offsetTop-$('compose').offsetTop-65))
 }catch{state('Save failed. Retry.',true);warn('The workspace did not confirm this change. Keep your draft and retry.')}
 finally{pending=false;$('save').disabled=false;$('entry').readOnly=false;$('cancel').disabled=false}
}
$('compose').onsubmit=e=>{
 e.preventDefault()
 let text=$('entry').value.trim()
 if(!text){state('Write a note first',true);$('entry').focus();return}
 if(edit)return submit({action:'edit',node:selected,text,id:edit.id,revision:edit.revision})
 if(!outbox||text!==outbox.text||outbox.node!==selected)outbox={action:'add',node:selected,id:Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join(''),text}
 submit(outbox)
}
$('thread').onclick=e=>{
 const action=e.target.closest('button')?.dataset.action
 if(!action||pending)return
 const n=notes.find(v=>v.id===e.target.closest('article').dataset.id)
 if(action==='edit'){
  if(edit&&$('entry').value!==edit.text&&!confirm('Discard unsaved changes to this note?'))return
  edit=n;$('label').textContent='Edit note';$('entry').value=n.text;$('cancel').hidden=false;$('save').textContent='Save changes';$('entry').focus();$('scroll').scrollTop=0;state('Editing')
 }else if(edit)warn('Save or cancel your edit first.')
 else submit({action,node:selected,id:n.id,revision:n.revision})
}
function renderList(){
 const filter=$('filter').value
 let a=notes.filter(n=>filter==='all'||n.resolved===(filter==='resolved')).sort((a,b)=>b.updated.localeCompare(a.updated))
 $('list').innerHTML=a.map(n=>'<button class="inboxItem" data-id="'+n.id+'" data-target="'+n.node+'"><strong>'+esc(n.screen)+'</strong> <small> · '+(n.resolved?'Resolved':'Open')+' · '+stamp(n)+'</small><p>'+esc(n.text)+'</p></button>').join('')||'<div class="empty">No matching notes.</div>'
}
$('list').onclick=e=>{
 const item=e.target.closest('[data-target]');if(!item)return
 $('inbox').close();choose(item.dataset.target,false,false,true)
 $('thread').querySelector('[data-id="'+item.dataset.id+'"]')?.scrollIntoView({block:'nearest'})
}
$('filter').onchange=renderList
$('allNotes').onclick=()=>{renderList();$('inbox').showModal();reload()}
$('close').onclick=()=>$('inbox').close()
$('export').onclick=async()=>{
 await reload();if(!loaded)return
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,notes},null,2)],{type:'application/json'}))
 a.download='just-move-it-notes.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function find(){
 let term=$('search').value.trim().toLowerCase()
 let results=keys.filter(k=>[nodes[k].title,nodes[k].group,k,serial(k)].join(' ').toLowerCase().includes(term)||thread(k).some(n=>n.text.toLowerCase().includes(term)))
 $('matches').innerHTML=results.map(k=>'<button data-find="'+k+'">'+symbol(k)+nodes[k].title+'<small>'+nodes[k].group+'</small></button>').join('')||'<p>No matching screens.</p>'
 $('matches').hidden=false
}
$('search').onfocus=find;$('search').oninput=find
$('matches').onclick=e=>{const k=e.target.closest('button')?.dataset.find;if(k)choose(k)}
$('search').onkeydown=e=>{if(e.key==='Enter')$('matches').querySelector('button')?.click();if(e.key==='ArrowDown'){$('matches').querySelector('button')?.focus();e.preventDefault()}}
$('matches').onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();(e.key==='ArrowDown'?e.target.nextElementSibling:e.target.previousElementSibling||$('search'))?.focus()}}
document.addEventListener('pointerdown',e=>{
 if(!e.target.closest('#searchBox'))$('matches').hidden=true
 if(mobile.matches&&$('panel').classList.contains('expanded')&&!e.target.closest('aside,dialog,header'))$('panel').classList.remove('expanded')
})
document.addEventListener('keydown',e=>{
 if($('inbox').open)return
 if(e.key==='Escape'){$('matches').hidden=true;$('search').blur();$('panel').classList.remove('expanded');return}
 if(e.target===$('entry')&&e.key==='Enter'&&(e.ctrlKey||e.metaKey)){$('compose').requestSubmit();e.preventDefault();return}
 if(e.target.closest('input,textarea,select'))return
 if(e.key==='/'){e.preventDefault();$('search').focus()}
})
window.addEventListener('beforeunload',e=>{if(pending||edit&&edit.text!==$('entry').value){e.preventDefault();e.returnValue=''}})
window.addEventListener('focus',()=>{if(keys.length)reload()})
window.addEventListener('hashchange',()=>choose(location.hash.slice(1)))
async function boot(){
 nodes=await (await fetch('/map/map.json')).json();keys=Object.keys(nodes);$('count').textContent=keys.length
 const k=location.hash.slice(1)
 if(Object.hasOwn(nodes,k))selected=k
 choose(selected,true);reload()
 let timer
 new ResizeObserver(()=>{clearTimeout(timer);timer=setTimeout(()=>{layout();fit(all)},100)}).observe(vp)
}
boot().catch(err=>{console.error(err);warn('The map could not load. Please refresh the preview.')})
