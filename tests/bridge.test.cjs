const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const os = require('node:os')
const {spawn, execFileSync} = require('node:child_process')
const {once} = require('node:events')
const plan = require('../examples/plan.example.json')
const sample = require('../examples/sample.mg.json')

test('Figma checks the link and imports native layers in a simulated editor',async()=>{
 let reply
 const pages=[]
 const node=type=>()=>({type,children:[],appendChild(n){this.children.push(n)},resize(){},setRangeFills(){},setRangeFontSize(){},setRangeFontName(){}})
 const figma={
  showUI(){},ui:{postMessage(m){reply=m}},async getNodeByIdAsync(id){return id==='1:2'?{}:null},
  createPage(){const p=node('PAGE')();pages.push(p);p.id='page'+pages.length;return p},
  createFrame:node('FRAME'),createComponent:node('COMPONENT'),createRectangle:node('RECTANGLE'),createText:node('TEXT'),
  async loadFontAsync(){},async setCurrentPageAsync(){},base64Decode:atob,createImage(){return {hash:'example'}}
 }
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/Bridge/Figma/code.js'),'utf8'),{figma,__html__:''})
 const send=figma.ui.onmessage
 const inspect={inspect:true,url:plan[0].target}
 await send({...inspect,url:inspect.url.replace('1-2','2-3')})
 assert.ok(reply.error)
 figma.fileKey='Other'
 await send(inspect)
 assert.ok(reply.error)
 figma.fileKey='DemoKey'
 await send(inspect)
 assert.equal(reply.verifiedKey,true)
 await send({pack:sample})
 assert.equal(reply.complete,true,JSON.stringify(reply))
 assert.equal(reply.audit.checked,5)
 assert.equal(reply.audit.text,2)
 assert.equal(reply.audit.images,1)
 assert.equal(pages[0].children[1].type,'FRAME')
})

test('queue authentication, replay, batching, recovery and review',{timeout:15000},async t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bridge-test-'))
 const dir=path.join(tmp,'queue')
 const cli=path.join(__dirname,'../scripts/bridge.cjs')
 const run=(cmd,...args)=>execFileSync(process.execPath,[cli,cmd,dir,...args],{stdio:'pipe'})
 run('batch',path.join(__dirname,'../examples/plan.example.json'))
 const state=()=>JSON.parse(fs.readFileSync(path.join(dir,'job.json'))).jobs[0].pages
 let child,keys
 async function stop(){
  if(child&&child.exitCode===null&&!child.signalCode){const end=once(child,'exit');child.kill();await end}
 }
 t.after(async()=>{await stop();fs.rmSync(tmp,{recursive:true,force:true})})
 async function start(){
  child=spawn(process.execPath,[cli,'serve',dir])
  let err=''
  child.stderr.on('data',b=>err+=b)
  const out=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error(err)})])
  const [mg,fg]=String(out[0]).match(/[a-f0-9]{32}/g)
  keys={mg,fg}
 }
 await start()
 let serial=1000000
 async function rpc(role,body={},key=keys[role]){
  const identity=role==='mg'?{doc:plan[0].source,ids:['1:1','1:2','1:3']}:{doc:'DemoKey',fileKey:'DemoKey',nodeId:'1:2'}
  const r=await fetch('http://127.0.0.1:38471/'+role,{method:'POST',headers:{Authorization:'Bearer '+key},
   body:JSON.stringify({...identity,v:3,action:'poll',session:'test-session',rid:String(++serial),...body})})
  return r.json()
 }
 assert.ok((await rpc('mg',{},'bad')).error)
 assert.ok((await rpc('fg',{nodeId:'9:9'})).error)
 assert.equal((await rpc('mg')).limit,30)
 await rpc('mg',{action:'result',i:0,part:0,error:'memory'})
 assert.equal((await rpc('mg')).limit,10)
 const order=Array.from({length:11},(_,i)=>String(i))
 const pack=(id,items)=>({version:sample.version,count:items.length,pages:[{id,order,nodes:items.map(id=>({id}))}]})
 const first={action:'result',i:0,part:0,pack:pack('1:1',order.slice(0,10)),rid:'11111111'}
 assert.ok((await rpc('mg',first)).ok)
 assert.ok((await rpc('mg',first)).ok)
 assert.equal((await rpc('mg')).offset,10)
 await rpc('mg',{action:'result',i:0,part:1,pack:pack('1:1',['10'])})
 const poll={rid:'22222222'}
 const task=await rpc('fg',poll)
 assert.equal(task.pack.count,10)
 assert.deepEqual(await rpc('fg',poll),task)
 await rpc('fg',{action:'result',i:0,part:0,done:true,log:[],audit:{checked:10},count:10,roots:10,destination:'4:1',complete:true})
 const next=await rpc('fg')
 assert.equal(next.previous,10)
 assert.equal(next.destination,'4:1')
 assert.equal((await rpc('mg')).i,1)
 await stop()
 await start()
 assert.equal(state()[0].state,'review')
 assert.equal(state()[1].state,'pending')
 assert.equal((await rpc('mg')).i,1)
 await rpc('mg',{action:'result',i:1,part:0,error:'unsupported'})
 assert.equal((await rpc('mg')).i,2)
 await stop()
 assert.throws(()=>run('resolve','0','retry','0'))
 run('resolve','1','retry','0')
 assert.equal(state()[1].state,'pending')
})

test('MasterGo verifies the document, waits for a stable page and exports a batch',async()=>{
 let reply
 const page={id:'1:2',name:'Demo',children:[{id:'1:3',name:'Box',type:'RECTANGLE',width:100,height:50,fills:[]}]}
 const mg={documentId:plan[0].source,document:{children:[page],currentPage:page,name:'Sample'},showUI(){},ui:{postMessage(m){reply=m}}}
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/Bridge/MasterGo/code.js'),'utf8'),{mg,__html__:''})
 const send=mg.ui.onmessage
 await send({inspect:true})
 assert.equal(reply.ids[0],page.id)
 await send({expected:'wrong'})
 assert.ok(reply.error)
 const request={expected:mg.documentId,scope:'id',pageId:page.id,limit:1,offset:0}
 await send(request)
 assert.equal(reply.waitPage,true)
 await send({...request,tick:1,last:reply.last})
 assert.equal(reply.pack.count,1)
 assert.equal(reply.pack.pages[0].nodes[0].id,'1:3')
})
