'use strict'
const $=id=>document.getElementById(id),root=$('root')
const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const screenNames={home:'Main menu',modes:'Play modes',social:'Social',account:'Account',rewards:'Rewards',lobby:'Job lobby',crew:'Crew & record',settings:'Settings',game:'Gameplay',pause:'Pause'}
let view='home',play='solo-online',job='full',queue='solo',difficulty='normal',access='public',period='daily',scope='everyone',master='locker',part='movers',prefs='audio',backTo='home'
let sent=new Set(),invited=true,claimed=false,linked=false,pals=['Atlas'],outgoing=[],pads=new Set(),scanned=false
let equip=0,wear=0,selection=0,pickSuit=0,colour='',chosen='',gear=0,gearPick=0,page=0,editing='',lesson=0,match='quick',scrollAt=0
const config={fx:true,music:true,sfx:75,song:55,quality:'auto',camera:'normal-cam',language:'English',motion:false,vibrate:true,hints:true,contrast:false}
const colours=['#ffca32','#ff6827','#ff95df','#e93946','#ab77ec','#2ea7ff','#38ddca','#91d846','#fff4d7','#bccdda','#856455','#263f5b']
const gearNames=['None','Head','Face','Backpack','Handheld','Badge'],gearGlyphs=['box','head','face','backpack','hand','badge']
const boardNames=['daily','weekly','season','tournament']
const img=(k,cls='')=>A[k]?'<img class="'+cls+'" data-asset="'+k+'" src="'+A[k][2]+'" alt="">':''
const title=k=>C[k]?.name||k
const groups=(keys,selected='',count=keys.length)=>'<div class="group" style="--cols:'+count+'">'+keys.map(k=>btn(k,k===selected)).join('')+'</div>'
function btn(k,sel=false,off=false,extra=''){
 const spec=C[k],st=off?'disabled':sel?'selected':'rest'
 return '<button class="art '+(spec.family==='home'?'home-key':spec.family)+'" data-k="'+k+'" aria-label="'+esc(spec.name)+'" '+(spec.states.selected?'aria-pressed="'+sel+'" ':'')+(off?'disabled':'')+'>'+img(k+'-'+st)+extra+'</button>'
}
function update(el){
 if(!el)return
 const k=el.dataset.k,st=el.disabled?'disabled':el.matches(':active')?'pressed':el.matches(':focus-visible')?'focused':el.matches(':hover')&&matchMedia('(hover:hover)').matches?'hover':el.getAttribute('aria-pressed')==='true'?'selected':'rest'
 const id=k+'-'+st,i=el.firstElementChild
 if(i.dataset.asset!==id){i.dataset.asset=id;i.src=A[id][2]}
}
for(const type of ['pointerover','pointerout','pointerdown','pointerup','focusin','focusout','keyup','keydown'])document.addEventListener(type,e=>{
 const b=e.target.closest?.('[data-k]');if(b)requestAnimationFrame(()=>update(b))
})
const basePalette=['#ffca32','#48baf3','#93e354','#cc93ff','#fa8158','#3fd6b6','#f37ca3','#e8edf3']
const avatarCache={}
function avatar(i,swatch='',addon=0){
 const j=i%8,k='mover-'+j,c=swatch||basePalette[j],ref=[i,c,addon].join('-')
 if(!avatarCache[ref]){
 let src=atob(A[k][2].split(',')[1]).replaceAll(basePalette[j],c)
 if(i>=8)src=src.replaceAll(['#ee6327','#9c8aff','#ff8c41','#5adbfe','#ffe73a'][j%5],colours[(i+5)%12])
 let badge=['','<path d="M67 44L58 12 100 29 119 4 142 28 183 10 170 44Z" fill="#ffb52b" stroke="#101b28" stroke-width="5"/>','<path d="M70 91L82 64H114L102 91ZM125 92L137 64H171L159 92Z" opacity=".6" fill="#42ffeb"/>','<rect x="20" y="108" width="36" height="65" rx="12" fill="#36dde0" stroke="#101b28" stroke-width="5"/>','<rect x="167" y="124" width="65" height="54" rx="6" fill="#f8a127" stroke="#101b28" stroke-width="5"/><path d="M191 126h16v21h-16Z" fill="#fff2d0"/>','<circle cx="120" cy="148" r="14" fill="#23dfd4" stroke="#101b28" stroke-width="4"/><path d="M113 148l6 6 9-12" fill="none" stroke="#101b28" stroke-width="3"/>'][addon]
 avatarCache[ref]='data:image/svg+xml;base64,'+btoa(src.replace('</svg>',badge+'</svg>'))
 }
 return '<img data-asset="'+k+'" class="mover" alt="'+esc(R[i][0])+'" src="'+avatarCache[ref]+'">'
}
function tint(i,s,c){return c||(s===0?basePalette[i%8]:S[s][1])}
function stage(i=equip,s=wear,c=colour,g=gear){return '<div class="stage">'+img('stage','base')+avatar(i,tint(i,s,c),g)+'</div>'}
let last={job:'full',difficulty:'normal',queue:'solo',period:'daily',access:'public'}
function subtitle(s=last){return s.job==='contracts'?title(s.period)+' contract · '+title(s.difficulty)+' AI':title(s.job)+' · '+(s.queue==='solo'?title(s.difficulty)+' AI':title(s.queue)+(s.queue==='unranked'?' · '+title(s.access):''))}
function home(){
 return '<section class="home"><div class="top"><button data-act="profile" aria-label="View employee record" class="profile"><span class="mini">'+avatar(equip,tint(equip,wear,colour),gear)+'</span><span><b>'+esc(R[equip][0])+'</b><small>Certified Mover</small></span></button><div class="line">'+btn('account')+btn('settings')+'</div></div>'+img('logo','brand')+stage()+'<div class="dock"><div class="group midgrid">'+btn('play-modes')+btn('crew-record')+btn('social',false,false,invited?img('badge-one','pip'):'')+btn('rewards',false,false,claimed?'':img('badge-pip','pip small'))+'</div>'+btn('quick')+'<div class="summary">'+subtitle()+'</div></div></section>'
}
function sheet(label,inside,tabs='',cls=''){
 return '<div class="overlay"><section class="sheet paper '+cls+'" role="dialog" aria-modal="true" aria-label="'+label+'"><div class="sheethead"><h1>'+label+'</h1><i class="stripes"></i>'+btn('close')+'</div>'+tabs+'<div class="scroll content">'+inside+'</div></section></div>'
}
function boardTabs(){return groups(boardNames,period)}
function modes(){
 let body=''
 if(play==='solo-online'){
  body=groups(['full','sab','contracts'],job)+img('card-'+job)
  body+=job==='contracts'?boardTabs():groups(['solo','unranked','ranked'],queue)
  if(queue==='unranked'&&job!=='contracts')body+=groups(['public','private'],access)
  body+='<div class="level"><div class="caps">AI difficulty</div>'+groups(['easy','normal','hard'],difficulty)+'</div>'+btn(job==='contracts'?'launch':'start')
 }else if(play==='training')body=img('card-training')+btn('start-training')
 else{
  body='<p class="pad">Press Start on a controller or tap a slot to join or leave.</p>'
  for(let i=1;i<=4;i++)body+='<button data-act="pad" data-num="'+i+'" aria-label="Player '+i+'" aria-pressed="'+pads.has(i)+'">'+img('player-'+i+(pads.has(i)?'-on':'-off'))+'</button>'
  body+=btn('scan')+(scanned?'<p class="pad">'+countPads()+' connected · '+pads.size+' joined</p>':'')+(pads.size<2?btn('join',false,true):btn('lobby'))
 }
 return sheet('Play Modes',body,'<div class="modebar">'+groups(['solo-online','couch','training'],play)+'</div>')
}
function lobby(){
 return sheet('Job lobby','<div class="pad row">'+Array.from(pads).sort().map(n=>'<div>'+avatar(n-1)+'<center>P'+n+'</center></div>').join('')+'</div>'+groups(['full','sab','contracts'],job)+img('card-'+job)+(job==='contracts'?boardTabs():'')+btn('couch-start'))
}
function social(){
 let s='<h3 class="pad">Friend requests</h3>'
 s+=invited?'<div class="info request">'+avatar(3)+'<div><strong>Vega</strong></div><div class="line friendActions">'+btn('accept')+btn('decline')+'</div></div>':'<p class="info">No pending requests.</p>'
 s+='<div class="info"><h3>Your friend code</h3><div class="line between short"><span class="code">STAR-8421</span>'+btn('copy')+'</div></div><div class="info"><h3>Add a friend</h3><div class="line short"><input id="friend-code" class="input" placeholder="Their friend code" maxlength="12" aria-label="Their friend code">'+btn('add')+'</div><small id="friend-msg" role="status">'+(outgoing.length?'Sent to '+esc(outgoing.join(', ')):'')+'</small></div>'
 s+='<h3 class="pad">Friends</h3>'+pals.map((p,i)=>'<div class="info line between">'+p+'<div style="width:115px" data-friend="'+p+'">'+btn(sent.has(p)?'invited':'invite',false,sent.has(p))+'</div></div>').join('')
 return sheet('Social',s)
}
function account(){
 return sheet('Account','<div class="info line gap"><div style="width:78px">'+avatar(equip,tint(equip,wear,colour),gear)+'</div><div><h2>'+esc(R[equip][0])+'</h2><p>Certified Mover · 1,420 XP</p></div></div>'+img('card-device')+(linked?'<div class="info">Demo link code <strong class="code">STAR-DEMO</strong></div>':btn('link')))
}
function rewards(){
 return sheet('Rewards','<div class="pad"><span class="stamp">'+(claimed?'Claimed':'Earned')+'</span></div>'+img('card-earned')+(claimed?'<div class="info line between">Sample code <b class="code">DEMO-15</b></div>'+btn('claimed',false,true):btn('claim')))
}
function deephead(name,tabs){return '<div class="deephead paper">'+btn('back')+'<h1>'+name+'</h1><i class="stripes"></i>'+tabs+'</div>'}
function suitIcon(i){return '<svg viewBox="0 0 112 104" aria-hidden="true" stroke="#101b28" stroke-width="3.5" stroke-linejoin="round"><path d="M34 16L16 25 6 51 24 60 29 53V91H83V53L88 60 106 51 96 25 78 16 68 12H44Z" fill="'+S[i][1]+'"/><path d="M37 17Q56 47 75 17L68 12Q56 21 44 12Z" fill="#22384c"/><path d="M16 35L28 41M96 35L84 41M34 78H78" stroke="#fff" stroke-width="5"/><rect x="47" y="44" width="18" height="16" rx="3" fill="#ffeed7"/></svg>'}
function locker(){
 const suits=part==='suits',movers=part==='movers',isGear=part==='gear',len=movers?25:suits?35:6,num=movers?selection:suits?pickSuit:gearPick
 const caption=movers?'Your movers (21 / 25)':suits?'Suits (4 / 35)':'Gear slots'
 let content=''
 if(editing){
  content='<div class="info"><h3>'+ (editing==='rename'?'Rename mover':'Manage mover')+'</h3><p>'+esc(R[selection][1])+'</p><p><input class="input fill" maxlength="16" id="newName" aria-label="Mover name" value="'+esc(R[selection][0])+'"></p></div>'+groups(['reset','save'])
  if(editing==='manage')content+='<h3>Customize appearance</h3>'+groups(['suits','colors','gear'],part)
 }else if(part==='colors'){
  content='<h3 class="pad">Suit color</h3><div class="swatches">'+colours.map((c,i)=>'<button aria-label="Color '+(i+1)+'" style="--colour:'+c+'" aria-pressed="'+(c===tint(selection,pickSuit,chosen))+'" data-act="swatch" data-color="'+c+'"></button>').join('')+'</div><div class="line">'+btn('reset')+'</div>'+btn('apply')
 }else{
  content='<div class="line pagebar between"><h3>'+caption+'</h3>'+(isGear?'':'<div class="row">'+btn('prev',false,page===0)+'<small>'+(page+1)+'/'+Math.ceil(len/6)+'</small>'+btn('next',false,(page+1)*6>=len)+'</div>')+'</div><div class="tiles">'
  for(let i=page*6;i<Math.min(len,page*6+6);i++){
   let locked=movers?i>=21:suits&&i>=4
   content+='<button class="choice" data-act="pick" data-num="'+i+'" aria-pressed="'+(i===num)+'" '+(locked?'disabled':'')+'>'+(locked?img('tile-locked'):movers?avatar(i):suits?suitIcon(i):img('glyph-'+gearGlyphs[i]))+esc(movers?R[i][0]:suits?S[i][0]:gearNames[i])+'</button>'
  }
  content+='</div>'
  if(movers)content+=groups(['rename','manage'])
  const on=movers?equip===selection:suits?wear===pickSuit&&!colour:gear===gearPick
  content+=btn(on?'equipped':movers?'equip':suits?'suit':'wear')
 }
 const bio=movers?R[selection]:suits?[S[pickSuit][0],'Suit','Change the color of your moving suit.']:isGear?[gearNames[gearPick],'Gear','Choose an accessory for your mover.']:['Custom colors','Suit','Preview a swatch, then apply your color.']
 return '<div class="deck"><div class="stage-wrap">'+stage(selection,pickSuit,chosen,gearPick)+'<section class="paper">'+avatar(selection,tint(selection,pickSuit,chosen),gearPick)+'<div><h2>'+esc(bio[0])+'</h2><strong>'+esc(bio[1])+'</strong><p>'+esc(bio[2])+'</p></div></section></div><div class="paper drawer">'+groups(['movers','suits','colors','gear'],part)+content+'</div></div>'
}
function record(){
 const stat=[['1,420','XP'],[16,'Moves'],[4,'Wins'],[56,'Pieces'],['21/25','Movers'],['4/35','Suits']]
 const i=boardNames.indexOf(period)
 return '<div class="deck record"><section class="paper drawer"><div class="rank">'+img('glyph-award')+'<div><h3>Employee rank</h3><h2>Certified Mover</h2><div class="xp"><i></i></div><p>180 XP to Furniture Specialist</p></div></div><div class="stats">'+stat.map(([n,title])=>'<div class="dark"><b>'+n+'</b><small>'+title+'</small></div>').join('')+'</div><div class="info"><strong>3-day streak</strong></div></section><section class="paper drawer"><h2 class="pad">Contract boards</h2>'+boardTabs()+groups(['everyone','friends'],scope)+'<div class="info"><h3>'+title(period)+' · '+['Pack 12 boxes','Finish 5 moves','Move 100 pieces','Win a crew challenge'][i]+'</h3>'+[...(scope==='everyone'?['Vega','Atlas',R[equip][0]]:[...pals,R[equip][0]])].map((n,j)=>'<div class="boardrow"><b>#'+(j+1)+'</b>'+esc(n)+'<b>'+((i+1)*360-j*50)+'</b></div>').join('')+'</div>'+btn('contract')+'</section></div>'
}
function crew(){return '<section class="deep">'+deephead('Crew & Record',groups(['locker','record'],master))+(master==='locker'?locker():record())+'</section>'}
const prefKeys=['audio','graphics','controls','general']
function settings(){
 const toggle=(k,label)=>'<div class="pref">'+label+'<button class="switch" data-act="toggle" data-name="'+k+'" aria-label="'+label+'" role="switch" aria-checked="'+config[k]+'">'+img('switch-'+(config[k]?'06':'00'))+'</button></div>'
 const slider=(k,label)=>'<label class="pref">'+label+'<input type="range" min="0" max="100" data-name="'+k+'" value="'+config[k]+'"></label>'
 const section=(k,body)=>'<section class="paper" id="pref-'+k+'"><h2>'+title(k)+'</h2>'+body+'</section>'
 const langs=['English','Español','Français','Português','Deutsch']
 return '<section class="deep">'+deephead('Settings',groups(prefKeys,prefs))+'<div class="prefs scroll">'+section('audio',toggle('fx','Sound effects')+toggle('music','Music')+slider('sfx','Effects volume')+slider('song','Music volume'))+section('graphics','<div class="pref">Graphics'+groups(['auto','sharp','fast'],config.quality)+'</div><div class="pref">Camera'+groups(['near','normal-cam','far'],config.camera)+'</div>'+toggle('motion','Reduce motion')+toggle('contrast','High contrast'))+section('controls',toggle('vibrate','Controller vibration')+toggle('hints','Show control hints')+'<div class="pref">Grab or place <b class="code">E / Space</b></div><div class="pref">Dash <b class="code">Shift</b></div>')+section('general','<label class="pref">Language<select class="input" id="language">'+langs.map(l=>'<option '+(l===config.language?'selected':'')+'>'+l+'</option>').join('')+'</select></label><p>Use Account on the main menu to link another device.</p>')+'</div></section>'
}
function game(){
 let training=match==='training'
 return '<section class="game"><div class="hud">'+['timer','score','strikes','truck'].map(k=>img('hud-'+k)).join('')+btn('menu')+'</div>'+(training?'<div class="paper coach"><div><b>Coach · Step '+(lesson+1)+' of 3</b><p>'+['Grab the box.','Dash toward the truck.','Load the truck.'][lesson]+'</p></div>'+btn('skip')+'</div>':'<div class="dark sceneName">'+subtitle()+(match==='couch'?' · '+pads.size+' players':'')+'</div>')+stage()+(training?'<div style="width:min(248px,94%)">'+btn(['grab','dash','load'][lesson])+'</div>':'')+'</section>'
}
const pause=()=>sheet('Paused',['resume','restart','pause-settings','quit'].map(k=>btn(k)).join(''),'','paused')
function render(){
 const modal=['modes','social','rewards','account','lobby'].includes(view)
 let behind=modal?home():view==='pause'?game():''
 root.innerHTML=(behind?'<div inert aria-hidden="true">'+behind+'</div>':'')+({home,modes,social,rewards,account,lobby,crew,settings,game,pause})[view]()
 document.body.dataset.view=view;document.title=screenNames[view]+' · Just Move It!'
 if(view==='settings'&&prefs!=='audio')scrollPref(false)
}
function go(v){view=v;render()}
function msg(t){$('notice').textContent=t;clearTimeout(msg.timer);msg.timer=setTimeout(()=>$('notice').textContent='',2200)}
function sync(){selection=equip;pickSuit=wear;gearPick=gear;chosen=colour;page=0;editing=''}
function openCrew(m){sync();part='movers';master=m;go('crew')}
function exit(){
 if(view==='settings')return go(backTo)
 if(view==='game')return go('pause')
 if(view==='pause')return go('game')
 if(editing){editing='';return render()}
 go('home')
}
function launch(type){
 lesson=0;match=type
 if(type==='move'||type==='couch')last={job,difficulty,queue:type==='couch'?'solo':queue,period,access}
 go('game')
}
function countPads(){return Array.from(navigator.getGamepads?.()||[]).filter(Boolean).length}
function watch(){
 if(view!=='modes'||play!=='couch')return
 for(const g of navigator.getGamepads?.()||[]){
  if(g&&g.index<4&&g.buttons[9]?.pressed&&!pads.has(g.index+1)){pads.add(g.index+1);render()}
 }
}
setInterval(watch,180)
function scrollPref(smooth){
 const target=$('pref-'+prefs),pane=innerWidth>800?target.parentElement:target.closest('.deep')
 let top=target.getBoundingClientRect().top-pane.getBoundingClientRect().top+pane.scrollTop-(innerWidth>800?16:target.closest('.deep').querySelector('.deephead').offsetHeight+13)
 pane.scrollTo({top,behavior:smooth&&!config.motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'})
}
function copyCode(){
 const fallback=()=>{let sel=getSelection(),r=document.createRange();r.selectNodeContents(document.querySelector('.code'));sel.removeAllRanges();sel.addRange(r);msg('Code selected · copy to clipboard')}
 if(navigator.clipboard)navigator.clipboard.writeText('STAR-8421').then(()=>msg('Friend code copied')).catch(fallback);else fallback()
}
function click(b){
 const k=b.dataset.k||b.dataset.act,i=Number(b.dataset.num)
 switch(k){
 case 'close':case 'back':return exit()
 case 'play-modes':play='solo-online';return go('modes')
 case 'account':case 'rewards':case 'social':return go(k)
 case 'settings':case 'pause-settings':backTo=view;prefs='audio';return go('settings')
 case 'profile':case 'crew-record':return openCrew(k==='profile'?'record':'locker')
 case 'quick':return launch('quick')
 case 'solo-online':case 'training':case 'couch':play=k;break
 case 'full':case 'sab':case 'contracts':job=k;break
 case 'solo':case 'unranked':case 'ranked':queue=k;break
 case 'public':case 'private':access=k;break
 case 'easy':case 'normal':case 'hard':difficulty=k;break
 case 'start':case 'launch':return launch('move')
 case 'start-training':return launch('training')
 case 'pad':pads.has(i)?pads.delete(i):pads.add(i);break
 case 'scan':scanned=true;watch();break
 case 'lobby':if(pads.size>=2)return go('lobby');return
 case 'couch-start':return launch('couch')
 case 'skip':case 'quit':return go('home')
 case 'menu':return go('pause')
 case 'resume':return go('game')
 case 'restart':lesson=0;return go('game')
 case 'grab':case 'dash':case 'load':if(++lesson>=3){msg('Training complete!');return go('home')}break
 case 'social-add':case 'add':{
  let val=$('friend-code').value.trim().toUpperCase()
  if(!/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(val)||val.replace('-','')==='STAR8421'){$('friend-msg').textContent='Enter another mover’s code, like MOON-4212.';return}
  if(!outgoing.includes(val))outgoing.push(val);break}
 case 'accept':case 'decline':if(k==='accept'&&!pals.includes('Vega'))pals.push('Vega');invited=false;break
 case 'link':linked=true;break
 case 'copy':return copyCode()
 case 'invite':sent.add(b.parentElement.dataset.friend);break
 case 'claim':claimed=true;break
 case 'locker':case 'record':master=k;editing='';break
 case 'movers':case 'suits':case 'colors':case 'gear':part=k;page=0;editing='';break
 case 'next':page++;break
 case 'prev':page--;break
 case 'pick':if(part==='movers')selection=i;else if(part==='suits'){pickSuit=i;chosen=''}else gearPick=i;break
 case 'rename':case 'manage':editing=k;break
 case 'reset':if(editing)editing='';else chosen='';break
 case 'save':if(!$('newName').value.trim())return msg('Enter a mover name');R[selection][0]=$('newName').value.trim().slice(0,16);editing='';break
 case 'swatch':chosen=b.dataset.color;break
 case 'equip':equip=selection;break
 case 'wear':gear=gearPick;break
 case 'suit':wear=pickSuit;colour='';break
 case 'apply':colour=chosen;break
 case 'equipped':return msg('Already equipped')
 case 'daily':case 'weekly':case 'season':case 'tournament':period=k;break
 case 'friends':case 'everyone':scope=k;break
 case 'contract':job='contracts';play='solo-online';return go('modes')
 case 'audio':case 'graphics':case 'controls':case 'general':{
   prefs=k;for(let button of document.querySelectorAll('.deephead [aria-pressed]')){button.setAttribute('aria-pressed',button.dataset.k===k);update(button)}
   scrollPref(true);return}
 case 'toggle':{
  let id=b.dataset.name;config[id]=!config[id];b.setAttribute('aria-checked',config[id]);b.innerHTML=img('switch-'+(config[id]?'06':'00'));document.body.classList.toggle('calm',config.motion);document.body.classList.toggle('contrast',config.contrast);return}
 case 'auto':case 'sharp':case 'fast':case 'near':case 'normal-cam':case 'far':{
  config[['auto','sharp','fast'].includes(k)?'quality':'camera']=k
  for(let option of b.parentNode.children){option.setAttribute('aria-pressed',option===b);update(option)}return}
 default:return
 }
 const scroller=document.querySelector('.sheet .content,.drawer')
 let top=scroller?.scrollTop||0,deep=document.querySelector('.deep')?.scrollTop||0
 render()
 let sc=document.querySelector('.sheet .content,.drawer')
 if(sc&&scroller)sc.scrollTop=top
 if(document.querySelector('.deep'))document.querySelector('.deep').scrollTop=deep
}
root.onclick=e=>{let b=e.target.closest('button');if(b&&!b.disabled&&!b.closest('[inert]')){click(b);if(e.detail===0&&!b.isConnected){let active=root.querySelector('section:not([inert] *) [data-k="'+b.dataset.k+'"]:not([inert] *)')||root.querySelector('button:not([inert] *):not(:disabled)');active?.focus({preventScroll:true})}}}
root.oninput=e=>{let t=e.target;if(t.type==='range')config[t.dataset.name]=+t.value;if(t.id==='language')config.language=t.value}
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){e.preventDefault();exit()}
 if(e.key==='Enter'&&e.target.id==='friend-code')document.querySelector('[data-k=add]').click()
 if(view==='game'&&match==='training'&&['KeyE','ShiftLeft'].includes(e.code)&&!e.repeat)document.querySelector('.game .master')?.click()
})
function route(k){
 if(k==='couch-ready'){pads=new Set([1,2]);k='couch'}
 if(k==='claimed'){claimed=true;k='rewards'}
 switch(k){
 case 'modes':case 'social':case 'account':case 'rewards':case 'settings':case 'lobby':if(k==='lobby')pads=new Set([1,2]);return go(k)
 case 'training':case 'couch':play=k;return go('modes')
 case 'contracts':case 'sab':job=k;return go('modes')
 case 'locker':case 'record':return openCrew(k)
 case 'suits':case 'colors':case 'gear':part=k;return go('crew')
 case 'lesson':return launch('training')
 case 'game':case 'pause':return go(k)
 default:go('home')
 }}
route(location.hash.slice(1))
