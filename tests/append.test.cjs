const test=require('node:test')
const assert=require('node:assert/strict')
const {compile,encode,decode}=require('../scripts/append.cjs')
const source='https://mastergo.com/goto/sample?file=100&page_id=1:002&layer_id=2:003'
const target='https://www.figma.com/design/demo/?node-id=4-5'
function fixture(){
 const base={matrix:[[1,0,0],[0,1,0]],width:40,height:40}
 const characters='示例标题-1234567890（1x）'
 const label={...base,id:'3:1',name:'label',width:340,type:'TEXT',characters,
  runs:[{start:0,end:characters.length,size:30,line:40,font:{family:'missing',style:'Regular'}}]}
 const icon={...base,id:'3:2',name:'icon',type:'SVG',svg:'<svg width="40" height="40"><path d="M0 0L3.123456789 4Z"/></svg>'}
 const root={...base,id:'2:003',type:'FRAME',name:'example',children:[label,icon]}
 return {version:'mg-bridge-1',count:3,pages:[{id:'1:002',nodes:[root]}]}
}
const job=p=>compile(p,source,target,'demo',['1:1'])
function mock(){
 const page={id:'4:5',type:'PAGE',name:'demo',loadAsync:async()=>{},children:[{id:'1:1',x:90,y:10,width:60}],appendChild(n){this.children.push(n);n.parent=this}}
 function node(){
  return {id:'new',children:[],appendChild:page.appendChild,resize(w,h){this.w=w;this.height=h},
   remove(){this.parent.children.splice(this.parent.children.indexOf(this),1)},findAll(){return [{}]},
   get width(){return this.textAutoResize==='WIDTH_AND_HEIGHT'?367+(this.characters.length-1)*this.letterSpacing.value:this.w},
   getRangeAllFontNames(){return [this.fontName]},letterSpacing:{value:0,unit:'PIXELS'}}
 }
 return {page,fileKey:'demo',getNodeByIdAsync:async()=>page,setCurrentPageAsync:async()=>{},
  loadFontAsync:async f=>{if(f.family==='missing')throw Error('missing')},
  createFrame:node,createText:node,createNodeFromSvg(svg){const n=node();n.resize(40,40);n.svg=svg;return n}}
}
const run=(f,p=fixture())=>new Function('figma','return (async()=>{'+job(p).code+'})()')(f)
test('lossless payload and UTF-16 length cap',()=>{
 const p=fixture(),icon=p.pages[0].nodes[0].children[1]
 icon.svg=icon.svg.replace('Z','L3.123456789 4'.repeat(5000)+'Z')
 p.name='测试 🌟 \u2028'
 assert.deepEqual(decode(encode(p)),p)
 assert.ok(job(p).code.length<=49000)
 icon.svg=icon.svg.replace('Z',Array.from({length:40000},(_,i)=>'L'+i+' 0').join('')+'Z')
 assert.throws(()=>job(p),/限制/)
})
test('check source scope and reject unsupported artwork',()=>{
 for(const patch of [{type:'IMAGE'},{svg:'<svg><image/></svg>'},{cornerRadius:[1,2,3,4]},{isMask:true},{blendMode:"SCREEN"},{effects:[{}]},{strokes:[{}]}]){
  const p=fixture()
  Object.assign(p.pages[0].nodes[0].children[1],patch)
  assert.throws(()=>job(p),/Bridge/)
 }
 assert.throws(()=>compile(fixture(),source.replace('002','2'),target,'demo',['1:1']),/不匹配/)
})
test('append once, preserve font size on 367 to 340 px fit, check paths',async()=>{
 const f=mock(),result=await run(f)
 assert.equal(result.adjustments[0].result,'spacing')
 assert.equal(result.replacements[0].face.family,'Noto Sans SC')
 const board=f.page.children[1]
 assert.equal(board.x,310)
 assert.equal(board.children[0].fontSize,30)
 assert.match(board.children[1].svg,/3\.123456789/)
 await assert.rejects(run(f),/回读/)
 assert.equal(f.page.children.length,2)
})
test('abort on stale destination, remove only newly created nodes on SVG failure',async()=>{
 const f=mock(),prior=f.page.children[0]
 f.page.name='changed'
 await assert.rejects(run(f),/目标/)
 f.page.name='demo'
 f.createNodeFromSvg=()=>{throw Error('bad vector')}
 await assert.rejects(run(f),/bad vector/)
 assert.deepEqual(f.page.children,[prior])
 f.setCurrentPageAsync=async()=>{f.page.children.push({id:'2:2'})}
 await assert.rejects(run(f),/回读/)
 assert.equal(f.page.children.length,2)
})
test('raw design JSON preserves vector precision and rejects unsupported CSS',async()=>{
 const frame=(id,children,style=[])=>({id,name:id,type:'frame',bound:{x:1,y:2,width:40,height:40},tag:'div',attr:{style},children})
 const svg=fixture().pages[0].nodes[0].children[1].svg
 const raw=frame('2:003',[frame('3:2',[{type:'svg',id:'3:2',text:svg}])])
 const f=mock()
 await run(f,raw)
 assert.equal(f.page.children[1].children[0].svg,svg)
 raw.attr.style.push('transform: rotate(45deg)')
 assert.throws(()=>job(raw),/导出格式/)
})

const rawNode=(id,children=[],style=[],width=100,height=30)=>({
 id,name:id,type:'frame',tag:'div',bound:{x:5,y:6,width,height},children,attr:{style}
})
test('nested measured flex, rich paragraph, shadow and dividers stay editable',async()=>{
 const para=rawNode('3:1',[{type:'characters',text:'A🌟'},{tag:'span',attr:{style:['color: #FF0000','font-size: 18px']},children:[{type:'characters',text:'12'}]}],
  ['font-family: missing','font-size: 16px','line-height: 24px','color: #000000'],400)
 para.tag='p'
 const bar=rawNode('3:2',[],['border-style: solid','border-color: #010101','border-bottom-width: 2px'],100,0)
 const raw=rawNode('2:003',[rawNode('3:3',[para,bar],['display: flex','gap: 4px','border-radius: 5px','box-shadow: 0px -2px 5px 0px rgba(9,40,71,0.08)'])])
 const f=mock(),ranges=[]
 f.createRectangle=f.createFrame
 f.createText=()=>({...f.createFrame(),width:80,setRangeFontName(){},setRangeFontSize(){},setRangeLineHeight(){},setRangeFills(...a){ranges.push(a)}})
 const result=await run(f,raw)
 assert.equal(result.texts,1)
 assert.equal(result.replacements[1].face.family,'Roboto')
 assert.deepEqual(ranges.map(r=>r.slice(0,2)),[[0,3],[3,5]])
 assert.equal(ranges[1][2][0].color.r,1)
 const card=f.page.children[1].children[0]
 assert.equal(card.cornerRadius,5)
 assert.equal(card.effects[0].offset.y,-2)
 assert.equal(card.children[1].height,2)
 assert.equal(card.children[1].relativeTransform[1][2],5)
})
test('restore padded SVG viewport on a vertical hairline and accept direct SVG children',()=>{
 const {fromDesign}=require('../scripts/append.cjs')
 const line=rawNode('3:1',[{type:'svg',id:'3:1',text:'<svg width="0" height="30" viewBox="0 0 2 32"><path d="M0 1L2 31Z"/></svg>'}],[],0,30)
 const icon={...rawNode('3:2',[],[],40,40),type:'svg',text:fixture().pages[0].nodes[0].children[1].svg}
 const raw=rawNode('2:003',[line,icon])
 const [a,b]=fromDesign(raw,'1:002').pages[0].nodes[0].children
 assert.deepEqual([a.width,a.height,a.matrix[0][2],a.matrix[1][2]],[2,32,4,5])
 assert.match(a.svg,/width="2" height="32"/)
 assert.equal(b.svg,icon.text)
 job(raw)
 icon.text='<svg width="40"><path d="M0 2"/><image href="bad"/></svg>'
 assert.throws(()=>job(raw),/Bridge/)
})
test('reject discontinuous text ranges and missing image resources',()=>{
 const p=fixture()
 p.pages[0].nodes[0].children[0].runs[0].start=1
 assert.throws(()=>job(p),/Bridge/)
 assert.throws(()=>job(rawNode('2:003',[{...rawNode('3:1'),type:'img'}])),/导出格式/)
})
test('private full-board rehearsal in memory', {skip:!process.env.MG_TEST_BOARD},async()=>{
 const input=JSON.parse(require('node:fs').readFileSync(process.env.MG_TEST_BOARD,'utf8'))
 const f=mock()
 f.createRectangle=f.createFrame
 f.createText=()=>({...f.createFrame(),width:20,setRangeFills(){},setRangeLetterSpacing(){}})
 f.createNodeFromSvg=svg=>{
  const n=f.createFrame()
  n.resize(...['width','height'].map(k=>Number(new RegExp(' '+k+'="([0-9.]+)"').exec(svg)[1])))
  return n
 }
 const task=compile(input,source.replace('2:003',input.id),target,'demo',['1:1'])
 const result=await new Function('figma','return (async()=>{'+task.code+'})()')(f)
 const count=n=>1+n.children.reduce((acc,c)=>acc+count(c),0)
 assert.equal(result.count,count(f.page.children[1]))
 assert.equal(f.page.children.length,2)
 console.log({layers:result.count,texts:result.texts,bytes:Buffer.byteLength(task.code)})
})
test('agent JSON CLI creates a private request once and never overwrites it',()=>{
 const fs=require('node:fs'),path=require('node:path')
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'append-'))
 try{
  const input=path.join(dir,'input.json'),output=path.join(dir,'request.json')
  fs.writeFileSync(input,JSON.stringify(fixture()))
  const request={action:'prepare',source,destination:target,pageName:'demo',ids:['1:1'],input,output}
  const execute=()=>require('node:child_process').spawnSync(process.execPath,[require.resolve('../scripts/migrate.cjs')],{input:JSON.stringify(request),encoding:'utf8'})
  const first=execute()
  assert.equal(JSON.parse(first.stdout).status,'prepared')
  assert.equal(first.status,0)
  assert.equal(JSON.parse(fs.readFileSync(output)).fileKey,'demo')
  if(process.platform!=='win32')assert.equal(fs.statSync(output).mode&0o077,0)
  assert.equal(execute().status,2)
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})
