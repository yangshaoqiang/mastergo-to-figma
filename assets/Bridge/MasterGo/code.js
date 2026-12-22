mg.showUI(__html__,{width:400,height:420})

let busy=false
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function encode(bytes){
 let out=''
 for(let i=0;i<bytes.length;i+=3){
  const v=(bytes[i]<<16)|(bytes[i+1]<<8)|bytes[i+2]
  out+=alphabet[v>>18]+alphabet[(v>>12)&63]+(i+1<bytes.length?alphabet[(v>>6)&63]:'=')+(i+2<bytes.length?alphabet[v&63]:'=')
 }
 return out
}
mg.ui.onmessage=async event=>{
 const m=event.pluginMessage||event
 const send=data=>mg.ui.postMessage({...data,nonce:m.nonce})
 if(m.inspect){try{send({identity:true,release:'0.6.0-beta',doc:String(mg.documentId),ids:mg.document.children.map(p=>p.id)})}catch(err){send({error:String(err)})};return}
 if(m.expected&&String(mg.documentId)!==m.expected){send({error:'源文件变化'});return}
 if(!m.scope){send({status:'消息字段 '+Object.keys(m).join(',')});return};if(busy)return
 busy=true
 try{
 const doc=mg.document
 const pages=m.scope==='all'?doc.children:m.scope==='id'?doc.children.filter(p=>p.id===m.pageId):[doc.currentPage]
 if(m.scope==='id'&&(!m.pageId||pages.length!==1))throw Error('当前文件未找到指定页面，请核对页面 ID 或在源页面使用当前页面导出')
 if(m.scope==='id'&&m.limit){
  const page=pages[0]
  if(doc.currentPage.id!==page.id)doc.currentPage=page
  if(!m.tick||doc.currentPage.id!==page.id||!page.children.length||m.last!==page.children.length){
   if((m.tick||0)<12){send({waitPage:true,last:page.children.length});return}
   if(doc.currentPage.id!==page.id||m.last!==page.children.length)throw Error('页面未加载完成')
  }
 }
 const pack={version:'mg-bridge-1',name:doc.name,pages:[],images:{},issues:[],count:0}
 const assets=new Map()
 async function paints(items){
  if(!Array.isArray(items))return []
  const result=[]
  for(const p of items){
   if(p.type==='REFERENCE')throw Error('引用填充')
   if(p.type!=='IMAGE'){result.push(p);continue}
   if(!assets.has(p.imageRef)){
    send({status:'读取第 '+pack.count+' 层图片 '+assets.size});const bytes=await mg.getImageByHref(p.imageRef).getBytesAsync()
    const key='i'+assets.size
    if(m.limit&&bytes.length>196608){
     for(let i=0;i<bytes.length;i+=196608)send({piece:encode(bytes.slice(i,i+196608)),key,at:i})
     pack.images[key]=bytes.length
    }else pack.images[key]=encode(bytes)
    assets.set(p.imageRef,key)
   }
   const image={type:'IMAGE',key:assets.get(p.imageRef),scaleMode:p.scaleMode,isVisible:p.isVisible,alpha:p.alpha,blendMode:p.blendMode}
   // The same asset may have different crops in different paints.
   if(p.scaleMode==='CROP'&&Array.isArray(p.imageTransform))image.imageTransform=p.imageTransform
   result.push(image)
  }
  return result
 }
 async function read(n,root){
  if(++pack.count%100===0)send({status:'已处理 '+pack.count+' 个图层'})
  const a={id:n.id,name:n.name,type:n.type,width:n.width,height:n.height,matrix:root?n.absoluteTransform:n.relativeTransform,visible:n.isVisible,locked:n.isLocked,opacity:n.opacity}
  if(n.isMask){a.isMask=true;a.isMaskOutline=!!n.isMaskOutline;a.isMaskVisible=!!n.isMaskVisible}
 if(n.effects&&n.effects.length)a.effects=n.effects
 const warn=s=>pack.issues.push(n.name+' ['+n.id+'] '+s)
  try{
   if(!['FRAME','GROUP','SECTION','SLICE','BOOLEAN_OPERATION','INTELLIGENT_CONTAINER','COMPONENT','COMPONENT_SET','INSTANCE','RECTANGLE','ELLIPSE','TEXT'].includes(n.type))throw Error(n.type)
   if(n.type==='BOOLEAN_OPERATION')a.booleanOperation=n.booleanOperation


   if(n.type==='INSTANCE')a.source=n.mainComponent&&n.mainComponent.id
   for(const k of 'clipsContent cornerRadius strokeWeight strokeAlign flexMode itemSpacing mainAxisAlignItems crossAxisAlignItems paddingTop paddingRight paddingBottom paddingLeft characters textAlignHorizontal textAlignVertical'.split(' ')){
    const v=n[k];if(['boolean','number','string'].includes(typeof v))a[k]=v
   }
   a.fills=await paints(n.fills);a.strokes=await paints(n.strokes)
   if(n.type==='TEXT'){
    a.runs=[]
    for(const r of n.textStyles)a.runs.push({start:r.start,end:r.end,font:r.textStyle.fontName,size:r.textStyle.fontSize,line:r.textStyle.lineHeightByPx,fills:await paints(r.fills)})
   }
   if(n.children){a.children=[];for(const c of n.children)a.children.push(await read(c,false))}
  }catch(e){
   if(['PEN','VECTOR','LINE','POLYGON','STAR','CONNECTOR'].includes(n.type)){
    try{
     if(n.type==='CONNECTOR'&&n.text&&n.text.characters)throw Error('含文字的连线需要拆分')
     if(n.type==='PEN'||n.type==='VECTOR'){
      const paths=n.penPaths
      const list=Array.isArray(paths)?paths:[paths]
      if(list.length&&list.every(x=>x&&typeof x.data==='string'&&x.data.trim())){
       a.paths=list.map(x=>({windingRule:/even/i.test(x.windingRule)?'EVENODD':'NONZERO',data:x.data}))
       a.type='VECTOR';a.fills=await paints(n.fills);a.strokes=await paints(n.strokes)
       for(const k of ['strokeWeight','strokeAlign'])if(['number','string'].includes(typeof n[k]))a[k]=n[k]
       if(['NONE','ROUND','SQUARE'].includes(n.strokeCap))a.strokeCap=n.strokeCap
       return a
      }
     }
     if(n.type==='PEN'&&n.penNetwork&&['nodes','paths','regions','ctrlNodes'].every(k=>n.penNetwork[k].length===0)){
      throw Error('源矢量无锚点，请修复后重导')
     }
     if(Array.isArray(n.fills)&&n.fills.some(x=>x.type==='IMAGE'))throw Error('矢量含图片填充')
     const raw=await n.exportAsync({format:'SVG'})
     let svg=raw
     if(typeof raw!=='string'){
      let encoded=''
      for(const byte of raw)encoded+='%'+('0'+byte.toString(16)).slice(-2)
      svg=decodeURIComponent(encoded)
     }
     if(!/<svg[\s>]/i.test(svg))throw Error('无 SVG 内容')
     if(/<(?:[\w-]+:)?(?:image|feImage|foreignObject|text)\b|data:image/i.test(svg))throw Error('SVG 内含图片或文字')
     if(n.type==='CONNECTOR')warn('连线可编辑，端点未绑定')
     if(!/<(?:rect|circle|polygon|ellipse|line|polyline)\b|<path\b[^>]*\sd=["']\s*[Mm][^"']*\d/i.test(svg))throw Error('未导出有效路径，请检查源矢量')
     a.type='SVG';a.svg=svg;a.opacity=1;delete a.children
     return a
    }catch(err){e=err}
   }
   throw Error(n.name+' ['+n.id+'] '+e)
  }
  return a
 }
 for(const p of pages){
  let nodes=m.scope==='selection'?p.selection:p.children
  if(m.layerId!=null){
   if(m.scope!=='id'||!/^\d+:\d+$/.test(m.layerId))throw Error('无效图层 ID')
   const stack=Array.from(p.children)
   nodes=[]
   while(stack.length){
    const n=stack.pop()
    if(n.id===m.layerId)nodes.push(n)
    else if(n.children)for(const child of n.children)stack.push(child)
   }
   if(nodes.length!==1)throw Error('指定页面未唯一匹配图层，请确认页面已加载')
  }
  if(!nodes.length&&m.scope==='selection')throw Error('请先选中画板')
  const page={name:p.name,id:p.id,nodes:[]}
  if(m.limit)page.order=nodes.map(n=>n.id)
  for(const n of (m.limit?nodes.slice(m.offset,m.offset+m.limit):nodes))page.nodes.push(await read(n,true))
  if(m.limit&&page.nodes.length){
   // One bounded preview per batch. It never becomes a design layer.
   const roots=nodes.slice(m.offset,m.offset+m.limit)
   const candidates=roots.filter(n=>n.isVisible!==false&&n.width>0&&n.height>0&&n.type!=='SLICE')
   const frames=candidates.filter(n=>n.type==='FRAME')
   const sample=(frames.length?frames:candidates).sort((a,b)=>b.width*b.height-a.width*a.height)[0]
   if(sample){
    const scale=Math.min(1,512/Math.max(sample.width,sample.height))
    const bytes=await sample.exportAsync({format:'PNG',useAbsoluteBounds:true,constraint:{type:'SCALE',value:scale}})
    if(!bytes.length||bytes.length>4194304)throw Error('源预览缺失或过大')
    page.preview={index:roots.indexOf(sample),scale,png:encode(bytes)}
   }
  }
  if(!nodes.length)pack.issues.push(p.name+' 为空，请确认页面已加载')
  pack.pages.push(page)
 }
 send({pack})
 }catch(e){send({error:String(e)})}finally{busy=false}
}
