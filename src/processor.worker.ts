import {scan,matcher,parse,paths,readRow,type Query,type Range} from './data'
let file:File
self.onmessage=async({data})=>{
 try{
 if(data.file)file=data.file
 if(data.range){
 const row=await readRow(file,data.range as Range,data.page)
 self.postMessage({key:data.key,row})
 }else if(data.scan)await processFile(data.query)
 }catch{self.postMessage({failed:true,key:data.key})}
}

async function processFile(query?:Query){
 const match=query?matcher(query):null
 let n=0,errors=0,skipped=0,batch:number[]=[],last=0
 const fields=new Set<string>()
 const scores=new Map<string,{count:number,values:Set<string>}>()
 function sample(key:string,value:any){
 if(fields.size<400)fields.add(key)
 if(n>128||typeof value!=='string'||!value.trim()||!fields.has(key))return
 let s=scores.get(key)
 if(!s){s={count:0,values:new Set()};scores.set(key,s)}
 s.count++;s.values.add(value.slice(0,80))
 }
 function auto(){
 return [...scores].map(([key,s])=>({key,score:(s.count+s.values.size*3)*(/(id|timestamp|created_at)"\]$/i.test(key)?.05:1)})).sort((a,b)=>b.score-a.score).slice(0,2).map(x=>x.key)
 }
 await scan(file,(start,end,raw)=>{
 n++
 if(raw===null)skipped++
 if(match){
 if(raw!==null){
 const hit=match(raw)
 if(hit)batch.push(n,start,end,...hit)
 }
 }else{
 batch.push(end)
 if(raw===null)return
 const row=parse(raw)
 if(row.error)errors++
 else if(n<=128||n%500===0)paths(row.value,sample)
 }
 },processed=>{
 if(processed===file.size||last===0||batch.length>250000||performance.now()-last>80){
 last=performance.now()
 const rows=new Uint32Array(batch)
 self.postMessage({rows,errors,skipped,processed,done:processed===file.size,fields:Array.from(fields),auto:auto()},{transfer:[rows.buffer]})
 batch=[]
 }
 })
}
