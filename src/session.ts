import Processor from './processor.worker?worker&inline'
import {useState,useEffect} from 'react'
import {matcher,type Query,type Row,type Range} from './data'
type Batch={offset:number,rows:Uint32Array}
export class Index{
 chunks:Batch[]=[]
 count=0
 progress=0
 errors=0
 skipped=0
 done=false
 fields:string[]=[]
 auto:string[]=[]
 issue=''
 filtered=false
 add(data:any,size:number){
 if(data.rows.length){
 this.chunks.push({offset:this.count,rows:data.rows})
 this.count+=data.rows.length/(this.filtered?5:1)
 }
 this.errors=data.errors;this.skipped=data.skipped;this.done=data.done
 this.progress=Math.floor(data.processed/size*100)
 this.fields=data.fields
 if(!this.auto.length)this.auto=data.auto
 }
 at(i:number):Range{
 const chunk=this.chunks[this.chunkIndex(i)]
 const j=i-chunk.offset,r=chunk.rows
 if(this.filtered)return {n:r[5*j],start:r[5*j+1],end:r[5*j+2],hit:r[5*j+3],len:r[5*j+4]}
 const start=i===0?0:(j?r[j-1]:this.chunks[this.chunkIndex(i-1)].rows.at(-1)!)+1
 return {n:i+1,start,end:r[j]}
 }
 chunkIndex(i:number){
 let l=0,h=this.chunks.length
 while(l+1<h){const m=(l+h)>>1;if(this.chunks[m].offset<=i)l=m;else h=m}
 return l
 }
 find(n:number){
 if(!this.filtered)return n<=this.count&&n>=1?n-1:-1
 let l=0,h=this.count-1
 while(l<=h){const m=(l+h)>>1,k=this.at(m).n;if(k===n)return m;if(k<n)l=m+1;else h=m-1}
 return -1
 }
}
export function useScan(file:File,query?:Query){
 const [state,set]=useState<{query?:Query,index:Index}>()
 useEffect(()=>{
 const index=new Index()
 index.filtered=!!query
 const refresh=()=>set({index,query})
 refresh()
 if(query){
 if(!query.text)return
 try{matcher(query)}catch{index.issue='regex';refresh();return}
 }
 let worker:Worker|undefined,watch:number,disposed=false
 const stop=(issue:string)=>{worker?.terminate();clearTimeout(watch);index.issue=issue;refresh()}
 function start(){
 worker=new Processor()
 const arm=()=>{clearTimeout(watch);if(query?.regex)watch=window.setTimeout(()=>stop('timeout'),5000)}
 worker.onerror=()=>stop('failed')
 worker.onmessage=({data})=>{
 if(disposed)return
 if(data.failed)return stop('failed')
 index.add(data,file.size)
 if(index.done){clearTimeout(watch);worker?.terminate()}else arm()
 refresh()
 }
 worker.postMessage({file,query,scan:true})
 arm()
 }
 const timer=setTimeout(start,query?160:0)
 return ()=>{disposed=true;clearTimeout(timer);clearTimeout(watch);worker?.terminate()}
 },[file,query])
 return state?.query===query&&state?state.index:new Index()
}

export class ReaderCache{
 worker?:Worker
 cache=new Map<string,Row>()
 pending=new Map<string,Set<(row:Row)=>void>>()
 size=0
 open(file:File){
 const worker=this.worker=new Processor()
 worker.postMessage({file})
 worker.onmessage=({data})=>{
 const {key}=data
 const row:Row=data.row??{raw:'',error:'File read failed',pages:1}
 const waiting=this.pending.get(key)
 this.pending.delete(key)
 if(!waiting?.size)return
 this.cache.set(key,row);this.size+=row.raw.length
 while(this.size>4_000_000||this.cache.size>180){
 const old=this.cache.keys().next().value!
 this.size-=this.cache.get(old)!.raw.length;this.cache.delete(old)
 }
 waiting.forEach(f=>f(row))
 }
 return ()=>{worker.terminate();this.cache.clear();this.pending.clear();this.size=0}
 }
 request(range:Range,page:number,fn:(r:Row)=>void){
 const key=range.n+'-'+page
 const row=this.cache.get(key)
 if(row){fn(row);return}
 if(!this.pending.has(key)){
 this.pending.set(key,new Set())
 this.worker!.postMessage({key,range,page})
 }
 const listeners=this.pending.get(key)!
 listeners.add(fn)
 return ()=>{listeners.delete(fn)}
 }
}
export function useRow(reader:ReaderCache,range:Range,page=0){
 const [row,set]=useState<Row>()
 useEffect(()=>{set(undefined);return reader.request(range,page,set)},[reader,range.n,page])
 return row
}
