export const LIMIT=2*1024*1024
export const PAGE=64*1024
export type Path=(string|number)[]
export type Query={text:string;path:string;regex:boolean;exact:boolean}
export const empty:Query={text:'',path:'',regex:false,exact:false}
export function pathLabel(p:Path){return p.map((s,i)=>typeof s==='number'?'['+s+']':/^[\p{L}_$][\p{L}\d_$]*$/u.test(s)?(i?'.':'')+s:'['+JSON.stringify(s)+']').join('')}
export function valueAt(obj:any,p:Path){
 for(const k of p){
 if(obj===null||typeof obj!=='object'||Array.isArray(obj)!==(typeof k==='number')||!Object.hasOwn(obj,k))return
 obj=obj[k]
 }
 return obj
}
export function paths(value:any,add:(key:string,val:any)=>void,base:Path=[],budget={left:128}){
 if(!value||typeof value!=='object'||base.length>=8)return
 for(const key in value){
 if(--budget.left<0)break
 if(!Object.hasOwn(value,key)||key.length>256)continue
 const p=[...base,Array.isArray(value)?+key:key]
 add(JSON.stringify(p),value[key])
 paths(value[key],add,p,budget)
 }
}
export function parse(raw:string){
 try{return {value:JSON.parse(raw)}}catch(e){return {error:String(e)}}
}
export function matcher(q:Query){
 const re=new RegExp(q.regex?q.text:q.text.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&'),q.exact?'u':'iu')
 const path=q.path?JSON.parse(q.path):null
 return (raw:string)=>{
 const target=path?valueAt(parse(raw).value,path):raw
 if(target===undefined)return
 const s=typeof target==='string'?target:JSON.stringify(target)
 const hit=re.exec(s)
 if(hit)return [hit.index,hit[0].length]
 }
}
// Bound memory even when a single physical line exceeds the parser budget.
export async function scan(blob:Blob,line:(start:number,end:number,raw:string|null)=>void,progress:(end:number)=>void,size=1024*1024){
 const decoder=new TextDecoder('utf-8',{ignoreBOM:true})
 let start=0,carry=new Uint8Array(0)
 for(let offset=0;offset<blob.size;offset+=size){
 const bytes=new Uint8Array(await blob.slice(offset,offset+size).arrayBuffer())
 let pos=0
 while(pos<bytes.length){
 const lf=bytes.indexOf(10,pos)
 const more=lf<0&&offset+bytes.length<blob.size
 const end=lf<0?bytes.length:lf
 let raw=null
 if(offset+end-start<=LIMIT){
 let part=bytes.subarray(pos,end)
 if(carry.length){
 const merged=new Uint8Array(carry.length+part.length)
 merged.set(carry);merged.set(part,carry.length);part=merged
 }
 if(more){carry=part.slice();break}
 raw=decoder.decode(part)
 if(!start&&raw.startsWith('\uFEFF'))raw=raw.slice(1)
 if(lf>=0&&raw.endsWith('\r'))raw=raw.slice(0,-1)
 }
 if(carry.length)carry=new Uint8Array(0)
 if(more)break
 line(start,offset+end,raw)
 pos=end+1;start=offset+pos
 }
 progress(offset+bytes.length)
 }
}
export type Range={n:number,start:number,end:number,hit?:number,len?:number}
export type Row={raw:string,value?:any,error?:string,pages:number}
export async function readRow(file:File,{start,end}:Range,page:number):Promise<Row>{
 const large=end-start>LIMIT
 const from=start+page*PAGE,to=large?Math.min(end,from+PAGE):end
 const decoder=new TextDecoder('utf-8',{ignoreBOM:from!==0})
 const buf=new Uint8Array(await file.slice(from,Math.min(end,to+3)).arrayBuffer())
 // Assign each UTF-8 code point to the page containing its first byte.
 let i=0,j=to-from
 while((buf[i]&192)===128)i++
 while((buf[j]&192)===128)j++
 let raw=decoder.decode(buf.subarray(i,j))
 if(to===end&&end<file.size&&raw.endsWith('\r'))raw=raw.slice(0,-1)
 return large?{raw,pages:Math.ceil((end-start)/PAGE)}:{raw,pages:1,...parse(raw)}
}
