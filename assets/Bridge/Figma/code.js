figma.showUI(__html__,{width:430,height:620})

const fonts=new Map()
async function font(f){
 const key=JSON.stringify(f)
 if(!fonts.has(key))fonts.set(key,figma.loadFontAsync(f).then(()=>true,()=>false))
 return fonts.get(key)
}
function parseFonts(raw){
 const map=JSON.parse(raw||'{}')
 if(!map||typeof map!=='object'||Array.isArray(map)||Object.keys(map).some(k=>!k.trim()||typeof map[k]!=='string'||!map[k].trim()))throw Error('字体映射应为字体名称到名称的 JSON 对象')
 return map
}
async function mappedFont(map,f){
 if(!f||!Object.prototype.hasOwnProperty.call(map,f.family))return
 for(const style of new Set([f.style,/bold|heavy|black/i.test(f.style)?'Bold':'Regular','Regular'])){
  const candidate={family:map[f.family],style}
  if(await font(candidate))return candidate
 }
}
async function substituteFont(text,requested,fallback){
 const family=/[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/.test(text)?'Noto Sans SC':'Inter'
 if(/^[¥￥$€£0-9:.,% +*-]+$/.test(text)){
  const numeric={family:'Roboto',style:/bold|medium|heavy/i.test(requested&&requested.style||'')?'Medium':'Regular'}
  if(await font(numeric))return numeric
 }
 const style=(requested&&requested.style||'Regular').replace('Semibold','SemiBold')
 for(const weight of new Set([style,/bold|heavy|black/i.test(style)?'Bold':'Regular','Regular'])){
  const candidate={family,style:weight}
  if(await font(candidate))return candidate
 }
 return fallback
}
function singleLine(a){
 const runs=a.runs||[],text=a.characters
 return !!(text&&a.width>=2&&a.height>0&&!/[\r\n\u2028\u2029]/.test(text)&&runs.length&&
  runs.every((r,i)=>r.start===(i?runs[i-1].end:0)&&r.end>r.start&&r.size>0)&&
  runs[runs.length-1].end===text.length&&a.height<=1.35*runs.reduce((h,r)=>Math.max(h,r.line>0?r.line:r.size*1.2),0))
}
async function fitLine(a,n){
 if(!singleLine(a))return
 for(const face of n.getRangeAllFontNames(0,n.characters.length)){
  if(!await font(face))return 'review'
 }
 const matrix=n.relativeTransform,w=a.width,spacing=n.letterSpacing
 // Re-measure with the actual box width. Natural widths can round down.
 function fits(){
  if(n.width>w+.05)return false
  n.textAutoResize='HEIGHT'
  n.resize(w,a.height)
  const ok=!(n.height>a.height+.5)
  n.textAutoResize='WIDTH_AND_HEIGHT'
  return ok
 }
 const scale=k=>{for(const r of a.runs)n.setRangeFontSize(r.start,r.end,r.size*k)}
 try{
  n.textAutoResize='WIDTH_AND_HEIGHT'
  const measured=n.width
  if(!Number.isFinite(measured)||measured<=0)return 'review'
  if(fits())return
  const ratio=(w-Math.min(1,w*.025))/measured
  if(ratio>=.90&&a.runs.length===1&&/^[\x20-\x7e\u3400-\u9fff\uff00-\uffef]+$/.test(a.characters)&&a.characters.length>1&&spacing&&typeof spacing==='object'){
   const delta=(w-measured-Math.min(1,w*.025))/(a.characters.length-1)
   if(delta<0&&delta>=-.06*a.runs[0].size&&spacing.unit==='PIXELS'){
    n.letterSpacing={unit:'PIXELS',value:spacing.value+delta}
    if(fits())return 'spacing'
    n.letterSpacing=spacing
   }
  }
  if(ratio<1&&ratio>=.90&&a.runs.every(r=>r.size*ratio>=1)){
   scale(ratio)
   if(fits())return 'size'
   scale(1)
  }
  return 'review'
 }finally{
  n.textAutoResize='NONE'
  n.resize(a.width,a.height)
  n.relativeTransform=matrix
 }
}
function gradientMatrix(x){
 const h=x.gradientHandlePositions
 if(x.type!=='GRADIENT_LINEAR'||!h||h.length<2){
  const m=x.gradientTransform||x.transform
  if(!Array.isArray(m)||m.length!==2||!m.every(r=>Array.isArray(r)&&r.length===3&&r.every(Number.isFinite))||
     Math.abs(m[0][0]*m[1][1]-m[0][1]*m[1][0])<1e-12)throw Error('无效渐变矩阵')
  return m
 }
 const {x:u,y:v}=h[0],dx=h[1].x-u,dy=h[1].y-v
 const length2=dx*dx+dy*dy
 if(!Number.isFinite(length2)||!(length2>1e-12))throw Error('渐变端点重合')
 return [[dx/length2,dy/length2,-(dx*u+dy*v)/length2],
         [-dy/length2,dx/length2,.5+(dy*u-dx*v)/length2]]
}
function validCrop(m){
 if(!Array.isArray(m)||m.length!==2||!m.every(row=>Array.isArray(row)&&row.length===3&&row.every(Number.isFinite)))return false
 const det=m[0][0]*m[1][1]-m[0][1]*m[1][0]
 return Number.isFinite(det)&&Math.abs(det)>1e-12
}
function matches(expected,actual){
 if(typeof expected==='number')return Number.isFinite(actual)&&Math.abs(expected-actual)<.001
 if(Array.isArray(expected))return Array.isArray(actual)&&actual.length===expected.length&&expected.every((v,i)=>matches(v,actual[i]))
 if(expected&&typeof expected==='object')return !!actual&&Object.keys(expected).every(k=>matches(expected[k],actual[k]))
 return actual===expected
}
function attr(s,key){
 const found=new RegExp('\\s'+key+'="([^"]+)"').exec(' '+s)
 return found?found[1]:undefined
}
// Legacy outlined strokes include half the stroke outside each logical edge.
function svgStrokePadding(a){
 const m=/^<svg\s+([^>]+)>\s*<path\s+([^>]+)\/>\s*<\/svg>$/.exec(a.svg)
 if(!m||a.isMask||!(a.width>0&&a.height>0)||/\s(?:style|stroke[\w-]*|filter|mask|clip-path|transform|class)\s*=/.test(a.svg))return 0
 if(attr(m[2],'fill-rule')!=='evenodd'||!/^#[\da-f]{6}$/i.test(attr(m[2],'fill'))||
    !/^M[LQC0-9.,\s-]+Z$/.test(attr(m[2],'d')))return 0
 const w=Number(attr(m[1],'width')),h=Number(attr(m[1],'height'))
 const box=(attr(m[1],'viewBox')||'').split(/[ ,]+/).map(Number)
 const d=w-a.width
 return d>.01&&matches(d,h-a.height)&&matches([0,0,w,h],box)?d/2:0
}
function resizeSvg(a,n){
 const pad=svgStrokePadding(a)
 if(!pad||n.children.length!==1||n.children[0].type!=='VECTOR')return n.resize(Math.max(.01,a.width),Math.max(.01,a.height))
 const v=n.children[0],x=v.x-pad,y=v.y-pad,w=v.width,h=v.height
 n.resizeWithoutConstraints(a.width,a.height)
 n.clipsContent=false
 v.x=x;v.y=y
 if(!matches([x,y,w,h],[v.x,v.y,v.width,v.height])||n.clipsContent)throw Error('SVG 描边外扩异常')
}
// Only normalize a single path with a known MasterGo export structure.
function normalizeSvg(a){
 const svg=a.svg,filtered=/<filter\b/i.test(svg)
 const single=(svg.match(/<[a-zA-Z][\w:-]*/g)||[]).join(' ')==='<svg <path'
 const rotation=/<g\s+transform="matrix\(([^)]+)\)">/.exec(svg)||(single&&/<path\s[^>]*\stransform="matrix\(([^)]+)\)"/.exec(svg))
 const fail=()=>{throw Error('SVG 滤镜或旋转边界不明确，请重导原生路径')}
 if(!filtered&&!rotation)return false
 if(!filtered){
  const v=rotation[1].split(/[ ,]+/).map(Number),m=a.matrix
  if(!m||v.length!==6||!v.every(Number.isFinite)||!matches([m[0][0],m[1][0],m[0][1],m[1][1]],v.slice(0,4))||
     !matches(1,v[0]*v[3]-v[1]*v[2])||!matches(1,v[0]**2+v[1]**2)||
     !matches(v[0],v[3])||!matches(v[1],-v[2])||matches(v[0],1))return false
 }
 const path=/<path\s+([^>]+)\/>/.exec(svg)
 const tags=(svg.match(/<[a-zA-Z][\w:-]*/g)||[]).join(' ')
 const linear=tags==='<svg <defs <linearGradient <stop <stop <g <path'
 const shadow=tags==='<svg <defs <filter <feFlood <feColorMatrix <feOffset <feGaussianBlur <feColorMatrix <feBlend <feBlend <path'
 const blur=tags==='<svg <defs <filter <feFlood <feBlend <feGaussianBlur <path'
 if(!path||(filtered?!shadow&&!blur:!linear&&!single&&tags!=='<svg <g <path')||
    /\s(?:style|stroke[\w-]*|opacity|mask|clip-path|class)=/.test(svg)||
    (svg.match(/\stransform=/g)||[]).length!==(filtered?0:1))fail()
 const hex=attr(path[1],'fill'),alpha=Number(attr(path[1],'fill-opacity')||1)
 const d=attr(path[1],'d')||''
 if((!linear&&!/^#[\da-f]{6}$/i.test(hex))||!(alpha>=0&&alpha<=1)||!/^M[MLQCZ0-9.,\s-]+$/.test(d))fail()
 const number=/-?(?:\d*\.)?\d+/g
 const coords=(d.match(number)||[]).map(Number)
 if(coords.length<4||coords.length%2||coords.length>20000)fail()
 const origin=[0,1].map(k=>{
  const values=coords.filter((_,i)=>i%2===k),low=Math.min(...values)
  if(filtered&&!matches(Math.max(...values)-low,k?a.height:a.width))fail()
  return low
 })
 let index=0
 const data=d.replace(number,v=>String(Math.round((Number(v)-origin[index++%2])*1e6)/1e6)).replace(/,/g,' ')
 const effects=[]
 if(filtered){
  const id=attr(svg.match(/<filter [^>]+>/)[0],'id')
  if(!svg.includes('in="SourceGraphic"')||(shadow&&!svg.includes('in="SourceAlpha"')))fail()
  if(!id||attr(path[1],'filter')!=='url(#'+id+')'||!svg.includes('flood-opacity="0"')||
     (svg.match(/mode="normal"/g)||[]).length!==(shadow?2:1))fail()
  const radius=2*Number(attr(svg,'stdDeviation'))
  if(!Number.isFinite(radius)||radius<0)fail()
  if(blur)effects.push({type:'LAYER_BLUR',radius})
  else{
   const [mask,color]=svg.match(/<feColorMatrix [^>]+>/g).map(tag=>(attr(tag,'values')||'').trim().split(/\s+/).map(Number))
   const x=Number(attr(svg,'dx')),y=Number(attr(svg,'dy'))
   if(!Number.isFinite(x+y)||mask.length!==20||mask.some((v,i)=>i===18?v!==127:v!==0)||
      color.length!==20||color.some((v,i)=>[4,9,14,18].includes(i)?!(v>=0&&v<=1):v!==0))fail()
   effects.push({type:'DROP_SHADOW',radius,offset:{x,y},color:{r:color[4],g:color[9],b:color[14],a:color[18]}})
  }
 }
 function color(value,a){
  if(!/^#[\da-f]{6}$/i.test(value)||!(a>=0&&a<=1))fail()
  const [r,g,b]=value.slice(1).match(/../g).map(v=>parseInt(v,16)/255)
  return {r,g,b,a}
 }
 let fill
 if(linear){
  const gradient=/<linearGradient [^>]*>/.exec(svg)[0],id=attr(gradient,'id')
  if(!id||hex!=='url(#'+id+')'||/gradientUnits|gradientTransform|spreadMethod|href/.test(gradient))fail()
  const gradientHandlePositions=[1,2].map(i=>({x:Number(attr(gradient,'x'+i)),y:Number(attr(gradient,'y'+i))}))
  const gradientStops=svg.match(/<stop\b[^>]*>/g).map((tag,i)=>{
   if(attr(tag,'offset')!==i*100+'%')fail()
   return {position:i,color:color(attr(tag,'stop-color'),Number(attr(tag,'stop-opacity')||1))}
  })
  fill={type:'GRADIENT_LINEAR',gradientHandlePositions,gradientStops,alpha}
  gradientMatrix(fill)
 }else fill={type:'SOLID',color:color(hex,alpha)}
 Object.assign(a,{type:'VECTOR',paths:[{data:data.endsWith('Z')?data:data+'Z',windingRule:attr(path[1],'fill-rule')==='evenodd'?'EVENODD':'NONZERO'}],
  fills:[fill],strokes:[],effects})
 delete a.svg
 return filtered?'filter':'rotation'
}
// Boolean operands may report their transform in the enclosing frame.
function localMatrix(n){
 const parent=n.parent
 if(!parent||parent.type!=='BOOLEAN_OPERATION'||!parent.absoluteTransform||!n.absoluteTransform)return n.relativeTransform
 const [[a,b,x],[c,d,y]]=parent.absoluteTransform
 const [[u,v,h],[w,z,k]]=n.absoluteTransform
 const det=a*d-b*c
 if(Math.abs(det)<1e-9)throw Error('布尔父层变换不可逆')
 return [[d,-b],[-c,a]].map(([i,j])=>[(i*u+j*w)/det,(i*v+j*z)/det,(i*(h-x)+j*(k-y))/det])
}
// Some editors include invisible operand bounds. Only compensate a common
// translation, preserving every operand and the parent's linear transform.
function commonShift(a,n){
 const kids=a.children||[]
 if(!a.matrix||kids.length<2||kids.length!==n.children.length||!matches(a.matrix,localMatrix(n)))return
 let shift
 for(let i=0;i<kids.length;i++){
  const c=kids[i],child=n.children[i],m=localMatrix(child)
  if(!c.matrix||!m||c.name!==child.name||c.type==='BOOLEAN_OPERATION')return
  const delta=m.map((row,k)=>row[2]-c.matrix[k][2])
  if(!m.every((row,k)=>matches(row.slice(0,2),c.matrix[k].slice(0,2)))||
     delta.some((x,k)=>!Number.isFinite(x)||Math.abs(x)>3||(shift&&Math.abs(x-shift[k])>.005)))return
  if(!shift)shift=delta
 }
 if(shift.every(x=>Math.abs(x)<.01))return
 return {shift,matrix:a.matrix.map(([u,v,t])=>[u,v,t-u*shift[0]-v*shift[1]])}
}
function restoreBoolean(a,n,checking=false){
 // Child creation can move the boolean's local origin. Keep the first operand
 // as a moving anchor, then position the completed operation in its parent.
 const kids=a.children||[]
 if(kids.length&&kids.every(c=>c.matrix)){
  for(let i=1;i<kids.length;i++){
   const first=n.children[0].relativeTransform
   const wanted=kids[i].matrix.map((row,k)=>[row[0],row[1],first[k][2]+row[2]-kids[0].matrix[k][2]])
   if(!matches(wanted,n.children[i].relativeTransform))n.children[i].relativeTransform=wanted
  }
 }
 if(!checking&&a.matrix&&!matches(a.matrix,n.relativeTransform))n.relativeTransform=a.matrix
}
let binding
async function identify(url){
 const match=/^https:\/\/(?:www\.)?figma\.com\/(?:design|file)\/([a-zA-Z0-9]+)(?:[/?#]|$)/.exec(url)
 if(!match)throw Error('请粘贴当前文件的 Figma 设计链接')
 url=url.split('#')[0]
 if((url.match(/[?&]node-id=/gi)||[]).length!==1)throw Error('需要唯一目标节点')
 const node=/[?&]node-id=(\d+)(?:-|:|%3A)(\d+)(?:[&#]|$)/i.exec(url)
 const nodeId=node&&node[1]+':'+node[2]
 let key
 try{key=figma.fileKey}catch(e){}
 if(key&&key!==match[1])throw Error('文件 ID 不匹配')
 if((!nodeId||nodeId==='0:0'||!(await figma.getNodeByIdAsync(nodeId))))throw Error('需要当前文件内已有画板或页面的链接')
 return {fileKey:match[1],nodeId,verifiedKey:!!key}
}
async function emptyTarget(url){
 const link=await identify(url)
 const page=await figma.getNodeByIdAsync(link.nodeId)
 if(!page||page.type!=='PAGE')throw Error('请复制目标页面链接，不能使用画板链接')
 await page.loadAsync()
 if(figma.currentPage.id!==page.id)throw Error('请先切换到链接指定的页面')
 if(page.children.length)throw Error('目标页已有内容，已停止。请核对历史导入，避免重复写入')
 return {page,link}
}
function oneBoard(pack,id){
 const found=[]
 for(const page of pack.pages)for(const n of page.nodes)if(n.id===id)found.push({page,n})
 if(found.length!==1)throw Error('源顶层 ID 未唯一匹配')
 const {page,n}=found[0]
 let count=0
 const visit=a=>{count++;for(const child of a.children||[])visit(child)}
 visit(n)
 return {...pack,count,pages:[{name:page.name+' · 修复副本 '+id,nodes:[n]}]}
}
let busy=false
figma.ui.onmessage=async m=>{
 const send=data=>figma.ui.postMessage(Object.assign({},data,{nonce:m.nonce}))
 if(m.previewTarget){
  try{
   const {page,link}=await emptyTarget(m.url)
   send({targetInfo:{...link,name:page.name,file:figma.root.name}})
  }catch(e){send({targetError:String(e)})}
  return
 }
 if(m.inspect){
  binding=undefined
  try{parseFonts(m.fontMap);binding=await identify(m.url)
   binding.direct=!!m.direct
   if(binding.direct){
    binding.file=figma.root.name
    const page=await figma.getNodeByIdAsync(binding.nodeId)
    if(page.type!=='PAGE'||page.id!==figma.currentPage.id)throw Error('请先打开指定页面')
    binding.pageName=page.name
   }
   send({identity:true,release:'0.7.0-beta',doc:binding.fileKey,...binding})}
  catch(e){binding=undefined;send({error:String(e)})}
  return
 }
 if(m.expected&&(!binding||binding.fileKey!==m.expected||!!binding.direct!==!!m.direct)){send({done:true,summary:'文件变化',log:['停止写入']});return}
 if(!m.expected&&(m.destination||m.part))return
 if(busy)return
 busy=true
 let preview,rootIds
 const audit={rotation:0,filter:0,properties:0,checked:0,text:0,svg:0,images:0,crops:0,review:0,reviewItems:[],textFit:{spacing:0,size:0,review:0},fontReplacements:0},batches=[],log=[],images=new Map(),masters=new Map(),pending=[]
 let count=0,created=0,complete=false,destination,lastPage,roots=0
 try{
 const fontMap=parseFonts(m.fontMap)
 let p=m.pack
 if(!p||p.version!=='mg-bridge-1'||!Array.isArray(p.pages))throw Error('不支持的迁移包')
 if(m.direct&&(!m.expected||m.inPlace||m.board||p.pages.length!==1))throw Error('在线页面任务无效')
 if(m.inPlace&&(m.expected||m.board||m.destination||p.pages.length!==1||!m.confirmed))throw Error('原位导入仅支持确认后的单页离线包')
 if(m.board){
  if(m.expected||m.destination||m.part)throw Error('仅手动模式支持单画板修复')
  p=oneBoard(p,m.board)
 }
 let expected=0
 function effect(e){
  const base={type:e.type,radius:e.radius,visible:e.isVisible!==false}
  if(/SHADOW/.test(e.type)){
   const {r,g,b,a}=e.color
   Object.assign(base,{color:{r,g,b,a:a==null?1:a},offset:{x:e.offset.x,y:e.offset.y},spread:e.spread||0,blendMode:e.blendMode==='PASS_THROUGH'?'NORMAL':e.blendMode||'NORMAL'})
  }
  return base
 }
 const reviews=new Map()
 function record(a,reason){
  const item={source:a.id,reason}
  if(!reviews.has(a))reviews.set(a,[])
  reviews.get(a).push(item)
  audit.reviewItems.push(item)
  audit.review++
  log.push(a.name+' ['+a.id+'] '+reason)
 }
 function checkLayer(a){
  expected++
  const review=reason=>record(a,reason)
  function inspect(items,path){
   for(const [i,x] of (items||[]).entries()){
    if(x.type!=='IMAGE')continue
    const label=path+'['+i+'] '+x.key+' '
    if(!p.images||typeof p.images[x.key]!=='string'||!p.images[x.key])throw Error(label+'缺少图片数据')
    if(x.scaleMode==='STRETCH'){
     x.scaleMode='CROP'
     x.imageTransform=[[1,0,0],[0,1,0]]
     audit.stretch=(audit.stretch||0)+1
    }
    if(x.scaleMode==='CROP'){
     if(validCrop(x.imageTransform))audit.crops++
     else review(label+'CROP 缺少有效裁剪矩阵，暂用 FILL')
    }else if(x.scaleMode&&!['FIT','FILL'].includes(x.scaleMode))review(label+x.scaleMode+' 暂用 FILL')
   }
  }
  if(a.isMask&&a.isMaskVisible)review('请核对蒙版本身的可见内容')
  inspect(a.fills,'fills')
  inspect(a.strokes,'strokes')
  for(const [i,r] of (a.runs||[]).entries())inspect(r.fills,'runs['+i+'].fills')
  for(const e of a.effects||[])if(/BLUR$/.test(e.type)&&e.gradient&&e.gradient.mode!=='EVEN')review('非均匀模糊暂按均匀模糊处理')
  if(!['FRAME','GROUP','SECTION','COMPONENT','COMPONENT_SET','INSTANCE','RECTANGLE','ELLIPSE','TEXT','VECTOR','SVG','INTELLIGENT_CONTAINER','SLICE','BOOLEAN_OPERATION'].includes(a.type))throw Error(a.name+' 不支持 '+a.type)
  if(a.type==='TEXT'&&typeof a.characters!=='string')throw Error('缺文字内容')
  if(a.type==='SVG'&&(!/<svg[\s>]/i.test(a.svg)||/<(?:[\w-]+:)?(?:image|feImage|foreignObject|text)\b|data:image/i.test(a.svg)))throw Error('不支持的 SVG '+a.name)
  if(a.type==='SVG'){
   try{
    const kind=normalizeSvg(a)
    if(kind)audit[kind]++
    else if(!/<(?:rect|circle|polygon|ellipse|line|polyline)\b|<path\b[^>]*\sd=["']\s*[Mm][^"']*\d/i.test(a.svg))throw Error('空 SVG 路径')
   }catch(e){throw Error(a.name+' ['+a.id+'] '+e)}
  }
  if(a.type==='VECTOR'&&(a.emptyNetwork||!a.paths||!a.paths.length||a.paths.some(p=>!p.data||!p.data.trim())))throw Error(a.name+' ['+a.id+'] 空矢量路径')
 }
 let invalid=0
 function preflight(a){
  try{checkLayer(a)}catch(e){invalid++;log.push(String(e))}
  for(const c of a.children||[])preflight(c)
 }
 for(const page of p.pages)for(const a of page.nodes)preflight(a)
 if(!m.expected)audit.visual={status:'not-sampled'}
 if(invalid)throw Error('预检未通过 '+invalid+' 层，未创建页面')
 if(!expected||expected!==p.count)throw Error('包为空或图层数异常')
 if(m.part>0&&!m.destination)throw Error('缺少续写目标')
 for(const s of p.issues||[])log.push(s)
 const fallback={family:'Inter',style:'Regular'}
 if(!await font(fallback)){fonts.delete(JSON.stringify(fallback));throw Error('network: fallback font unavailable')}
 function paint(x){
  const base={visible:x.isVisible!==false,opacity:x.alpha==null?1:x.alpha}
  if(x.blendMode&&x.blendMode!=='PASS_THROUGH')base.blendMode=x.blendMode
  if(x.type==='IMAGE'){
   if(!images.has(x.key))images.set(x.key,figma.createImage(figma.base64Decode(p.images[x.key])).hash)
   if(x.scaleMode==='CROP'&&validCrop(x.imageTransform)){
    return {...base,type:'IMAGE',imageHash:images.get(x.key),scaleMode:'CROP',imageTransform:x.imageTransform}
   }
   return Object.assign(base,{type:'IMAGE',imageHash:images.get(x.key),scaleMode:x.scaleMode==='FIT'?'FIT':'FILL'})
  }
  if(x.type==='SOLID'){
   const c=x.color
   return {...base,type:'SOLID',color:{r:c.r,g:c.g,b:c.b},opacity:c.a==null?1:c.a}
  }
  return Object.assign(base,{type:x.type,gradientStops:x.gradientStops.map(s=>({position:s.position,color:{r:s.color.r,g:s.color.g,b:s.color.b,a:s.color.a==null?1:s.color.a}})),gradientTransform:gradientMatrix(x)})
 }
 async function build(a,parent){
  const warn=s=>log.push(a.name+' ['+a.id+'] '+s)
  let target
  const attempt=fn=>{try{fn()}catch(e){throw Error(a.name+' ['+a.id+'] Figma ['+(target||'未创建')+'] '+e)}}

  const t=a.type
  if(t==='SVG'){
   const n=figma.createNodeFromSvg(a.svg)
   target=n.id;parent.appendChild(n);n.name=a.name;if(a.isMask){n.isMask=true;n.maskType=a.isMaskOutline?'VECTOR':'ALPHA'}
   if(++count%100===0)send({status:'已创建 '+count+' 层'})
   attempt(()=>resizeSvg(a,n))
   if(a.matrix)attempt(()=>{n.relativeTransform=a.matrix})
   if(a.opacity!=null)attempt(()=>{n.opacity=a.opacity})
   n.visible=a.visible!==false;n.locked=false
   return
  }
  const n=t==='VECTOR'?figma.createVector():t==='TEXT'?figma.createText():t==='COMPONENT'?figma.createComponent():t==='ELLIPSE'?figma.createEllipse():t==='SLICE'?figma.createSlice():t==='BOOLEAN_OPERATION'?figma.createBooleanOperation():t==='RECTANGLE'?figma.createRectangle():figma.createFrame()
  target=n.id;parent.appendChild(n)
  n.name=a.name;if(a.isMask){n.isMask=true;n.maskType=a.isMaskOutline?'VECTOR':'ALPHA'}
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
  for(const k of ['strokeWeight','strokeAlign','strokeCap','cornerRadius','opacity','visible'])if(a[k]!=null&&k in n)attempt(()=>{n[k]=a[k]})
  if(a.effects)attempt(()=>{n.effects=a.effects.map(effect)})
  if(t==='TEXT'){
   n.fontName=fallback;n.characters=a.characters||'';n.textAutoResize='NONE'
   for(const r of a.runs||[]){
    const i=r.start,j=Math.min(r.end,n.characters.length)
    if(i>=j)continue
    let face=r.font
    if(face&&!(await font(face))&&face.style==='Semibold')face={family:face.family,style:'SemiBold'}
    if(face&&await font(face))attempt(()=>n.setRangeFontName(i,j,face))
    else {
     face=await mappedFont(fontMap,r.font)||await substituteFont(n.characters.slice(i,j),r.font,fallback)
     attempt(()=>n.setRangeFontName(i,j,face))
     audit.fontReplacements++
     warn('字体替换 '+JSON.stringify(r.font)+' → '+JSON.stringify(face))
    }
    if(r.size)attempt(()=>n.setRangeFontSize(i,j,r.size))
    if(r.line>0)attempt(()=>n.setRangeLineHeight(i,j,{unit:'PIXELS',value:r.line}))
    if(r.fills&&r.fills.length)attempt(()=>n.setRangeFills(i,j,r.fills.map(paint)))
   }
   if(!a.runs||!a.runs.length)warn('缺少文字样式')
   attempt(()=>{n.textAlignHorizontal=a.textAlignHorizontal;n.textAlignVertical=a.textAlignVertical})
  }
  if(t!=='BOOLEAN_OPERATION')attempt(()=>n.resize(Math.max(.01,a.width),Math.max(.01,a.height)))
  if(a.matrix)attempt(()=>{n.relativeTransform=a.matrix})
  if(t==='TEXT'){
   const method=await fitLine(a,n)
   if(method)audit.textFit[method]++
   if(method==='review')record(a,'单行文字无法安全适配，请检查换行或字体')
   else if(method)warn('单行适配 '+method)
  }
  for(const c of a.children||[]){
   await build(c,n)
  }
  if(t==='BOOLEAN_OPERATION')attempt(()=>{
   restoreBoolean(a,n)
   n.fills=(a.fills||[]).map(paint)
   n.strokes=(a.strokes||[]).map(paint)
  })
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
  if(m.direct){
   const dest=await figma.getNodeByIdAsync(binding.nodeId)
   if(!dest||dest.type!=='PAGE')throw Error('未找到指定页面')
   await dest.loadAsync()
   let key
   try{key=figma.fileKey}catch(e){}
   if(key?key!==binding.fileKey:binding.verifiedKey||figma.root.name!==binding.file)throw Error('目标文件变化')
   if(dest.id!==figma.currentPage.id||dest.name!==binding.pageName||(m.part&&dest.id!==m.destination))throw Error('目标页面变化')
   const prior=m.priorIds
   if(!Array.isArray(prior)||prior.length!==m.previous||(!m.part&&prior.length)||dest.children.length!==prior.length||
    dest.children.some((n,i)=>n.id!==prior[i]))throw Error('目标页非空或续批图层变化')
   created++;lastPage=dest;destination=dest.id
   batches.push({dest,page,start:prior.length})
   for(const a of page.nodes)await build(a,dest)
   continue
  }
  if(m.inPlace){
   const {page:dest,link}=await emptyTarget(m.url)
   if(dest.name!==m.inPlace.name||(!link.verifiedKey&&(m.inPlace.verifiedKey||figma.root.name!==m.inPlace.file))||link.nodeId!==m.inPlace.nodeId||link.fileKey!==m.inPlace.fileKey)throw Error('目标已变化，请重新预览')
   destination=dest.id
   audit.target={id:dest.id,name:dest.name,source:page.id,roots:page.nodes.length}
   created++;lastPage=dest
   batches.push({dest,page,start:0})
   for(const a of page.nodes)await build(a,dest)
   continue
  }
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
 const corrected=new Map()
 audit.aligned=[]
 function verify(a,n){
  const fail=reason=>record(a,reason)
  try{inspectNode(a,n,fail)}catch(e){fail('读取异常 '+e)}
  if(n&&reviews.has(a))for(const item of reviews.get(a))item.destination=n.id
  audit.checked++
  if(a.type!=='SVG'){
   const actual=n&&n.children||[],kids=a.children||[]
   if(kids.length!==actual.length){
    record(a,'子层数量变化')
    if(n) audit.reviewItems[audit.reviewItems.length-1].destination=n.id
   }
   kids.forEach((c,i)=>verify(c,actual[i]))
  }
 }
 function inspectNode(a,n,fail){
  if(!n||n.name!==a.name)return fail('缺失或顺序变化')
  if(a.type==='BOOLEAN_OPERATION'&&n.type===a.type&&a.booleanOperation===n.booleanOperation&&
     (!n.parent||n.parent.type!=='BOOLEAN_OPERATION')&&n.width>0&&n.height>0){
   const fix=commonShift(a,n)
   if(fix){
    n.relativeTransform=fix.matrix
    corrected.set(a,fix.matrix)
    a.children.forEach(c=>corrected.set(c,c.matrix.map(([u,v,t],i)=>[u,v,t+fix.shift[i]])))
    audit.aligned.push({source:a.id,destination:n.id,shift:fix.shift})
   }
  }
  for(const k of ['width','height']){
   if(a.type==='BOOLEAN_OPERATION'&&a[k]>0&&n[k]===0)fail(k+' 布尔运算塌缩')
   if(!Number.isFinite(n[k])||Math.abs(n[k]-a[k])>.5)fail(k+' 尺寸变化')
  }
  if(a.type==='BOOLEAN_OPERATION'&&a.booleanOperation!==n.booleanOperation)fail('布尔运算变化')
  if(a.matrix){
   const wanted=corrected.get(a)||a.matrix,actual=localMatrix(n)
   if(!actual||wanted.some((row,k)=>!matches(row.slice(0,2),actual[k].slice(0,2))||!Number.isFinite(actual[k][2])||Math.abs(row[2]-actual[k][2])>.01))fail('位置或变换变化')
  }
  if(a.visible!=null&&a.visible!==n.visible)fail('可见性变化')
  if(!!a.isMask!==!!n.isMask||(a.isMask&&n.maskType!==(a.isMaskOutline?'VECTOR':'ALPHA')))fail('蒙版变化')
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
   if(a.strokes&&a.strokes.length)for(const k of ['strokeWeight','strokeAlign','strokeCap']){
    if(a[k]!=null&&!matches(a[k],n[k]))fail(k+' 描边变化')
   }
   if(type==='TEXT')for(const r of a.runs||[]){
    if(r.fills&&r.fills.length&&!matches(r.fills.map(paint),n.getRangeFills(r.start,r.end)))fail('文字填色变化')
   }
   if(a.effects&&a.effects.length&&!matches(a.effects.map(effect),n.effects))fail('效果变化')
   for(const r of a.runs||[])if((r.fills||[]).some(x=>x.type==='IMAGE'))verifyImages(r.fills,n.getRangeFills(r.start,r.end))
  }
  audit.properties++
 }
 for(const batch of batches){
  const actual=batch.dest.children.slice(batch.start)
  if(m.direct)rootIds=actual.map(n=>n.id)
  roots+=actual.length
  if(actual.length!==batch.page.nodes.length)record(batch.page,'顶层数量变化')
  batch.page.nodes.forEach((a,i)=>verify(a,actual[i]))
  if(m.expected){
   const ref=batch.page.preview
   if(ref){
    audit.sampleNode=actual[ref.index].id
    const bytes=await actual[ref.index].exportAsync({format:'PNG',useAbsoluteBounds:true,constraint:{type:'SCALE',value:ref.scale}})
    if(!bytes.length||bytes.length>4194304)throw Error('目标预览缺失或过大')
    preview=figma.base64Encode(bytes)
   }else if(batch.page.nodes.some(a=>a.visible!==false&&a.width>0&&a.height>0&&a.type!=='SLICE'))throw Error('缺少源预览，请重新导出')
   else audit.visual={status:'no-visible-root'}
  }
 }
 complete=!audit.review&&audit.checked===expected&&count===expected
 }catch(e){log.push('中断 '+e)}
 finally{busy=false;send({done:true,rootIds,preview,complete,destination,roots,count,audit,summary:(complete?'结构及属性检查通过 ':'需复核 ')+created+' 页 · '+count+' 层 · '+log.length+' 条提示',log})}
}
