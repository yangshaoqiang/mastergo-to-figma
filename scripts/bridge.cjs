'use strict'
const fs=require('node:fs'), http=require('node:http'), crypto=require('node:crypto'), path=require('node:path')
process.umask(0o077)
const [cmd,dir,source,target,...ids]=process.argv.slice(2)
function check(ok,msg){if(!ok)throw Error(msg)}
check(dir,'node scripts/bridge.cjs direct DIR MASTERGO_URL FIGMA_URL | batch DIR PLAN | serve DIR | status DIR | doctor DIR | resolve DIR INDEX done|retry|empty FILE_INDEX')
const file=name=>path.join(dir,name)
const read=name=>JSON.parse(fs.readFileSync(file(name),'utf8'))
function save(name,value){
 const tmp=file(name+'.'+crypto.randomUUID())
 fs.writeFileSync(tmp,JSON.stringify(value,null,2),{flag:'wx'})
 fs.renameSync(tmp,file(name))
}
const job='job.json'
const page=id=>({id,state:'pending',parts:[],offset:0,cursor:0})
function direct(){
 const u=new URL(source),q=u.searchParams
 check(u.protocol==='https:'&&['mastergo.com','www.mastergo.com'].includes(u.hostname),'需要 MasterGo 链接')
 const field=(key,pattern)=>{
  check(q.getAll(key).length===1&&pattern.test(q.get(key)),'缺失或重复 '+key)
  return q.get(key)
 }
 const layerId=q.has('layer_id')?field('layer_id',/^\d+:\d+$/):undefined
 check(new URL(target).searchParams.getAll('node-id').length===1,'需要唯一目标页面')
 return [{source:field('file',/^\d+$/),target,pages:[field('page_id',/^\d+:\d+$/)],layerId}]
}
if(cmd==='batch'||cmd==='direct'){
 const files=cmd==="direct"?direct():JSON.parse(fs.readFileSync(source,'utf8'))
 check(Array.isArray(files)&&files.length,'缺少文件列表')
 const jobs=files.map((f,k)=>{
  check(typeof f.source==='string'&&typeof f.target==='string'&&f.target.trim(),'请用字符串提供来源与目标名称')
  const src=/^\d+$/.test(f.source)?f.source:new URL(f.source).searchParams.get('file')
  check(/^\d+$/.test(src),'缺少数字文件 ID')
  const all=f.pages==='all'
  check(all||Array.isArray(f.pages)&&f.pages.length&&f.pages.every(x=>typeof x==='string'&&/^\d+:\d+$/.test(x)),'指定 pages 数组或 all')
  const url=new URL(f.target)
  const key=/^\/(?:design|file)\/([a-zA-Z0-9]+)(?:\/|$)/.exec(url.pathname)
  check(url.protocol==='https:'&&['www.figma.com','figma.com'].includes(url.hostname)&&key,'需要 Figma 设计链接')
  const nodeId=(url.searchParams.get('node-id')||'').replace('-',':')
  check(/^\d+:\d+$/.test(nodeId)&&nodeId!=='0:0','请指定已有画板或页面链接')
  const limit=f.limit??30
  check(Number.isSafeInteger(limit)&&limit>0,'分批数无效')
  if(cmd==='batch')check(!('layerId' in f)&&(/^\d+$/.test(f.source)||!new URL(f.source).searchParams.has('layer_id')),'图层链接请使用 direct')
  return {k,direct:cmd==='direct',layerId:f.layerId,source:src,target:key[1],nodeId,paths:f.paths||{},limit,all,pages:all?[]:[...new Set(f.pages)].map(page)}
 })
 for(const key of ['source','target'])check(new Set(jobs.map(j=>j[key])).size===jobs.length,'重复来源或目标名，请核对清单')
 fs.mkdirSync(dir);save(job,{version:8,jobs});process.exit()
}
const data=read(job)
if(cmd==='doctor'){
 const live=fs.existsSync(file('activity.json'))?read('activity.json'):{}
 const age=when=>when?Math.max(0,Math.floor((Date.now()-when)/1000)):null
 const jobs=data.jobs.map(j=>({file:j.k,plugins:['mg','fg'].map(role=>{
  const seen=live.clients?.[role+j.k]
  return {app:role==='mg'?'MasterGo':'Figma',release:seen?.release||null,
   handshake:seen?'observed':'unknown',lastRequestSecondsAgo:age(seen?.time),
   inFlight:j.pages.some(p=>p.state===(role==='mg'?'exporting':'importing'))}
 })}))
 console.log(JSON.stringify({expected:'0.6.0-beta',heartbeatSecondsAgo:age(live.time),jobs},null,2))
 process.exit()
}
if(cmd==='status'){
 for(const j of data.jobs){
  console.log('File',j.k,'Pages',j.pages.length)
  console.table(j.pages.map((p,i)=>({i,id:p.id,name:p.name,state:p.state,exported:p.offset,total:p.total,batches:p.cursor,issues:p.issues||0,destination:p.destination,error:p.error})))
 }
 process.exit()
}
check(data.version===8,'旧任务请用原版本核实进度')
if(cmd==='resolve'){
 const j=data.jobs[Number(ids[0]||0)],p=j?.pages[Number(source)]
 check(p&&['importing','review','failed'].includes(p.state)&&['done','retry','empty'].includes(target),'请核实异常页和文件序号')
 if(p.state==='failed'){
  check(target==='retry'||target==='empty'&&p.total===0,'导出未完成')
  Object.assign(p,page(p.id),{state:target==='empty'?'empty':'pending',error:null,total:undefined,order:undefined})
 }else{
  check(target!=='empty','请核实目标页')
  if(target==='done'){p.state='verified';delete p.error}
  else {check(!p.destination&&!p.cursor,'已写入页面不可直接重试');p.state='ready';p.issues=0;delete p.error}
 }
 save(job,data);process.exit()
}
check(cmd==='serve','未知操作')
const keys={mg:crypto.randomBytes(16).toString('hex'),fg:crypto.randomBytes(16).toString('hex')}
const sessions={},receipts=new Map()
const clients={}
function heartbeat(){save('activity.json',{time:Date.now(),clients})}
function next(role,b){
 check(b.v===3&&b.quality===4&&b.release==='0.6.0-beta','请更新两端插件至 0.6.0-beta')
 const mg=role==='mg',j=data.jobs.find(x=>b.doc===(mg?x.source:x.target))
 check(j,'文件不在清单')
 if(!mg)check(!!j.direct===!!b.direct,'请核对在线写入模式和目标页面')
 if(!mg)check(j.target===b.fileKey&&b.nodeId===j.nodeId,'目标文件或节点不匹配')
 const slot=role+j.k
 check(typeof b.session==='string'&&b.session.length>5&&(!sessions[slot]||sessions[slot]===b.session),'连接无效或已有连接')
 sessions[slot]=b.session
 clients[slot]={release:b.release,time:Date.now()}
 heartbeat()
 const name=(i,c)=>j.k+'-'+i+'-'+c
 if(b.action==='poll'){
  if(mg&&j.all&&!j.pages.length){
   check(b.ids?.length&&b.ids.every(s=>typeof s==='string'&&s.length),'无法枚举源页面')
   j.pages=[...new Set(b.ids)].map(page);save(job,data)
  }
  if(!mg&&j.pages.some(p=>p.state==='review'))return {paused:true}
  const busy=mg?'exporting':'importing'
  if(j.pages.some(p=>p.state===busy))return {wait:busy}
  let i=j.pages.findIndex(p=>mg?p.state==='pending':p.state==='ready')
  if(i<0)i=j.pages.findIndex(p=>mg?p.state==='pending':['pending','exporting','ready'].includes(p.state))
  if(i<0)return {finished:!!j.pages.length,exceptions:j.pages.filter(p=>['review','failed'].includes(p.state)).length}
  const p=j.pages[i]
  if(mg){
   p.state=busy;save(job,data)
   return {i,scope:'id',layerId:j.layerId,pageId:p.id,offset:p.offset,limit:p.limit||j.limit,part:p.parts.length}
  }
  if(p.state!=='ready')return {wait:p.state}
  const pack=read(name(i,p.cursor)+'.mg.json')
  p.state=busy;save(job,data)
  return {i,pack,direct:j.direct,priorIds:j.direct?(p.rootIds||[]):undefined,part:p.cursor,destination:p.destination,previous:p.parts.slice(0,p.cursor).reduce((s,x)=>s+x.roots,0)}
 }
 const i=b.i,p=j.pages[i]
 check(b.action==='result'&&Number.isInteger(i)&&p,'任务无效')
 if(mg){
  check(p.state==='exporting'&&b.part===p.parts.length,'导出顺序异常')
  try{
   check(!b.error,b.error)
   const a=b.pack,q=a?.pages?.[0]
   check(a?.version==='mg-bridge-1'&&a.pages.length===1&&q.id===p.id&&Array.isArray(q.nodes)&&Array.isArray(q.order),'源页不匹配')
   if(j.layerId)check(q.order.length===1&&q.order[0]===j.layerId,'源图层不匹配')
   if(q.nodes.some(n=>n.visible!==false&&n.width>0&&n.height>0&&n.type!=='SLICE')){
    const ref=q.preview
    check(ref&&Number.isSafeInteger(ref.index)&&q.nodes[ref.index]&&ref.scale>0&&ref.scale<=1&&typeof ref.png==='string'&&ref.png.startsWith('iVBORw0KGgo'),'缺少源预览，请检查插件版本及导出权限')
   }
   if(!p.order){p.order=q.order;p.total=q.order.length;p.name=q.name}
   check(p.total,'空页或尚未加载')
   check(JSON.stringify(p.order)===JSON.stringify(q.order)&&q.nodes.length===Math.min(p.limit||j.limit,p.total-p.offset)&&q.nodes.every((x,k)=>x.id===p.order[p.offset+k]),'顶层列表变化，请重新导出')
   delete q.order
   if(j.paths[p.id])q.name=j.paths[p.id]+' / '+p.name
   save(name(i,b.part)+'.mg.json',a)
   p.parts.push({roots:q.nodes.length,count:a.count,visual:q.preview?'pass':'no-visible-root'})
   p.offset+=q.nodes.length;p.state=p.offset===p.total?'ready':'pending'
   if(p.state==='ready')delete p.order
  }catch(e){p.state='failed';p.error=String(e)
   if(/memory|包过大/i.test(p.error)&&(p.limit||j.limit)>1){p.limit=Math.max(1,Math.floor((p.limit||j.limit)/3));p.state='pending';delete p.error}}
 }else{
  check(p.state==='importing'&&b.part===p.cursor&&b.done&&Array.isArray(b.log),'导入顺序异常')
  const {destination,log,summary,audit,complete,roots,count}=b
  save('report-'+name(i,p.cursor)+'.json',{destination,log,summary,audit,complete,roots,count})
  const part=p.parts[p.cursor]
  const correctPage=!j.direct||(destination===j.nodeId&&Array.isArray(b.rootIds)&&b.rootIds.length===part.roots&&b.rootIds.every(id=>typeof id==='string'&&id))
  const good=correctPage&&complete===true&&audit?.properties===part.count&&audit?.visual?.status===part.visual&&!!part.visual&&Number.isSafeInteger(part.count)&&part.count>0&&audit?.checked===part.count&&count===part.count&&roots===part.roots&&destination&&(!p.cursor||destination===p.destination)
  if(good&&j.direct)p.rootIds=(p.rootIds||[]).concat(b.rootIds)
  if(!p.cursor&&destination)p.destination=destination
  if(!destination&&count===0&&roots===0&&log.includes('中断 Error: network: fallback font unavailable')&&(p.retries||0)<2){p.retries=(p.retries||0)+1;p.state='ready';save(job,data);return {ok:true}}
  p.issues=(p.issues||0)+log.length
  if(!good)p.error='写入已暂停，请核对当前批次报告及目标页'
  p.state=good?(++p.cursor===p.parts.length?'done':'ready'):'review'
 }
 save(job,data);console.log(j.k,i,p.id,p.state);return {ok:true}
}
const host='127.0.0.1',port=38471
const server=http.createServer(async(req,res)=>{
 res.setHeader('Access-Control-Allow-Origin','*')
 res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization')
 res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS')
 res.setHeader('Access-Control-Allow-Private-Network','true')
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Type','application/json')
 try{
  check([host+':'+port,'localhost:'+port].includes(req.headers.host),'Host 错误')
  if(req.method==='OPTIONS')return res.end()
  const role=req.url.slice(1)
  check(req.method==='POST'&&['mg','fg'].includes(role)&&req.headers.authorization==='Bearer '+keys[role],'配对码错误')
  let size=0,parts=[]
  for await(const chunk of req){size+=chunk.length;check(size<=256*1024*1024,'超过 256 MiB，请分批');parts.push(chunk)}
  let raw=Buffer.concat(parts)
  if(raw[0]===31&&raw[1]===139)raw=require('node:zlib').gunzipSync(raw,{maxOutputLength:256*1024*1024})
  const body=JSON.parse(raw.toString())
  check(typeof body.rid==='string'&&/^[0-9-]{7,64}$/.test(body.rid),'请求 ID 无效')
  const slot=JSON.stringify([role,body.doc,body.session])
  const deliver=reply=>{
   if(reply.length>32768&&/\bgzip\b/.test(req.headers['accept-encoding']||'')){
    res.setHeader('Content-Encoding','gzip')
    return res.end(require('node:zlib').gzipSync(reply,{level:3}))
   }
   res.end(reply)
  }
  const last=receipts.get(slot)
  if(last&&last.rid===body.rid)return deliver(last.reply)
  const reply=JSON.stringify(next(role,body))
  receipts.set(slot,{rid:body.rid,reply})
  deliver(reply)
 }catch(e){res.statusCode=400;res.end(JSON.stringify({error:e.message}))}
})
server.listen(port,host,()=>{
 for(const j of data.jobs)for(const p of j.pages){if(p.state==='exporting')p.state='pending';if(p.state==='importing'){p.state='review';p.error='上次写入中断，核对目标后再处理'}}
 save(job,data)
 heartbeat()
 setInterval(heartbeat,10000).unref()
 console.log('MasterGo',keys.mg,'\nFigma',keys.fg,'\nCtrl+C 停止服务')
})
