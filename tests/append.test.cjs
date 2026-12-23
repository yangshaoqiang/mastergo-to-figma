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
