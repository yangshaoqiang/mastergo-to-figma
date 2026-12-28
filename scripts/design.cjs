'use strict'
// MasterGo supplies measured bounds, including the result of flex layout.
function fromDesign(data,pageId){
 let count=0
 function convert(a){
  const requireValue=ok=>{if(!ok)throw Error('不支持的导出格式 '+a.id)}
  requireValue(['frame','svg'].includes(a.type)&&!a.isSkip&&!a.isVirtual&&a.bound)
  const {x,y,width,height}=a.bound
  count++
  const n={id:a.id,name:a.name,width,height,matrix:[[1,0,x],[0,1,y]],fills:[]}
  function css(node){
   const style=Object.fromEntries((node.attr?.style||[]).map(s=>{
    const i=s.indexOf(':')
    requireValue(i>0)
    return [s.slice(0,i),s.slice(i+1).trim()]
   }))
   requireValue(Object.keys(style).every(k=>/^(width|height|background|overflow|position|left|top|right|bottom|z-index|color|font-size|font-family|font-weight|line-height|text-align|letter-spacing|display|flex|flex-direction|align-items|justify-content|gap|padding-(top|left|bottom|right)|border-radius|border-style|border-color|border-(top|left|bottom|right)-width|opacity|box-shadow)$/.test(k)))
   requireValue((!style.position||['absolute','relative'].includes(style.position))&&(!style.display||style.display==='flex')&&(!style.overflow||style.overflow==='hidden'))
   return style
  }
  function pixels(v){
   requireValue(/^-?\d+(\.\d+)?px$/.test(v))
   return parseFloat(v)
  }
  function color(s){
   const rgba=/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/.exec(s)
   requireValue(rgba||/^#[a-f0-9]{6}$/i.test(s))
   const [r,g,b,alpha=1]=rgba?rgba.slice(1).map(Number):s.slice(1).match(/../g).map(v=>parseInt(v,16))
   requireValue([r,g,b].every(v=>v<=255)&&alpha>=0&&alpha<=1)
   return {r:r/255,g:g/255,b:b/255,a:alpha}
  }
  const solid=s=>[{type:'SOLID',color:color(s)}]
  const style=css(a)
  if(style.opacity!=null)n.opacity=Number(style.opacity)
  if(style.background)n.fills=solid(style.background)
  if(style['border-radius'])n.cornerRadius=pixels(style['border-radius'])
  if(style['box-shadow']){
   const m=/^(\S+) (\S+) (\S+) (\S+) (.+)$/.exec(style['box-shadow'])
   requireValue(m)
   n.effects=[{type:'DROP_SHADOW',offset:{x:pixels(m[1]),y:pixels(m[2])},radius:pixels(m[3]),spread:pixels(m[4]),color:color(m[5]),visible:true,blendMode:'NORMAL'}]
  }
  if(Object.keys(style).some(k=>k.startsWith('border-')&&k!=='border-radius')){
   const sides=['top','right','bottom','left'].map(k=>pixels(style['border-'+k+'-width']||'0px'))
   requireValue(style['border-style']==='solid'&&!a.children?.length&&sides.filter(v=>v!==0).length===1)
   const weight=sides.find(v=>v>0)
   requireValue(weight&&((height===0&&(sides[0]||sides[2]))||(width===0&&(sides[1]||sides[3]))))
   if(height===0){n.height=weight;n.matrix[1][2]-=weight/2}
   else{n.width=weight;n.matrix[0][2]-=weight/2}
   return {...n,type:'RECTANGLE',fills:solid(style['border-color'])}
  }
  const child=a.children?.[0]
  if(a.type==='svg'||(child?.type==='svg'&&!child.bound)){
   requireValue(a.type==='svg'||(a.children.length===1&&child.id===a.id))
   requireValue(!style.background&&!n.cornerRadius)
   let svg=a.type==='svg'?a.text:child.text
   if(/^<svg\s[^>]*>\s*<\/svg>$/.test(svg))return {...n,type:'RECTANGLE'}
   // Padded viewBoxes hold the full outlined path of hairline dividers.
   if(width<1||height<1){
    const box=/^<svg\s[^>]*\bviewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
    requireValue(box)
    for(const [i,key] of ['width','height'].entries()){
     const size=Number(box[i+1])
     requireValue(size>=n[key]&&size-n[key]<=16)
     n.matrix[i][2]-=(size-n[key])/2
     n[key]=size
    }
    svg=svg.replace(/^<svg[^>]*>/,tag=>tag.replace(/\s(width|height)="[^"]*"/g,(_,k)=>' '+k+'="'+n[k]+'"'))
   }
   return {...n,type:'SVG',svg}
  }
  requireValue(a.type==='frame'&&Array.isArray(a.children)&&['div','span','p'].includes(a.tag))
  if(a.tag!=='div'){
   requireValue(!style.background&&['left','center','right'].includes(style['text-align']||'left'))
   const runs=[]
   let characters=''
   function collect(nodes,s){
    for(const node of nodes){
     if(node.type==='characters'){
      requireValue(typeof node.text==='string')
      if(!node.text)continue
      const weight=Number(s['font-weight']||400)
      requireValue(weight>=300&&weight<=700)
      const font={family:s['font-family'],style:weight>=650?'Bold':weight>=550?'SemiBold':weight>=450?'Medium':'Regular'}
      const start=characters.length
      characters+=node.text
      runs.push({start,end:characters.length,font,size:pixels(s['font-size']),line:pixels(s['line-height']),spacing:pixels(s['letter-spacing']||'0px'),fills:solid(s.color)})
     }else{
      requireValue(node.tag==='span'&&!node.isSkip&&!node.isVirtual)
      const inline=css(node)
      requireValue(Object.keys(inline).every(k=>['color','font-size','font-weight','font-family','line-height','letter-spacing'].includes(k)))
      collect(node.children,{...s,...inline})
     }
    }
   }
   collect(a.children,style)
   requireValue(runs.length)
   return {...n,type:'TEXT',characters,runs,fills:runs[0].fills,textAlignVertical:'CENTER',textAlignHorizontal:(style['text-align']||'left').toUpperCase()}
  }
  return !child&&a!==data?{...n,type:'RECTANGLE'}:{...n,type:'FRAME',clipsContent:style.overflow==='hidden',children:a.children.map(convert)}
 }
 return {version:'mg-bridge-1',pages:[{id:pageId,nodes:[convert(data)]}],count}
}
module.exports={fromDesign}
