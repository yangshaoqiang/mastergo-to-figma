figma.showUI(__html__,{width:430,height:490})

const fonts=new Map()
async function font(f){
 const key=JSON.stringify(f)
 if(!fonts.has(key))fonts.set(key,figma.loadFontAsync(f).then(()=>true,()=>false))
 return fonts.get(key)
}
function gradientMatrix(x){
 const h=x.gradientHandlePositions
 if(x.type!=='GRADIENT_LINEAR'||!h||h.length<2)return x.transform
 const {x:u,y:v}=h[0],dx=h[1].x-u,dy=h[1].y-v
 const length2=dx*dx+dy*dy
 if(!(length2>1e-12))throw Error('渐变端点重合')
 return [[dx/length2,dy/length2,-(dx*u+dy*v)/length2],
         [-dy/length2,dx/length2,.5+(dy*u-dx*v)/length2]]
}
function matches(expected,actual){
 if(typeof expected==='number')return Number.isFinite(actual)&&Math.abs(expected-actual)<.001
 if(Array.isArray(expected))return Array.isArray(actual)&&actual.length===expected.length&&expected.every((v,i)=>matches(v,actual[i]))
 if(expected&&typeof expected==='object')return !!actual&&Object.keys(expected).every(k=>matches(expected[k],actual[k]))
 return actual===expected
}
let binding
async function identify(url){
 const match=/^https:\/\/(?:www\.)?figma\.com\/(?:design|file)\/([a-zA-Z0-9]+)(?:[/?#]|$)/.exec(url)
 if(!match)throw Error('请粘贴当前文件的 Figma 设计链接')
 const node=/[?&]node-id=(\d+)(?:-|:|%3A)(\d+)/i.exec(url)
 const nodeId=node&&node[1]+':'+node[2]
 let key
 try{key=figma.fileKey}catch(e){}
 if(key&&key!==match[1])throw Error('文件 ID 不匹配')
 if((!nodeId||nodeId==='0:0'||!(await figma.getNodeByIdAsync(nodeId))))throw Error('需要当前文件内已有画板或页面的链接')
 return {fileKey:match[1],nodeId,verifiedKey:!!key}
}
let busy=false
figma.ui.onmessage=async m=>{
 const send=data=>figma.ui.postMessage(Object.assign({},data,{nonce:m.nonce}))
 if(m.inspect){
  binding=undefined
  try{binding=await identify(m.url);send({identity:true,doc:binding.fileKey,...binding})}
  catch(e){send({error:String(e)})}
  return
 }
 if(m.expected&&(!binding||binding.fileKey!==m.expected)){send({done:true,summary:'文件变化',log:['停止写入']});return}
 if(!m.expected&&(m.destination||m.part||m.repair))return
 if(busy)return
 busy=true
 let preview
 const audit={properties:0,checked:0,text:0,svg:0,images:0},batches=[],log=[],images=new Map(),masters=new Map(),pending=[]
 let count=0,created=0,complete=false,destination,lastPage,roots=0
 try{
 const p=m.pack
 if(!p||p.version!=='mg-bridge-1'||!Array.isArray(p.pages))throw Error('不支持的迁移包')
 let expected=0
 function effect(e){
  const base={type:e.type,radius:e.radius,visible:e.isVisible!==false}
  if(/SHADOW/.test(e.type)){
   const {r,g,b,a}=e.color
   Object.assign(base,{color:{r,g,b,a:a==null?1:a},offset:{x:e.offset.x,y:e.offset.y},spread:e.spread||0,blendMode:e.blendMode==='PASS_THROUGH'?'NORMAL':e.blendMode||'NORMAL'})
  }
  return base
 }
 function preflight(a){
  expected++
  if(!['FRAME','GROUP','SECTION','COMPONENT','COMPONENT_SET','INSTANCE','RECTANGLE','ELLIPSE','TEXT','VECTOR','SVG','INTELLIGENT_CONTAINER','SLICE','BOOLEAN_OPERATION'].includes(a.type))throw Error(a.name+' 不支持 '+a.type)
  if(a.type==='TEXT'&&typeof a.characters!=='string')throw Error('缺文字内容')
  if(a.type==='SVG'&&(!/<svg[\s>]/i.test(a.svg)||/<(?:[\w-]+:)?(?:image|feImage|foreignObject|text)\b|data:image/i.test(a.svg)))throw Error('不支持的 SVG '+a.name)
  if(a.type==='SVG'&&/<filter\b/i.test(a.svg)){
   // A filter may expand the SVG viewport asymmetrically. Resizing it shrinks the artwork.
   throw Error(a.name+' ['+a.id+'] SVG 滤镜边界不可靠，请从源文件重导原生路径')
  }
  for(const c of a.children||[])preflight(c)
 }
 for(const page of p.pages)for(const a of page.nodes)preflight(a)
 if(!expected||expected!==p.count)throw Error('包为空或图层数异常')
 if(m.part>0&&!m.destination)throw Error('缺少续写目标')
 for(const s of p.issues||[])log.push(s)
 const fallback={family:'Inter',style:'Regular'}
 if(!await font(fallback)){fonts.delete(JSON.stringify(fallback));throw Error('network: fallback font unavailable')}
 function paint(x){
  const base={visible:x.isVisible!==false,opacity:x.alpha==null?1:x.alpha}
  if(x.type==='IMAGE'){
   if(!images.has(x.key))images.set(x.key,figma.createImage(figma.base64Decode(p.images[x.key])).hash)
   return Object.assign(base,{type:'IMAGE',imageHash:images.get(x.key),scaleMode:x.scaleMode==='FIT'?'FIT':'FILL'})
  }
  if(x.type==='SOLID'){
   const c=x.color
   return {visible:base.visible,type:'SOLID',color:{r:c.r,g:c.g,b:c.b},opacity:c.a==null?1:c.a}
  }
  return Object.assign(base,{type:x.type,gradientStops:x.gradientStops.map(s=>({position:s.position,color:{r:s.color.r,g:s.color.g,b:s.color.b,a:s.color.a==null?1:s.color.a}})),gradientTransform:gradientMatrix(x)})
 }
 async function build(a,parent){
  const warn=s=>log.push(a.name+' ['+a.id+'] '+s)
  const attempt=fn=>{try{fn()}catch(e){throw Error(a.name+' ['+a.id+'] '+e)}}

  const t=a.type
  if(t==='SVG'){
   const n=figma.createNodeFromSvg(a.svg)
   parent.appendChild(n);n.name=a.name;if(a.isMask)n.isMask=true
   if(++count%100===0)send({status:'已创建 '+count+' 层'})
   attempt(()=>n.resize(Math.max(.01,a.width),Math.max(.01,a.height)))
   if(a.matrix)attempt(()=>{n.relativeTransform=a.matrix})
   if(a.opacity!=null)attempt(()=>{n.opacity=a.opacity})
   n.visible=a.visible!==false;n.locked=false
   return
  }
  const n=t==='VECTOR'?figma.createVector():t==='TEXT'?figma.createText():t==='COMPONENT'?figma.createComponent():t==='ELLIPSE'?figma.createEllipse():t==='SLICE'?figma.createSlice():t==='BOOLEAN_OPERATION'?figma.createBooleanOperation():t==='RECTANGLE'?figma.createRectangle():figma.createFrame()
  parent.appendChild(n)
  n.name=a.name;if(a.isMask)n.isMask=true
  if(++count%100===0)send({status:'已创建 '+count+' 层'})
  if(t==='SLICE'){n.visible=a.visible!==false;n.resize(a.width,a.height);n.relativeTransform=a.matrix;n.locked=false;return}
  if(t==='VECTOR'&&!a.emptyNetwork)n.vectorPaths=a.paths
  if(t==='BOOLEAN_OPERATION')n.booleanOperation=a.booleanOperation
  if(t==='COMPONENT')masters.set(a.id,{n,a})
  if(t==='INSTANCE')pending.push({a,n})
  if(t==='COMPONENT_SET')warn('变体集转为普通容器')
  if('clipsContent' in n)n.clipsContent=!!a.clipsContent
  attempt(()=>{n.fills=(a.fills||[]).map(paint)})
  attempt(()=>{n.strokes=(a.strokes||[]).map(paint)})
  for(const k of ['strokeWeight','strokeAlign','cornerRadius','opacity','visible'])if(a[k]!=null&&k in n)attempt(()=>{n[k]=a[k]})
  if(a.effects)attempt(()=>{n.effects=a.effects.map(effect)})
  if(t==='TEXT'){
   n.fontName=fallback;n.characters=a.characters||'';n.textAutoResize='NONE'
   for(const r of a.runs||[]){
    const i=r.start,j=Math.min(r.end,n.characters.length)
    if(i>=j)continue
    let face=r.font
    if(face&&!(await font(face))&&face.style==='Semibold')face={family:face.family,style:'SemiBold'}
    if(face&&await font(face))attempt(()=>n.setRangeFontName(i,j,face))
    else warn('字体替换为 Inter '+JSON.stringify(r.font))
    if(r.size)attempt(()=>n.setRangeFontSize(i,j,r.size))
    if(r.line>0)attempt(()=>n.setRangeLineHeight(i,j,{unit:'PIXELS',value:r.line}))
    if(r.fills&&r.fills.length)attempt(()=>n.setRangeFills(i,j,r.fills.map(paint)))
   }
   if(!a.runs||!a.runs.length)warn('缺少文字样式')
   attempt(()=>{n.textAlignHorizontal=a.textAlignHorizontal;n.textAlignVertical=a.textAlignVertical})
  }
  attempt(()=>n.resize(Math.max(.01,a.width),Math.max(.01,a.height)))
  if(a.matrix)attempt(()=>{n.relativeTransform=a.matrix})
  for(const c of a.children||[]){
   await build(c,n)
  }
  if(['HORIZONTAL','VERTICAL'].includes(a.flexMode)){
   warn(m.layout?'已尝试自动布局，检查换行和尺寸':'已固定位置，原有自动布局')
   if(m.layout)attempt(()=>{
    n.layoutMode=a.flexMode;n.primaryAxisSizingMode='FIXED';n.counterAxisSizingMode='FIXED'
    for(const k of ['paddingTop','paddingLeft','paddingRight','paddingBottom','itemSpacing'])if(a[k]!=null)n[k]=a[k]
    const align={FLEX_START:'MIN',FLEX_END:'MAX',CENTER:'CENTER',SPACING_BETWEEN:'SPACE_BETWEEN'}
    n.primaryAxisAlignItems=align[a.mainAxisAlignItems]||'MIN';n.counterAxisAlignItems=align[a.crossAxisAlignItems]||'MIN'
   })
  }
  n.locked=false
 }
 for(const page of p.pages){
  const title=p.name+' / '+page.name
  if(m.expected&&!m.part&&m.destination)throw Error('首批不能覆盖已有页面')
  const dest=m.destination?await figma.getNodeByIdAsync(m.destination):figma.createPage()
  if(!dest||dest.type!=='PAGE')throw Error('未找到目标页')
  if(m.destination){
   await dest.loadAsync()
   if(dest.name!==title||dest.children.length!==m.previous)throw Error('目标页名称或图层数发生变化')
  }else {destination=dest.id;dest.name=title}
  created++;lastPage=dest;destination=dest.id
  batches.push({dest,page,start:dest.children.length})
  await figma.setCurrentPageAsync(dest)
  for(const a of page.nodes){
   await build(a,dest)
  }
 }
 function signature(a){
  const obj=Object.assign({},a)
  for(const k of ['id','type','name','matrix','locked','visible','source'])delete obj[k]
  return JSON.stringify(obj,(k,v)=>k==='id'?undefined:v)
 }
 for(const pair of pending){
  const a=pair.a,n=pair.n,master=masters.get(a.source)
  if(!m.link||!master||n.removed||signature(master.a)!==signature(a)){
   log.push(a.name+' ['+a.id+'] 实例保留为独立图层');continue
  }
  let copy
  try{
   copy=master.n.createInstance()
   n.parent.insertChild(n.parent.children.indexOf(n),copy)
   copy.name=n.name;copy.relativeTransform=n.relativeTransform;copy.visible=n.visible;copy.locked=n.locked
   n.remove()
  }catch(e){if(copy&&!copy.removed)copy.remove();log.push(a.name+' 关联失败 '+e)}
 }
 function verify(a,n){
  const fail=reason=>{throw Error(a.name+' ['+a.id+'] '+reason)}
  if(!n||n.name!==a.name)fail('缺失或顺序变化')
  for(const k of ['width','height']){
   if(!Number.isFinite(n[k])||Math.abs(n[k]-a[k])>.5)fail(k+' 尺寸变化')
  }
  if(a.matrix&&!matches(a.matrix,n.relativeTransform))fail('位置或变换变化')
  if(a.visible!=null&&a.visible!==n.visible)fail('可见性变化')
  if(!!a.isMask!==!!n.isMask)fail('蒙版变化')
  if(a.opacity!=null&&a.type!=='SLICE'&&!matches(a.opacity,n.opacity))fail('透明度变化')
  if(a.type==='SVG'){
   const leaves=n.findAll()
   if(!leaves.some(x=>['VECTOR','RECTANGLE','ELLIPSE','LINE','POLYGON','STAR'].includes(x.type))||
    [n,...leaves].some(x=>['fills','strokes'].some(k=>Array.isArray(x[k])&&x[k].some(v=>v.type==='IMAGE'))))fail('矢量解析异常')
   audit.svg++
  }else{
   if(a.type==='VECTOR'&&(!n||(!a.emptyNetwork&&!n.vectorPaths.length)||(a.emptyNetwork&&n.vectorPaths.length)))fail('路径缺失')
   const type=['GROUP','SECTION','INTELLIGENT_CONTAINER','COMPONENT_SET','INSTANCE'].includes(a.type)?'FRAME':a.type
   if(n.type!==type&&!(a.type==='INSTANCE'&&n.type==='INSTANCE'))fail('类型变化')
   if(type==='TEXT'){
    if(n.characters!==a.characters)fail('文字变化')
    audit.text++
   }
   function verifyImages(src,dst){
    for(const x of src||[])if(x.type==='IMAGE'){
     if(!Array.isArray(dst)||!dst.some(y=>y.type==='IMAGE'&&y.imageHash&&y.imageHash===images.get(x.key)))fail('图片填充缺失')
     audit.images++
    }
   }
   for(const k of ['fills','strokes']){
    verifyImages(a[k],n[k])
    if(type==='SLICE'||(type==='TEXT'&&k==='fills'&&a.runs&&a.runs.some(r=>r.fills&&r.fills.length)))continue
    if(!matches((a[k]||[]).map(paint),n[k]))fail(k+' 填色或描边变化')
   }
   if(type==='TEXT')for(const r of a.runs||[]){
    if(r.fills&&r.fills.length&&!matches(r.fills.map(paint),n.getRangeFills(r.start,r.end)))fail('文字填色变化')
   }
   if(a.effects&&a.effects.length&&!matches(a.effects.map(effect),n.effects))fail('效果变化')
   for(const r of a.runs||[])if((r.fills||[]).some(x=>x.type==='IMAGE'))verifyImages(r.fills,n.getRangeFills(r.start,r.end))
   const kids=a.children||[],actual=n.children||[]
   if(kids.length!==actual.length)fail('子层数量变化')
   kids.forEach((c,i)=>verify(c,actual[i]))
  }
  audit.properties++
  audit.checked++
 }
 for(const batch of batches){
  const actual=batch.dest.children.slice(batch.start)
  roots+=actual.length
  if(actual.length!==batch.page.nodes.length)throw Error('顶层数量变化')
  batch.page.nodes.forEach((a,i)=>verify(a,actual[i]))
  if(m.expected){
   const ref=batch.page.preview
   if(ref){
    const bytes=await actual[ref.index].exportAsync({format:'PNG',useAbsoluteBounds:true,constraint:{type:'SCALE',value:ref.scale}})
    if(!bytes.length||bytes.length>4194304)throw Error('目标预览缺失或过大')
    preview=figma.base64Encode(bytes)
   }else if(batch.page.nodes.some(a=>a.visible!==false&&a.width>0&&a.height>0&&a.type!=='SLICE'))throw Error('缺少源预览，请重新导出')
   else audit.visual={status:'no-visible-root'}
  }
 }
 complete=audit.checked===expected&&count===expected
 }catch(e){log.push('中断 '+e)}
 finally{busy=false;send({done:true,preview,complete,destination,roots,count,audit,summary:(complete?'结构及属性检查通过 ':'需复核 ')+created+' 页 · '+count+' 层 · '+log.length+' 条提示',log})}
}
