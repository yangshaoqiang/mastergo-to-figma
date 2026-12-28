'use strict'
// JSON stdin keeps links and document names out of process arguments.
const fs=require('node:fs')
const {spawnSync}=require('node:child_process')
const {compile}=require('./append.cjs')
const emit=value=>console.log(JSON.stringify(value))
try{
 const request=JSON.parse(fs.readFileSync(0,'utf8'))
 const {action,input,source,destination,pageName,ids,output}=request
 if(action==='prepare'){
  const pack=JSON.parse(fs.readFileSync(input,'utf8'))
  const job=compile(pack,source,destination,pageName,ids)
  fs.writeFileSync(output,JSON.stringify(job),{flag:'wx',mode:0o600})
  emit({status:'prepared',fileKey:job.fileKey,length:job.code.length,output})
 }else if(action==='compare'){
  if(typeof source!=='string'||typeof destination!=='string')throw Error('Expected two PNG file paths')
  const child=spawnSync(process.platform==='win32'?'python':'python3',
   [require('node:path').join(__dirname,'compare.py'),'--',source,destination],{encoding:'utf8',maxBuffer:8*1024*1024})
  if(child.error)throw child.error
  if(!child.stdout)throw Error('Comparison unavailable. Check Python and Pillow.')
  const result=JSON.parse(child.stdout)
  emit(result)
  process.exitCode=child.status??2
 }else throw Error('Expected action prepare or compare')
}catch(error){
 emit({status:'error',reason:error instanceof SyntaxError?'Invalid JSON':error.message})
 process.exitCode=2
}
