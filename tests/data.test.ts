import test from 'node:test'
import assert from 'node:assert/strict'
import {scan,readRow,pathLabel,valueAt,matcher,empty,LIMIT,PAGE,parse} from '../src/data.ts'
test('byte boundaries, BOM, empty lines, invalid JSON and scalar values',async()=>{
 const lines=['"中🍎"','','oops','null','false','{}','[]','12']
 for(const tail of ['','\n']){
 const f=new File(['\uFEFF'+lines.join('\r\n')+tail],'local')
 const got:string[]=[],ranges:any[]=[]
 await scan(f,(start,end,s)=>{got.push(s!);ranges.push({start,end})},()=>{},2)
 assert.deepEqual(got,lines)
 assert.deepEqual(await Promise.all(ranges.map(async r=>(await readRow(f,r,0)).raw)),lines)
 assert.deepEqual(got.map(s=>!!parse(s).error),[false,true,true,false,false,false,false,false])
 }
})
test('oversize pages preserve UTF-8 and allow next row',async()=>{
 const raw='a'.repeat(PAGE-1)+'中'.repeat(Math.ceil(LIMIT/3))
 const f=new File([raw+'\r\n42'],'local')
 const lines:(string|null)[]=[]
 await scan(f,(_a,_b,s)=>lines.push(s),()=>{})
 assert.deepEqual(lines,[null,'42'])
 let joined=''
 for(let i=0;i<Math.ceil((f.size-3)/PAGE);i++)joined+=(await readRow(f,{start:0,end:f.size-3,n:1},i)).raw
 assert.equal(joined,raw)
})
test('literal keys, own fields and array indices',()=>{
 const obj={'a.b':1,a:{b:[2]}}
 assert.equal(valueAt(obj,['a','b',0]),2)
 assert.equal(valueAt(obj,['a.b']),1)
 assert.equal(valueAt(obj,['constructor']),undefined)
 assert.equal(pathLabel(['a.b']),'["a.b"]')
 assert.equal(pathLabel(['a','b',0]),'a.b[0]')
})
test('search scope, case and regular expressions',()=>{
 const values=['abc','ABC','a.c'].map(m=>JSON.stringify({m}))
 const q={...empty,text:'a.c',path:'["m"]'}
 assert.equal(values.filter(matcher(q)).length,1)
 assert.equal(values.filter(matcher({...q,regex:true})).length,3)
 assert.equal(values.filter(matcher({...q,regex:true,exact:true})).length,2)
 assert.throws(()=>matcher({...q,text:'[',regex:true}))
 assert.ok(matcher({...empty,text:'[x]'} )('broken [x]'))
 assert.equal(matcher(q)('broken a.c'),undefined)
 assert.ok(matcher({...q,text:'\n'})('{"m":"a\\nb"}'))
})
