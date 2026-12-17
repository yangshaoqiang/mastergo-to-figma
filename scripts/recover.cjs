// Offline repair of explicitly paired subtrees. Never overwrite either input.
const fs=require('node:fs')
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.01
function find(pack,id){
 const hits=[]
 function visit(n){
  if(n.id===id)hits.push(n)
  for(const c of n.children||[])visit(c)
 }
 for(const page of pack.pages)page.nodes.forEach(visit)
 if(!id||hits.length!==1)throw Error('Missing or ambiguous ID '+id)
 return hits[0]
}
function recover(pack,reference,pairs){
 if(pack.version!=='mg-bridge-1'||reference.version!==pack.version||!pack.name||pack.name!==reference.name||!pairs.length)throw Error('Check project and pairs')
 const seen=new Set(),updates=[]
 function compare(a,b,root,boolean){
  const kids=a.children||[],other=b.children||[]
  const vector=a.type==='SVG'&&b.type==='VECTOR'
  const matrix=m=>Array.isArray(m)&&m.length===2&&m.every(row=>Array.isArray(row)&&row.length===3&&row.every(Number.isFinite))
  if(seen.has(a)||a.name!==b.name||(!vector&&a.type!==b.type)||a.visible!==b.visible||
     a.booleanOperation!==b.booleanOperation||kids.length!==other.length||!close(a.width,b.width)||!close(a.height,b.height)||
     !matrix(a.matrix)||!matrix(b.matrix)||!a.matrix.every((row,i)=>row.every((v,j)=>(root&&j===2)||close(v,b.matrix[i][j]))))
   throw Error('Incompatible or overlapping layers '+a.id+' / '+b.id)
  seen.add(a)
  if(vector){
   const svg=a.svg||''
   const empty=/<svg\b[^>]*>\s*<\/svg>/.test(svg)
   const paths=svg.match(/<path\b[^>]*\sd="[^"]+"/g)||[]
   const repeated=paths.length>1&&new Set(paths.map(tag=>tag.split(' d="').pop())).size===1&&b.paths?.length===1
   const filter=/<filter\b/i.test(svg)
   if(root||b.isMask||empty||repeated||(boolean&&/transform="matrix\(/.test(svg))){
    if((filter&&(!root||!b.effects?.some(e=>e.isVisible!==false)))||kids.length||b.emptyNetwork||!b.paths?.length||b.paths.some(p=>!/^M\s*[-.\d]/i.test(p.data))||
       [...b.fills||[],...b.strokes||[]].some(p=>p.type==='IMAGE')||/<(?:image|foreignObject|text)\b/i.test(svg))
     throw Error('Unsafe vector '+b.id)
    updates.push([a,b])
   }
  }
  kids.forEach((c,i)=>compare(c,other[i],false,boolean||a.type==='BOOLEAN_OPERATION'))
 }
 for(const pair of pairs){
  const ids=pair.split('=')
  if(ids.length!==2)throw Error('Expected oldId=nativeId')
  compare(find(pack,ids[0]),find(reference,ids[1]),true,false)
 }
 if(!updates.length)throw Error('No eligible vectors')
 for(const [a,b] of updates){
  delete a.svg
  a.type='VECTOR'
  for(const k of ['paths','fills','strokes','effects','strokeWeight','strokeAlign','strokeCap','opacity','isMask']){
   if(b[k]!=null)a[k]=b[k]
   else delete a[k]
  }
 }
 return updates.map(([a,b])=>({target:a.id,source:b.id,mask:!!b.isMask}))
}
module.exports=recover
if(require.main===module){
 const [input,ref,out,...pairs]=process.argv.slice(2)
 const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
 const pack=read(input),report=recover(pack,read(ref),pairs)
 fs.writeFileSync(out,JSON.stringify(pack),{flag:'wx',mode:0o600})
 console.log(JSON.stringify({count:report.length,report}))
}
