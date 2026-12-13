import {useState,useContext} from 'react'
import {ArrowUp,X} from 'lucide-react'
import {Lang,Modal} from './ui'
import {pathLabel} from './data'

export function label(k:string){return pathLabel(JSON.parse(k))}
export default function Fields({options,initial,save,close}:{options:string[],initial:string[],save:(keys:string[])=>void,close:()=>void}){
 const [selected,set]=useState(initial),t=useContext(Lang)
 const [custom,change]=useState('')
 function add(key:string){set([...new Set([...selected,key])])}
 return <Modal title={t('Preview fields','预览字段')} close={close}>
 <div className="field-list">{selected.map((k,i)=><div key={k} className="flex items-center">
 <span className="truncate mr-auto">{label(k)}</span>
 <button className="btn" disabled={!i} aria-label={t('Move up','上移')} onClick={()=>{const a=selected.slice();a.splice(i,1);a.splice(i-1,0,k);set(a)}}><ArrowUp/></button>
 <button className="btn" aria-label={t('Remove','移除')} onClick={()=>set(selected.filter(s=>s!==k))}><X/></button></div>)}</div>
 <div className="field-list my-4">{options.filter(k=>!selected.includes(k)).map(k=><button key={k} className="btn" onClick={()=>add(k)}>+ {label(k)}</button>)}</div>
 <form className="flex gap-2" onSubmit={e=>{e.preventDefault();if(custom){add(JSON.stringify(custom.split('.')));change('')}}}>
 <input className="grow" value={custom} placeholder="data.message" aria-label={t('Custom field','自定义字段')} onChange={e=>change(e.target.value)}/><button className="btn">{t('Add','添加')}</button></form>
 <div className="flex justify-between mt-4"><button className="btn" onClick={()=>save([])}>{t('Automatic','恢复自动')}</button><button className="primary" onClick={()=>save(selected)}>{t('Apply','应用')}</button></div>
 </Modal>
}
