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
 const node=type=>()=>({type,visible:true,opacity:1,children:[],appendChild(n){this.children.push(n)},resize(width,height){Object.assign(this,{width,height})},setRangeFills(i,j,v){this.range=v},getRangeFills(){return this.range},getRangeAllFontNames(){return [this.fontName]},setRangeFontSize(){},setRangeFontName(){}})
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
 const rect=figma.createRectangle
 let index=0
 figma.createRectangle=()=>{
  const n=rect()
  if(++index<3)n.resize=(width,height)=>Object.assign(n,{width:width+5,height})
  return n
 }
 const pack=structuredClone({...sample,pages:[sample.pages[1]],count:3})
 pack.pages[0].nodes=['a','b','c'].map(id=>({...pack.pages[0].nodes[0],id}))
 await send({pack})
 assert.equal(reply.complete,false)
 assert.equal(reply.audit.checked,3)
 assert.equal(reply.audit.properties,3)
 assert.equal(reply.audit.review,2)
})

test('queue authentication, replay, batching, recovery and review',{timeout:15000},async t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bridge-test-'))
 let dir=path.join(tmp,'queue')
 const cli=path.join(__dirname,'../scripts/bridge.cjs')
 const run=(cmd,...args)=>execFileSync(process.execPath,[cli,cmd,dir,...args],{stdio:'pipe'})
 run('batch',path.join(__dirname,'../examples/plan.example.json'))
 const state=()=>JSON.parse(fs.readFileSync(path.join(dir,'job.json'))).jobs[0].pages
 let child,keys
 // In restricted environments exercise the same HTTP handler without a socket.
 const memory=process.env.BRIDGE_TEST_TRANSPORT==='memory'
 let handler
 async function transport(url,options){
  if(!memory)return fetch(url,options)
  const headers=new Headers(),address=new URL(url)
  let result
  await handler({headers:{host:address.host,authorization:options.headers.Authorization,'accept-encoding':'gzip'},
   method:options.method,url:address.pathname,async *[Symbol.asyncIterator](){yield options.body}},
   {setHeader:(k,v)=>headers.set(k,v),end:out=>{result=out}})
  if(headers.get('content-encoding')==='gzip')result=require('node:zlib').gunzipSync(result)
  return {headers,json:()=>JSON.parse(result)}
 }
 async function stop(){
  if(child&&child.exitCode===null&&!child.signalCode){const end=once(child,'exit');child.kill();await end}
 }
 t.after(async()=>{await stop();fs.rmSync(tmp,{recursive:true,force:true})})
 async function start(){
  if(memory){
   vm.runInNewContext(fs.readFileSync(cli,'utf8'),{Buffer,URL,process:{argv:['node',cli,'serve',dir],umask(){}},
    setInterval:()=>({unref(){}}),console:{log:(label,mg,label2,fg)=>{if(label==='MasterGo')keys={mg,fg}}},
    require:id=>id==='node:http'?{createServer(fn){handler=fn;return {listen(port,host,ready){ready()}}}}:require(id)})
   return
  }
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
  const r=await transport('http://127.0.0.1:38471/'+role,{method:'POST',headers:{Authorization:'Bearer '+key},
   body:require('node:zlib').gzipSync(JSON.stringify({...identity,v:3,quality:4,release:'0.7.0-beta',action:'poll',session:'test-session',rid:String(++serial),...body}))})
  if(body.expectGzip)assert.equal(r.headers.get('content-encoding'),'gzip')
  return r.json()
 }
 assert.ok((await rpc('mg',{},'bad')).error)
 assert.ok((await rpc('fg',{nodeId:'9:9'})).error)
 assert.ok((await rpc('mg',{release:'0.3.3-beta'})).error)
 const doctor=()=>JSON.parse(run('doctor'))
 assert.equal(doctor().jobs[0].plugins[0].handshake,'unknown')
 assert.equal((await rpc('mg')).limit,30)
 const info=doctor()
 assert.equal(info.jobs[0].plugins[0].handshake,'observed')
 assert.equal(info.jobs[0].plugins[0].inFlight,true)
 assert.equal(info.jobs[0].plugins[1].handshake,'unknown')
 assert.ok(!fs.readFileSync(path.join(dir,'activity.json'),'utf8').includes(keys.mg))
 await rpc('mg',{action:'result',i:0,part:0,error:'memory'})
 assert.equal((await rpc('mg')).limit,10)
 const order=Array.from({length:11},(_,i)=>String(i))
 const pack=(id,items)=>({version:sample.version,count:items.length,pages:[{id,order,nodes:items.map(id=>({id,width:1,height:1})),preview:{index:0,scale:1,png:sample.images.p5}}]})
 const first={action:'result',i:0,part:0,pack:pack('1:1',order.slice(0,10)),rid:'11111111'}
 assert.ok((await rpc('mg',first)).ok)
 assert.ok((await rpc('mg',first)).ok)
 assert.equal((await rpc('mg')).offset,10)
 await rpc('mg',{action:'result',i:0,part:1,pack:pack('1:1',['10'])})
 assert.ok((await rpc('fg',{quality:2})).error)
 const poll={rid:'22222222'}
 const task=await rpc('fg',poll)
 assert.equal(task.pack.count,10)
 assert.equal(task.pack.pages[0].preview.png,sample.images.p5)
 assert.deepEqual(await rpc('fg',poll),task)
 await rpc('fg',{action:'result',i:0,part:0,done:true,log:[],audit:{checked:10,properties:10,visual:{status:'pass'}},count:10,roots:10,destination:'4:1',complete:true})
 const next=await rpc('fg')
 assert.equal(next.previous,10)
 assert.equal(next.destination,'4:1')
 assert.equal((await rpc('mg')).i,1)
 await rpc('fg',{action:'result',i:0,part:1,done:true,log:[],audit:{checked:1,properties:1,visual:{status:'mismatch'}},count:1,roots:1,destination:'4:1',complete:false})
 assert.equal((await rpc('fg')).paused,true)
 await stop()
 await start()
 assert.equal(state()[0].state,'review')
 assert.equal((await rpc('fg')).paused,true)
 assert.equal(state()[1].state,'pending')
 assert.equal((await rpc('mg')).i,1)
 await rpc('mg',{action:'result',i:1,part:0,error:'unsupported'})
 assert.equal((await rpc('mg')).i,2)
 await stop()
 assert.throws(()=>run('resolve','0','retry','0'))
 run('resolve','1','retry','0')
 assert.equal(state()[1].state,'pending')
 dir=path.join(tmp,'direct')
 const link='https://mastergo.com/goto/demo?file='+plan[0].source+'&page_id=2:003&layer_id=5:001'
 assert.throws(()=>run('direct',link+'&layer_id=2:3',plan[0].target))
 assert.throws(()=>run('direct',link,plan[0].target+'&node-id=2-3'))
 run('direct',link,plan[0].target)
 await start()
 assert.ok((await rpc('fg')).error)
 assert.equal((await rpc('mg')).layerId,'5:001')
 await stop()
 await start()
 assert.equal((await rpc('mg')).pageId,'2:003')
 const batch=pack('2:003',['5:001'])
 batch.pages[0].order=['5:001']
 batch.pages[0].name='X'.repeat(40000)
 await rpc('mg',{action:'result',i:0,part:0,pack:batch})
 const job=await rpc('fg',{direct:true,expectGzip:true})
 assert.deepEqual(job.priorIds,[])
 assert.equal(job.pack.pages[0].nodes[0].id,'5:001')
 await rpc('fg',{direct:true,action:'result',i:0,part:0,done:true,log:[],audit:{checked:1,properties:1,visual:{status:'pass'}},count:1,roots:1,rootIds:['9:1'],destination:'1:2',complete:true})
 assert.equal(state()[0].state,'done')
 assert.deepEqual(state()[0].rootIds,['9:1'])
})

test('MasterGo verifies the document, waits for a stable page and exports a batch',async()=>{
 let reply
 const page={id:'1:2',name:'Demo',children:[{id:'1:3',name:'Box',type:'RECTANGLE',width:100,height:50,fills:[],async exportAsync(){return [1,2,3]}}]}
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
 assert.equal(reply.pack.pages[0].preview.png,'AQID')
 assert.equal(reply.pack.count,1)
 const matrix=[[.7,0,.1],[0,.4,.2]]
 const image={type:'IMAGE',imageRef:'shared',scaleMode:'CROP'}
 mg.getImageByHref=()=>({async getBytesAsync(){return [1,2,3]}})
 Object.assign(page.children[0],{fills:[{...image,imageTransform:matrix},image],isMask:true,isMaskOutline:true})
 await send({...request,tick:2,last:page.children.length})
 const [layer]=reply.pack.pages[0].nodes
 assert.equal(layer.isMaskOutline,true)
 assert.deepEqual(layer.fills[0].imageTransform,matrix)
 assert.equal(layer.fills[1].imageTransform,undefined)
 assert.equal(layer.fills[0].key,layer.fills[1].key)
 assert.equal(reply.pack.pages[0].nodes[0].id,'1:3')
 const child={...page.children[0],id:'2:001',absoluteTransform:[[1,0,11],[0,1,7]]}
 page.children[0].children=[child]
 await send({...request,tick:2,last:1,layerId:child.id})
 assert.deepEqual([...reply.pack.pages[0].order],[child.id])
 assert.deepEqual(reply.pack.pages[0].nodes[0].matrix,child.absoluteTransform)
 await send({...request,tick:2,last:1,layerId:'2:999'})
 assert.ok(reply.error)
 assert.ok(!reply.pack)
})

test('reject padded filters before writes and check gradients after writes',async()=>{
 const code=fs.readFileSync(path.join(__dirname,'../assets/Bridge/Figma/code.js'),'utf8')
 let reply,shape,mode
 const children=[]
 const figma={showUI(){},ui:{postMessage(m){reply=m}},async loadFontAsync(){},async setCurrentPageAsync(){},
  createPage(){return {type:'PAGE',children,appendChild(n){children.push(n)}}},
  createRectangle(){return shape={type:'RECTANGLE',resize(width,height){Object.assign(this,{width,height})},
   set fills(v){if(mode==='throw')throw Error('rejected');this.value=v},
   get fills(){return mode==='gray'?[]:this.value}}}}
 vm.runInNewContext(code,{figma,__html__:''})
 const run=n=>figma.ui.onmessage({pack:{version:'mg-bridge-1',count:1,pages:[{nodes:[n]}]}})
 await run({type:'SVG',svg:'<svg><filter/><path/></svg>'})
 assert.match(reply.log[0],/滤镜/)
 assert.equal(children.length,0)
 const gradient={type:'GRADIENT_LINEAR',gradientHandlePositions:[{x:.5,y:0},{x:.5,y:1}],
  gradientStops:[0,1].map(position=>({position,colorStyleId:'ignored',color:{r:1,g:0,b:0,a:1,extra:true}}))}
 const n={type:'RECTANGLE',width:100,height:50,fills:[gradient],strokes:[gradient]}
 await run(n)
 assert.equal(reply.complete,true,JSON.stringify(reply))
 assert.deepEqual(JSON.parse(JSON.stringify(shape.fills[0].gradientTransform)),[[0,1,0],[-1,0,1]])
 assert.doesNotMatch(JSON.stringify(shape.strokes),/colorStyleId|extra/)
 for(mode of ['throw','gray']){
  await run(n)
  assert.equal(reply.complete,false)
 }
})

test('visual gate detects color and opacity changes and fails closed on bad previews',async()=>{
 const html=fs.readFileSync(path.join(__dirname,'../assets/Bridge/Figma/ui.html'),'utf8')
 const ctx={}
 vm.runInNewContext(html.slice(html.indexOf('function changedPixel'),html.indexOf('onmessage=async')),ctx)
 assert.equal(ctx.difference([1,2,3,0],[255,255,255,0]),0)
 assert.equal(ctx.difference([255,255,255,255],[255,255,255,0]),1)
 for(const [value,status] of [[255,'pass'],[0,'mismatch'],[null,'unavailable']]){
  const m={complete:true,audit:{},log:[],preview:value}
  ctx.pixels=v=>{if(v===null)throw Error('missing');return [v,0,0,255]}
  await ctx.compare(m,{index:0,png:255})
  assert.equal(m.audit.visual.status,status)
  assert.equal(m.complete,status==='pass')
  assert.ok(!('preview' in m))
 }
})

function importer(){
 const ctx={figma:{showUI(){},ui:{}},__html__:''}
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/Bridge/Figma/code.js'),'utf8'),ctx)
 return ctx
}
test('separates padded geometry from a native shadow and preserves alpha',()=>{
 const ctx=importer()
 const svg='<svg><defs><filter id="s"><feFlood flood-opacity="0"/>'+
 '<feColorMatrix in="SourceAlpha" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0"/>'+
 '<feOffset dx="1" dy="3"/><feGaussianBlur stdDeviation="2"/>'+
 '<feColorMatrix values="0 0 0 0 0.1 0 0 0 0 0.2 0 0 0 0 0.3 0 0 0 0.4 0"/>'+
 '<feBlend mode="normal"/><feBlend mode="normal" in="SourceGraphic"/></filter></defs>'+
 '<path d="M7,5L37,5L37,15L7,15Z" fill="#ff8800" filter="url(#s)"/></svg>'
 const a={svg,width:30,height:10}
 assert.throws(()=>ctx.normalizeSvg({...a,width:29}))
 assert.equal(ctx.normalizeSvg(a),'filter')
 assert.equal(a.type,'VECTOR')
 assert.equal(a.paths[0].data,'M0 0L30 0L30 10L0 10Z')
 assert.equal(a.effects[0].color.a,.4)
 assert.equal(a.effects[0].radius,4)
})
test('remove only matching SVG rotation and reject singular gradients',()=>{
 const ctx=importer()
 const svg='<svg><g transform="matrix(0,1,-1,0,3,4)"><path d="M1,2L10,2L10,4Z" fill="#ffffff"/></g></svg>'
 const a={svg,matrix:[[0,-1,3],[1,0,4]]}
 assert.equal(ctx.normalizeSvg({...a,matrix:[[1,0,0],[0,1,0]]}),false)
 assert.equal(ctx.normalizeSvg(a),'rotation')
 assert.equal(a.matrix[0][1],-1)
 assert.equal(a.paths[0].data,'M0 0L9 0L9 2Z')
 assert.throws(()=>ctx.gradientMatrix({transform:[[1,0,0],[0,0,0]]}))
})
test('restore nested boolean offsets after bounds reset',()=>{
 const ctx=importer(),at=(x,y)=>[[1,0,x],[0,1,y]]
 const src={matrix:at(40,20),children:[{matrix:at(0,0)},{matrix:at(8,3),children:[{matrix:at(0,0)},{matrix:at(2,1)}]}]}
 const dst={relativeTransform:at(0,0),children:[{relativeTransform:at(0,0)},{relativeTransform:at(0,0),children:[{relativeTransform:at(0,0)},{relativeTransform:at(0,0)}]}]}
 ctx.restoreBoolean(src.children[1],dst.children[1])
 dst.children[1].relativeTransform=at(0,0)
 ctx.restoreBoolean(src,dst)
 assert.deepEqual(structuredClone(dst.children[1].relativeTransform),at(8,3))
 assert.deepEqual(structuredClone(dst.children[1].children[1].relativeTransform),at(2,1))
 assert.deepEqual(dst.relativeTransform,at(40,20))
})
test('targeted rebuild selects one root and reports all missing paths before writes',async()=>{
 const ctx=importer()
 const n={id:'1:1',children:[{id:'1:2',type:'SVG',svg:'<svg></svg>'},{id:'1:3',type:'VECTOR',paths:[]}],type:'FRAME'}
 const pack={version:'mg-bridge-1',pages:[{nodes:[n,{id:'1:4'}]}]}
 assert.equal(ctx.oneBoard(pack,n.id).count,3)
 assert.throws(()=>ctx.oneBoard(pack,'1:2'))
 let reply
 ctx.figma.ui.postMessage=m=>{reply=m}
 await ctx.figma.ui.onmessage({pack,board:n.id})
 assert.equal(reply.complete,false)
 assert.match(reply.log.join(' '),/1:2.*1:3.*未创建页面/)
 assert.equal(pack.pages[0].nodes.length,2)
})
test('small local change pauses even when global difference is tiny',async()=>{
 const html=fs.readFileSync(path.join(__dirname,'../assets/Bridge/Figma/ui.html'),'utf8')
 const ctx={}
 vm.runInNewContext(html.slice(html.indexOf('function changedPixel'),html.indexOf('onmessage=async')),ctx)
 const a=new Uint8Array(256*256*4),b=a.slice()
 for(let y=32;y<42;y++)for(let x=64;x<74;x++)b[(256*y+x)*4+3]=255
 ctx.pixels=x=>x
 const m={complete:true,audit:{},log:[],preview:b}
 await ctx.compare(m,{png:a,index:0})
 assert.ok(m.audit.visual.ratio<.01)
 assert.equal(m.audit.visual.local.ratio,100/256)
 assert.equal(m.complete,false)
})
test('rotated single path is normalized only when the layer repeats its rotation',()=>{
 const ctx=importer()
 const path='<path d="M0 0L4 0L0 5Z" fill="#123456" transform="matrix(0,1,-1,0,5,0)"/>'
 const a={svg:'<svg>'+path+'</svg>',matrix:[[0,-1,9],[1,0,4]]}
 assert.equal(ctx.normalizeSvg({...a,svg:'<svg>'+path+path+'</svg>'}),false)
 assert.equal(ctx.normalizeSvg({...a,matrix:[[1,0,0],[0,1,0]]}),false)
 assert.equal(ctx.normalizeSvg(a),'rotation')
 assert.equal(a.type,'VECTOR')
 assert.equal(a.paths.length,1)
})
test('verify nested operands relative to a rotated Boolean without shifting them',()=>{
 const ctx=importer()
 const parent={type:'BOOLEAN_OPERATION',absoluteTransform:[[0,-1,60],[1,0,30]]}
 const n={parent,absoluteTransform:[[0,-1,55],[1,0,37]],relativeTransform:[[1,0,17],[0,1,15]]}
 const matrix=[[1,0,7],[0,1,5]]
 assert.deepEqual(structuredClone(ctx.localMatrix(n)),matrix)
 ctx.restoreBoolean({matrix},n,true)
 assert.equal(n.relativeTransform[0][2],17)
})
test('offline repair validates the entire pair before replacing missing paths and masks',()=>{
 const recover=require('../scripts/recover.cjs')
 const base={name:'symbol',width:12,height:10,matrix:[[1,0,0],[0,1,0]],visible:true}
 const old={...base,id:'a',type:'SVG',svg:'<svg></svg>'}
 const native={...base,id:'b',type:'VECTOR',paths:[{data:'M0 0L2 1Z'}],isMask:true,strokeCap:'ROUND'}
 const pack=n=>({version:'mg-bridge-1',name:'test',pages:[{nodes:[n]}]})
 const run=b=>recover(pack(old),pack(b),['a=b'])
 for(const change of [{width:16},{paths:[]},{fills:[{type:'IMAGE'}]},{visible:false},{name:'other'}]){
  assert.throws(()=>run({...native,...change}))
 }
 assert.throws(()=>recover(pack(old),pack(native),['a=b','a=b']))
 assert.equal(old.type,'SVG')
 assert.equal(run(native).length,1)
 assert.equal(old.id,'a')
 assert.equal(old.isMask,true)
 assert.equal(old.strokeCap,'ROUND')
 assert.equal(old.svg,undefined)
 assert.equal(old.type,'VECTOR')
})
test('preserve an editable two-stop gradient on a rotated icon',()=>{
 const ctx=importer()
 const svg='<svg><defs><linearGradient id="g" x1="1" x2="0" y1="0.5" y2="0.5">'+
 '<stop offset="0%" stop-color="#112233"/><stop offset="100%" stop-color="#445566"/></linearGradient></defs>'+
 '<g transform="matrix(0,1,-1,0,4,0)"><path fill="url(#g)" d="M0 0L4 0L0 4Z"/></g></svg>'
 const a={matrix:[[0,-1,0],[1,0,0]],svg}
 assert.throws(()=>ctx.normalizeSvg({...a,svg:svg.replace('100%','90%')}))
 assert.equal(ctx.normalizeSvg(a),'rotation')
 assert.equal(a.fills[0].gradientStops[1].color.b,102/255)
 assert.equal(ctx.gradientMatrix(a.fills[0])[0][0],-1)
})

test('preserve fractional outlined strokes without stretching the path to the viewport',()=>{
 const ctx=importer()
 const svg='<svg width="12.5" height="7.5" viewBox="0 0 12.5 7.5"><path d="M0 0L6 7L12 0Z" fill-rule="evenodd" fill="#ffffff"/></svg>'
 const a={svg,width:9,height:4}
 const v={type:'VECTOR',x:.1,y:0,width:12.3,height:7}
 const n={children:[v],clipsContent:true,resizeWithoutConstraints(w,h){assert.deepEqual([w,h],[9,4])}}
 ctx.resizeSvg(a,n)
 assert.equal(n.clipsContent,false)
 assert.deepEqual([v.x,v.y,v.width,v.height],[-1.65,-1.75,12.3,7])
 for(const other of [svg.replace('7.5','8'),svg.replace('0 0','1 0'),svg.replace('<path','<path transform="scale(2)"'),
  svg.replace('<path','<path filter="url(#f)"'),svg.replace('<path','<path/><path'),svg.replace('Z"','"')]){
  assert.equal(ctx.svgStrokePadding({...a,svg:other}),0)
 }
 assert.equal(ctx.svgStrokePadding({...a,isMask:true}),0)
 assert.equal(ctx.svgStrokePadding({...a,width:8}),0)
 assert.equal(ctx.resizeSvg(a,{children:[v,v],resize(){return 'normal'}}),'normal')
})

async function cropImport(matrices,override={},alter){
 const {figma}=importer()
 let result,node
 Object.assign(figma,{
  async loadFontAsync(){},async setCurrentPageAsync(){},createPage(){return {type:'PAGE',id:'page',children:[],appendChild(n){this.children.push(n)}}},
  base64Decode:atob,createImage(){return {hash:'shared'}},
  createRectangle(){
   node={type:'RECTANGLE',visible:true,opacity:1,resize(width,height){Object.assign(this,{width,height})}}
   if(alter)alter(node)
   return node
  }
 })
 figma.ui.postMessage=m=>{result=m}
 const fills=matrices.map(imageTransform=>({type:'IMAGE',key:'p5',scaleMode:'CROP',imageTransform,alpha:.45}))
 const layer={...sample.pages[1].nodes[0],id:'source',fills,...override}
 await figma.ui.onmessage({pack:{...sample,count:1,pages:[{name:'test',nodes:[layer]}]}})
 return {result,node}
}
test('independent editable crops preserve reflections, gradient masks and blur',async()=>{
 const matrices=[[[.5,0,.2],[0,.3,.1]],[[-.5,0,.8],[0,.4,.2]]]
 const {result,node}=await cropImport(matrices,{isMask:true,effects:[{type:'LAYER_BLUR',radius:12,gradient:{mode:'EVEN'}}]})
 assert.equal(result.complete,true,JSON.stringify(result))
 assert.equal(result.audit.crops,2)
 assert.equal(node.maskType,'ALPHA')
 assert.equal(node.effects[0].radius,12)
 assert.equal(node.fills[1].opacity,.45)
 assert.equal(node.fills[0].scaleMode,'CROP')
 assert.deepEqual(node.fills[1].imageTransform,matrices[1])
 const gradient={type:'GRADIENT_LINEAR',gradientHandlePositions:[{x:0,y:1},{x:0,y:0}],gradientStops:[1,0].map((a,position)=>({position,color:{r:0,g:0,b:0,a}}))}
 const mask=await cropImport([],{isMask:true,fills:[gradient]})
 assert.equal(mask.result.complete,true)
 assert.equal(mask.node.fills[0].gradientTransform[0][1],-1)
 assert.equal(mask.node.fills[0].gradientStops[1].color.a,0)
})
test('missing and invalid crops remain editable and require review',async()=>{
 const {result,node}=await cropImport([undefined,[[0,0,0],[0,1,0]],[[1,2]],[[1,0,NaN],[0,1,0]]])
 assert.equal(result.complete,false)
 assert.equal(result.audit.review,4)
 assert.match(result.log[0],/source.*fills\[0\].*p5/)
 assert.equal(node.fills[0].scaleMode,'FILL')
 assert.equal(node.fills[0].imageHash,'shared')
 const blur=await cropImport([],{effects:[{type:'LAYER_BLUR',radius:5,gradient:{mode:'LINEAR'}}]})
 assert.equal(blur.result.complete,false)
 assert.equal(blur.result.audit.review,1)
})
test('readback rejects a silently discarded crop',async()=>{
 const {result}=await cropImport([[[1,0,0],[0,.5,0]]],{},n=>{
  Object.defineProperty(n,'fills',{set(v){this.saved=v.map(x=>({...x,imageTransform:undefined}))},get(){return this.saved}})
 })
 assert.equal(result.complete,false)
 assert.match(result.log.join(' '),/fills/)
})
test('offline crop correction checks identity, matrix and exclusive output',t=>{
 const repair=require('../scripts/crop.cjs')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bridge-crop-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const pack=structuredClone(sample)
 const n=pack.pages[1].nodes[0]
 n.id='photo'
 n.fills[0].scaleMode='CROP'
 const patch={id:n.id,key:'p5',index:0,imageTransform:[[.5,0,0],[0,.4,.3]]}
 for(const change of [{id:'a'},{key:'wrong'},{index:1},{imageTransform:[[1,1,0],[2,2,0]]}])
  assert.throws(()=>repair(pack,[{...patch,...change}]))
 fs.writeFileSync(path.join(dir,'input'),JSON.stringify(pack))
 fs.writeFileSync(path.join(dir,'patch'),JSON.stringify([patch]))
 const run=()=>execFileSync(process.execPath,[require.resolve('../scripts/crop.cjs'),'input','patch','output'],{cwd:dir,stdio:'pipe'})
 run()
 assert.throws(run)
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'output'))).pages[1].nodes[0].fills[0].imageTransform,patch.imageTransform)
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'input'))),pack)
})

test('visible mask review includes both layer IDs',async()=>{
 const {result}=await cropImport([],{isMask:true,isMaskVisible:true},n=>n.id='target')
 assert.equal(result.complete,false)
 const [item]=result.audit.reviewItems
 assert.equal(item.source,'source')
 assert.equal(item.destination,'target')
 assert.match(item.reason,/蒙版/)
})

test('measure editable single lines, bound changes and restore geometry',async()=>{
 const ctx=importer()
 const a={characters:'12345',width:100,height:22,runs:[{start:0,end:5,size:20}]}
 function node(width){
  return {characters:a.characters,relativeTransform:'original',letterSpacing:{value:0,unit:'PIXELS'},
   getRangeAllFontNames(){return []},sizes:[20,10],
   get width(){return width*this.sizes[0]/20+4*this.letterSpacing.value},
   setRangeFontSize(i,j,size){this.sizes[i?1:0]=size},
   resize(w,h){this.bounds=[w,h];this.relativeTransform='changed'}}
 }
 const slight=node(103)
 assert.equal(await ctx.fitLine(a,slight),'spacing')
 assert.ok(slight.width<=100)
 assert.equal(slight.relativeTransform,'original')
 assert.equal(slight.textAutoResize,'NONE')
 assert.deepEqual(slight.bounds,[100,22])
 const mixed=node(108)
 assert.equal(await ctx.fitLine({...a,runs:[{start:0,end:2,size:20},{start:2,end:5,size:10}]},mixed),'size')
 assert.equal(mixed.sizes[0],2*mixed.sizes[1])
 assert.ok(mixed.sizes[0]>=18&&mixed.width<=100)
 const large=node(140)
 assert.equal(await ctx.fitLine(a,large),'review')
 assert.equal(large.sizes[0],20)
 for(const data of [{height:50},{characters:'12\n45'},{runs:[]}]){
  assert.equal(await ctx.fitLine({...a,...data},{}),undefined)
 }
 const broken=node(103)
 Object.defineProperty(broken,'width',{get(){throw Error('measure')}})
 await assert.rejects(ctx.fitLine(a,broken),/measure/)
 assert.equal(broken.relativeTransform,'original')
 assert.deepEqual(broken.bounds,[100,22])
})

test('prefer available CJK font while retaining weight',async()=>{
 const ctx=importer()
 ctx.figma.loadFontAsync=async f=>{if(f.style!=='Bold')throw Error('missing')}
 const face=await ctx.substituteFont('示例',{style:'Heavy'},{family:'Inter',style:'Regular'})
 assert.equal(face.family,'Noto Sans SC')
 assert.equal(face.style,'Bold')
})

test('offline preview rejects plugin manifests, empty and corrupt packages',async()=>{
 const html=fs.readFileSync(path.join(__dirname,'../assets/Bridge/Figma/ui.html'),'utf8')
 const ctx={}
 vm.runInNewContext(html.slice(html.indexOf('const installHint'),html.indexOf('function prepared')),ctx)
 const read=(name,data)=>ctx.readPack({name,text:async()=>JSON.stringify(data)})
 await assert.rejects(read('manifest.json',{}),/Import plugin/)
 await assert.rejects(read('fake.mg.json',{main:'code.js',api:'1'}),/Import plugin/)
 await assert.rejects(read('other.json',sample),/mg\.json/)
 await assert.rejects(read('empty.mg.json',{...sample,pages:[]}),/无效/)
 await assert.rejects(read('bad.mg.json',{...sample,count:1}),/数量/)
 assert.equal((await read('demo.mg.json',sample)).count,5)
})

test('offline target is rechecked after preview and preserves name and editable stretch',async()=>{
 let reply
 const page={id:'1:2',name:'Target',type:'PAGE',children:[],async loadAsync(){},appendChild(n){this.children.push(n)}}
 const figma={root:{name:'Demo'},fileKey:'DemoKey',currentPage:page,showUI(){},ui:{postMessage(m){reply=m}},
  async getNodeByIdAsync(id){return id===page.id?page:null},async loadFontAsync(){},
  createRectangle(){return {type:'RECTANGLE',visible:true,opacity:1,resize(width,height){Object.assign(this,{width,height})}}},
  base64Decode:atob,createImage(){return {hash:'example'}}}
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/Bridge/Figma/code.js'),'utf8'),{figma,__html__:''})
 const send=figma.ui.onmessage,url=plan[0].target
 await send({previewTarget:true,url})
 const inPlace=reply.targetInfo
 assert.equal(inPlace.name,'Target')
 const pack=structuredClone({...sample,pages:[sample.pages[1]],count:1})
 pack.pages[0].nodes[0].fills[0].scaleMode='STRETCH'
 const write=async changes=>{await send({url,inPlace,confirmed:true,pack:structuredClone(pack),...changes});return reply}
 assert.equal((await write({pack:sample})).complete,false)
 assert.equal((await write({confirmed:false})).complete,false)
 assert.equal((await write({url:url.replace('DemoKey','Other')})).complete,false)
 figma.currentPage={id:'1:3'}
 assert.equal((await write()).complete,false)
 figma.currentPage=page
 page.name='Renamed'
 assert.equal((await write()).complete,false)
 page.name='Target'
 figma.root.name='Document'
 assert.equal(page.children.length,0)
 const result=await write()
 assert.equal(result.complete,true,JSON.stringify(result))
 assert.equal(result.audit.stretch,1)
 assert.equal(page.name,'Target')
 assert.equal(page.children[0].fills[0].scaleMode,'CROP')
 assert.equal(JSON.stringify(page.children[0].fills[0].imageTransform),'[[1,0,0],[0,1,0]]')
 assert.equal((await write()).complete,false)
 assert.equal(page.children.length,1)
})

test('panels recover before assignment and preserve MasterGo page ID strings',async()=>{
 for(const app of ['MasterGo','Figma']){
  const fields={},messages=[]
  const html=fs.readFileSync(path.join(__dirname,'../assets/Bridge/'+app+'/ui.html'),'utf8')
  const ctx={document:{getElementById:id=>fields[id]||(fields[id]={value:'',checked:true})},
   parent:{postMessage:m=>messages.push(m.pluginMessage)},crypto:require('node:crypto').webcrypto,
   URL,AbortController,setTimeout,clearTimeout,fetch:async()=>{throw Error('offline')}}
  vm.runInNewContext(html.match(/<script>([\s\S]+?)<\/script>/)[1],ctx)
  ctx.document.getElementById('key').value='test'
  fields.connect.onclick()
  const {nonce}=messages.pop()
  await ctx.onmessage({data:{pluginMessage:{nonce,identity:true,release:'0.7.0-beta'}}})
  assert.equal(fields.go.disabled,false)
  assert.match(fields.log.textContent,/离线迁移/)
  if(app==='MasterGo'){
   fields.scope.value='id'
   ctx.document.getElementById('pageId').value='https://mastergo.com/goto/demo?page_id=2%3A003&file=123&layer_id=1%3A004'
   fields.go.onclick()
   assert.equal(messages[0].pageId,'2:003')
   assert.equal(messages[0].expected,'123')
   assert.equal(messages[0].layerId,'1:004')
  }
 }
})

test('rotated boolean accepts only a bounded common drift',()=>{
 const {commonShift}=importer()
 const matrix=[[0,-1,7],[1,0,9]]
 const children=['a','b'].map(name=>({name,matrix:[[1,0,0],[0,1,0]]}))
 const source={matrix,children}
 const actual={relativeTransform:matrix,children:children.map(({name})=>({name,relativeTransform:[[1,0,2],[0,1,-1]]}))}
 assert.equal(JSON.stringify(commonShift(source,actual).matrix),'[[0,-1,6],[1,0,7]]')
 actual.children[1].relativeTransform[0][2]=2.1
 assert.equal(commonShift(source,actual),undefined)
 for(const n of actual.children)n.relativeTransform[0][2]=4
 assert.equal(commonShift(source,actual),undefined)
})
test('font mapping retains available weight and rejects malformed entries',async()=>{
 const ctx=importer()
 ctx.figma.loadFontAsync=async f=>{if(f.style!=='Bold')throw Error()}
 assert.equal((await ctx.mappedFont(ctx.parseFonts('{"A":"B"}'),{family:'A',style:'Heavy'})).style,'Bold')
 assert.throws(()=>ctx.parseFonts('{"A":1}'))
})

test('direct writes require empty page then unchanged top-level IDs',async()=>{
 const {figma}=importer()
 let reply,seq=0
 const page={id:'1:2',type:'PAGE',name:'Target',children:[],async loadAsync(){},appendChild(n){this.children.push(n)}}
 Object.assign(figma,{currentPage:page,fileKey:'DemoKey',root:{name:'Document'},async getNodeByIdAsync(){return page},
  async loadFontAsync(){},base64Decode:atob,base64Encode:btoa,createImage(){return {hash:'example'}},
  createRectangle(){return {id:'3:'+ ++seq,type:'RECTANGLE',visible:true,opacity:1,async exportAsync(){return 'png'},
   resize(width,height){Object.assign(this,{width,height})}}}})
 figma.ui.postMessage=m=>reply=m
 const send=figma.ui.onmessage
 await send({inspect:true,url:plan[0].target,direct:true})
 assert.ok(reply.identity)
 const pack=structuredClone({...sample,pages:[sample.pages[1]],count:1})
 pack.pages[0].preview={index:0,scale:1}
 const write=async (part,priorIds)=>{await send({direct:true,expected:'DemoKey',pack:structuredClone(pack),part,
  destination:part?page.id:undefined,previous:part,priorIds});return reply}
 const first=await write(0,[])
 assert.equal(first.complete,true,JSON.stringify(first))
 assert.equal((await write(0,[])).complete,false)
 assert.equal((await write(1,['3:5'])).complete,false)
 assert.equal((await write(1,first.rootIds)).complete,true)
 assert.equal((await write(2,['3:2','3:1'])).complete,false)
 assert.equal(page.children.length,2)
})

test('recheck fixed-width amount wrapping and keep the original box',async()=>{
 const ctx=importer()
 const a={characters:'19.99',width:100,height:40,runs:[{start:0,end:5,size:36}]}
 const node={characters:a.characters,letterSpacing:{unit:'PIXELS',value:0},relativeTransform:'original',
  getRangeAllFontNames(){return []},get width(){return 100+4*this.letterSpacing.value},
  get height(){return this.textAutoResize==='HEIGHT'&&this.width>=100?80:40},
  resize(w,h){this.bounds=[w,h]}}
 assert.equal(await ctx.fitLine(a,node),'spacing')
 assert.ok(node.width<100)
 assert.deepEqual(node.bounds,[100,40])
 assert.equal(node.textAutoResize,'NONE')
})
