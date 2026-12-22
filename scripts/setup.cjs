'use strict'
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm')
const {createHash}=require('node:crypto')
const root=path.resolve(__dirname,'../assets/Bridge')
const plugins=['MasterGo','Figma'].map(app=>{
 const dir=path.join(root,app), manifest=path.join(dir,'manifest.json')
 const read=file=>fs.readFileSync(path.join(dir,file),'utf8')
 const raw=read('manifest.json'), m=JSON.parse(raw)
 if(m.main!=='code.js'||m.ui!=='ui.html'||!m.name.endsWith(' V3'))throw Error(app+' 清单版本或入口异常')
 const code=read(m.main),ui=read(m.ui)
 new vm.Script(code)
 const script=ui.match(/<script>([\s\S]+?)<\/script>/)
 if(!script||!ui.includes('id="connect"')||!ui.includes('v:3,quality:4,'))throw Error(app+' 配对界面版本异常')
 new vm.Script(script[1])
 const release='0.5.0-beta'
 if(!code.includes("release:'"+release+"'")||!ui.includes('Bridge OSS '+release))throw Error(app+' 入口与面板版本不一致')
 const digest=createHash('sha256').update(raw).update(code).update(ui).digest('hex').slice(0,12)
 return {app,name:m.name,release,manifest,digest,resources:'ready',registration:'unchecked',
  menu:app==='MasterGo'?'拼图 → 开发插件 → 创建/添加插件 → manifest.json':'Plugins → Development → Import plugin from manifest',
  diagnostic:'node scripts/bridge.cjs doctor DIR'}
})
console.log(JSON.stringify(plugins,null,2))
