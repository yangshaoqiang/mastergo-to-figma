'use strict'
// Optional single-board adapter for hosts with Figma Plugin API execution.
const fs=require('node:fs')
const path=require('node:path')
const check=(ok,reason)=>{if(!ok)throw Error(reason)}
// LZW over ASCII JSON. Offset codes keep output away from quotes and controls.
// Only data is encoded. The importer is always plain JS.
function encode(data){
 const raw=JSON.stringify(data).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
 const dict=new Map()
 let word='',out=''
 function emit(){
  check(out.length<49000,'超过单次写入限制，请用 Bridge')
  out+=String.fromCharCode(0x3400+(word.length===1?word.charCodeAt(0):dict.get(word)))
 }
 for(const c of raw){
  if(!word||dict.has(word+c)){word+=c;continue}
  emit()
  dict.set(word+c,128+dict.size)
  word=c
 }
 emit()
 return out
}
function decode(input){
 const words=Array.from({length:128},(_,i)=>String.fromCharCode(i))
 let prev='',raw=''
 for(let i=0;i<input.length;i++){
  const k=input.charCodeAt(i)-0x3400
  const word=k===words.length?prev+prev[0]:words[k]
  if(!word)throw Error('Invalid data')
  raw+=word
  if(i)words.push(prev+word[0])
  prev=word
 }
 return JSON.parse(raw)
}
const {fromDesign}=require('./design.cjs')
function validate(pack,pageId,layerId){
 check(pack.version==='mg-bridge-1'&&pack.pages.length===1&&!pack.issues?.length,'需要无异常的单页包')
 const page=pack.pages[0],root=page.nodes[0]
 check(page.id===pageId&&page.nodes.length===1&&root.id===layerId&&root.type==='FRAME','源页面或画板不匹配')
 const ids=new Set()
 function visit(a){
  const fail='请改用 Bridge 处理 '+a.id
  check(!ids.has(a.id)&&a.id&&typeof a.name==='string'&&a.name.trim(),fail)
  ids.add(a.id)
  check(['FRAME','RECTANGLE','SVG','TEXT'].includes(a.type)&&a.width>0&&a.height>0&&
   [a.width,a.height].every(Number.isFinite)&&a.matrix?.length===2&&
   a.matrix.every(r=>r.length===3&&r.every(Number.isFinite)),fail)
  check(!a.strokes?.length&&(a.effects||[]).every(e=>e.type==="DROP_SHADOW"&&e.radius>=0&&[e.radius,e.spread,e.offset?.x,e.offset?.y,e.color?.r,e.color?.g,e.color?.b,e.color?.a].every(Number.isFinite))&&!a.isMask&&(!a.flexMode||a.flexMode==='NONE')&&
   (!a.blendMode||['NORMAL','PASS_THROUGH'].includes(a.blendMode))&&
   (!a.children?.length||a.type==='FRAME'),fail)
  check(a.cornerRadius==null||Number.isFinite(a.cornerRadius)&&a.cornerRadius>=0&&
   (!a.cornerRadius||['FRAME','RECTANGLE'].includes(a.type)),fail)
  check(a.opacity==null||Number.isFinite(a.opacity)&&a.opacity>=0&&a.opacity<=1,fail)
  const paints=arr=>{for(const f of arr||[])check((!f.blendMode||f.blendMode==='NORMAL')&&f.type==='SOLID'&&f.color&&[f.color.r,f.color.g,f.color.b,f.color.a??1].every(v=>Number.isFinite(v)&&v>=0&&v<=1),fail)}
  paints(a.fills)
  if(a.type==='TEXT'){
   check(typeof a.characters==='string'&&a.characters.length&&a.runs?.length,fail)
   let position=0
   for(const r of a.runs){
    check(r.start===position&&Number.isInteger(r.end)&&r.end>position&&Number.isFinite(r.size)&&r.size>0&&r.font?.family&&r.font.style&&Number.isFinite(r.spacing??0),fail)
    paints(r.fills)
    position=r.end
   }
   check(position===a.characters.length,fail)
  }
  if(a.type==='SVG')check(/^<svg\s/i.test(a.svg)&&/<path\b[^>]*\sd=["']\s*[Mm][^"']*\d/i.test(a.svg)&&
   !/<(?:[\w-]+:)?(?:image|feImage|foreignObject|text|script|style|use)\b|data:image|\bhref\s*=|\bon\w+\s*=|url\(\s*[^#]/i.test(a.svg),fail)
  for(const child of a.children||[])visit(child)
 }
 visit(root)
 check(ids.size===pack.count,'图层数不符')
 return root
}
async function append(root,target){
 const p=await figma.getNodeByIdAsync(target.id)
 if(!p||p.type!=='PAGE'||p.name!==target.name||figma.fileKey&&figma.fileKey!==target.key)throw Error('目标不匹配')
 await p.loadAsync()
 function guard(){
  if(p.name!==target.name||p.children.some(n=>n.name===root.name)||
   JSON.stringify(p.children.map(n=>n.id))!==JSON.stringify(target.ids))throw Error('同名画板或页面变化，请回读')
 }
 guard()
 const fontsUsed=new Map(),replacements=[],fit=[],created=[]
 async function prepare(a){
  if(a.type==='TEXT')for(const r of a.runs){
   const requested=r.font
   let face=requested
   if(!await font(face)){
    face=await substituteFont(a.characters.slice(r.start,r.end),requested,null)
    if(!face)throw Error('无法加载字体 '+a.id)
    replacements.push({id:a.id,start:r.start,requested,face})
   }
   fontsUsed.set(r,face)
  }
  for(const c of a.children||[])await prepare(c)
 }
 await prepare(root)
 await figma.setCurrentPageAsync(p)
 guard()
 const right=p.children.reduce((a,b)=>a.x+a.width>b.x+b.width?a:b)
 const x=Math.max(...p.children.map(n=>{const b=n.absoluteBoundingBox||n;return b.x+b.width}))+160
 const y=right.y
 const paints=arr=>(arr||[]).map(f=>({type:'SOLID',visible:f.isVisible!==false,
  color:{r:f.color.r,g:f.color.g,b:f.color.b},opacity:f.color.a==null?1:f.color.a}))
 function build(a,parent){
  const n=a.type==='SVG'?figma.createNodeFromSvg(a.svg):a.type==='TEXT'?figma.createText():
   a.type==='RECTANGLE'?figma.createRectangle():figma.createFrame()
  created.push(n)
  parent.appendChild(n)
  n.name=a.name
  if(a.type==='TEXT'){
   const r=a.runs[0]
   n.fontName=fontsUsed.get(r)
   n.fontSize=r.size
   if(r.line>0)n.lineHeight={unit:'PIXELS',value:r.line}
   n.characters=a.characters
   n.textAutoResize='NONE'
   n.textAlignHorizontal=a.textAlignHorizontal||'LEFT'
   n.textAlignVertical=a.textAlignVertical||'TOP'
   fit.push([a,n])
  }
  if(a.type==='SVG'){
   n.clipsContent=false
   if(Math.abs(n.width-a.width)>.1||Math.abs(n.height-a.height)>.1||!n.findAll(c=>c.type==='VECTOR').length)
    throw Error('SVG 尺寸或路径异常 '+a.id)
  }else{
   n.resize(a.width,a.height)
   n.fills=paints(a.fills)
   if(a.type==='TEXT'){
    for(const r of a.runs){
     const i=r.start,j=r.end
     if(a.runs.length>1){
      n.setRangeFontName(i,j,fontsUsed.get(r))
      n.setRangeFontSize(i,j,r.size)
      if(r.line>0)n.setRangeLineHeight(i,j,{unit:'PIXELS',value:r.line})
     }
     if(r.fills)n.setRangeFills(i,j,paints(r.fills))
     if(r.spacing)n.setRangeLetterSpacing(i,j,{unit:'PIXELS',value:r.spacing})
    }
   }
   if(a.type==='FRAME')n.clipsContent=!!a.clipsContent
   if(a.cornerRadius)n.cornerRadius=a.cornerRadius
  }
  if(a.effects?.length)n.effects=a.effects
  if(a.blendMode)n.blendMode=a.blendMode
  if(a.locked)n.locked=true
  n.visible=a.visible!==false
  if(a.opacity!=null)n.opacity=a.opacity
  n.relativeTransform=a.matrix
  if(parent===p){n.x=x;n.y=y}
  for(const child of a.children||[])build(child,n)
  return n
 }
 try{
  const board=build(root,p),adjustments=[]
  for(const [a,n] of fit){
   const result=await fitLine(a,n)
   if(result)adjustments.push({source:a.id,destination:n.id,result})
  }
  const review=adjustments.filter(x=>x.result==='review')
  return {id:board.id,review,count:created.length,texts:fit.length,vectors:board.findAll(n=>n.type==='VECTOR').length,replacements,adjustments}
 }catch(e){
  for(const n of created.reverse())if(!n.removed)n.remove()
  throw e
 }
}
function compile(pack,source,destination,name,ids){
 const u=new URL(source),v=new URL(destination)
 function field(url,k,re){
  const value=url.searchParams.get(k)
  check(url.searchParams.getAll(k).length===1&&re.test(value),'链接参数异常 '+k)
  return value
 }
 check(/^https:\/\/(www\.)?mastergo\.com$/.test(u.origin)&&/^https:\/\/(www\.)?figma\.com$/.test(v.origin),'请提供设计链接')
 field(u,'file',/^\d+$/)
 const key=/^\/design\/([a-zA-Z0-9]+)(?:\/|$)/.exec(v.pathname)?.[1]
 check(key&&name&&Array.isArray(ids)&&ids.length&&new Set(ids).size===ids.length&&ids.every(i=>/^\d+:\d+$/.test(i)),'需要目标页名和已有顶层 ID')
 const id=field(v,'node-id',/^\d+[-:]\d+$/).replace('-',':')
 const pageId=field(u,'page_id',/^\d+:\d+$/)
 if(!pack.version&&pack.type==='frame')pack=fromDesign(pack,pageId)
 const root=validate(pack,pageId,field(u,'layer_id',/^\d+:\d+$/))
 const plugin=fs.readFileSync(path.join(__dirname,'../assets/Bridge/Figma/code.js'),'utf8')
 const helpers=plugin.match(/const fonts=new Map\(\)[\s\S]*?(?=function gradientMatrix)/)?.[0]
 check(helpers&&helpers.includes('function fitLine'),'缺少文字适配器')
 const code=[helpers,decode.toString(),append.toString(),
  'return await append(decode('+JSON.stringify(encode(root))+'),'+JSON.stringify({id,key,name,ids})+')'].join('\n')
 check(code.length<=49000&&Buffer.byteLength(JSON.stringify({fileKey:key,code}))<=98000,'超过单次写入限制，请用 Bridge')
 return {fileKey:key,code}
}
module.exports={compile,encode,decode,fromDesign}
if(require.main===module){
 const [input,source,destination,name,list,output]=process.argv.slice(2)
 const job=compile(JSON.parse(fs.readFileSync(input,'utf8')),source,destination,name,list.split(','))
 fs.writeFileSync(output,JSON.stringify(job),{flag:'wx',mode:0o600})
 console.log(JSON.stringify({fileKey:job.fileKey,length:job.code.length,output}))
}
