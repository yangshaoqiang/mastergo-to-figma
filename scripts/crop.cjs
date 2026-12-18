'use strict'
const fs=require('node:fs')
function check(ok,message){if(!ok)throw Error(message)}
function repair(pack,patches){
 check(pack.version==='mg-bridge-1'&&Array.isArray(patches)&&patches.length,'Expected a Bridge pack and a nonempty patch list')
 const nodes=new Map(),changed=new Set()
 function visit(n){
  nodes.set(n.id,nodes.has(n.id)?null:n)
  for(const child of n.children||[])visit(child)
 }
 for(const page of pack.pages)for(const n of page.nodes)visit(n)
 for(const {id,field='fills',run,index,key,imageTransform:m} of patches){
  const n=nodes.get(id)
  check(typeof id==='string'&&id&&n,'Missing or ambiguous source ID: '+id)
  check(['fills','strokes'].includes(field)&&Number.isSafeInteger(index)&&index>=0,'Invalid paint location')
  check(run===undefined||(field==='fills'&&Number.isSafeInteger(run)&&run>=0),'Invalid text run')
  const owner=run===undefined?n:n.runs?.[run]
  const paint=owner?.[field]?.[index]
  check(paint?.type==='IMAGE'&&paint.scaleMode==='CROP'&&paint.key===key&&typeof key==='string'&&
    Object.hasOwn(pack.images,key)&&typeof pack.images[key]==='string'&&pack.images[key].length,'Expected an embedded CROP image with matching key')
  check(!changed.has(paint),'Duplicate patch')
  check(Array.isArray(m)&&m.length===2&&m.every(r=>Array.isArray(r)&&r.length===3&&r.every(Number.isFinite)),'Invalid 2x3 matrix')
  const det=m[0][0]*m[1][1]-m[0][1]*m[1][0]
  check(Number.isFinite(det)&&Math.abs(det)>1e-12,'Singular crop')
  paint.imageTransform=m
  changed.add(paint)
 }
 return pack
}
if(require.main===module){
 const [input,patches,output]=process.argv.slice(2)
 check(output,'Usage: node scripts/crop.cjs input.json patches.json output.json')
 const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
 const result=repair(read(input),read(patches))
 fs.writeFileSync(output,JSON.stringify(result),{flag:'wx',mode:0o600})
}
module.exports=repair
