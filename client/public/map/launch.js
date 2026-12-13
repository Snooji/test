async function visit(n){
 await window.jump(n.view)
 const el=id=>document.getElementById(id), reveal=id=>el(id).classList.remove('hidden')
 if(n.mobile){
   const style=document.createElement('style')
   style.textContent='@media (pointer:fine){body:not(.duelling) #controls:not(.hidden),body #dpad:not(.hidden){display:grid!important}}'
   document.head.append(style)
 }
 if(n.id==='verify'){
   reveal('gate-code-row');el('gate-code-note').textContent='Enter the 6-digit code for nova@example.test.'
   el('gate-submit').textContent='Check code & clock in'
 }
 if(n.id==='interest'||n.id==='details'){
   reveal('interest')
   if(n.id==='details')document.querySelector('#interest [value="30d"]').click()
   el('interest').scrollIntoView({block:'center',behavior:'instant'})
 }
 if(n.id==='countdown'){reveal('countdown');el('countdown').innerHTML='3<small>Orbit Bungalow</small>'}
 if(n.id==='tally'){
   document.querySelector('[data-pane=couch]').classList.add('hidden')
   document.querySelector('[data-pane=tally]').classList.remove('hidden')
   el('sheet-title').textContent='Player count'
 }

 const click=sel=>{const el=document.querySelector(sel);if(!el)throw new Error(sel);el.click();return el}
 if(n.view==='jobs'){click('[data-job-key=full]');click('[data-job-key=solo]')}
 if(n.view==='pause')click('.gm-tabs [data-pane=set]')
 if(n.view==='locker')click('.locker-tabs [data-ui-tab=movers]')
 if(n.view==='settings')click('[data-pane=settings] [data-ui-tab=audio]')
 if(n.mobile && !document.querySelector('#touchMode').checked)click('#touchMode')
 for(const sel of n.steps){
  const el=click(sel)
  if(sel==='#join-code'||sel.startsWith('[data-board')||sel==='#couch-scan'||sel==='#gm-quit')el.scrollIntoView({block:'center',behavior:'instant'})
 }
 if(n.id==='colors')document.querySelector('#locker-content').scrollTop=0
}
