import {createContext,useContext,useRef,useState,useEffect,type ReactNode} from 'react'
import {Globe, Monitor, Moon, Sun,ChevronDown,Check,X} from 'lucide-react'

export const Lang=createContext((en:string,_zh:string)=>en)
export function pref(key:string, fallback:string){
 try{return localStorage.getItem(key) || fallback}catch{return fallback}
}
export function remember(key:string,value:string){
 try{localStorage.setItem(key,value)}catch{/* Optional preferences may be disabled. */}
}

export function Popup({label,children,icon}:{label:string,children:ReactNode,icon:ReactNode}){
 const ref=useRef<HTMLDetailsElement>(null)
 useEffect(()=>{
  const close=(e:Event)=>{if(ref.current&&!ref.current.contains(e.target as Node)) ref.current.open=false}
  document.addEventListener('pointerdown',close)
  document.addEventListener('focusin',close)
  return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('focusin',close)}
 },[])
 return <details className="popup" ref={ref} onKeyDown={e=>{if(e.key==='Escape') {ref.current!.open=false;ref.current!.querySelector('summary')?.focus()}}}>
 <summary className="btn" aria-label={label} title={label}>{icon}</summary>
 <div className="menu panel" onClick={e=>{if((e.target as Element).closest('[data-close]'))ref.current!.open=false}}>{children}</div></details>
}

export function Preferences({toggle}:{toggle:()=>void}){
 const t=useContext(Lang)
 const [theme,setTheme]=useState(pref('theme','system'))
 useEffect(()=>{document.documentElement.dataset.theme=theme;remember('theme',theme)},[theme])
 const Icon=theme==='light'?Sun:theme==='dark'?Moon:Monitor
 return <div className="flex items-center gap-1">
 <button className="btn" onClick={toggle} title={t('中文','English')}><Globe/>{t('EN','中')}</button>
 <Popup label={t('Theme','主题')} icon={<><Icon/><ChevronDown size={13}/></>}>
 {['system','light','dark'].map((item,i)=><button key={item} className="btn" data-close onClick={()=>setTheme(item)}>{t(['System','Light','Dark'][i],['跟随系统','浅色','深色'][i])}{item===theme&&<Check/>}</button>)}</Popup>
 </div>
}
export function Modal({title,close,children}:{title:string,close:()=>void,children:ReactNode}){
 const t=useContext(Lang), ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{ref.current?.showModal()},[])
 return <dialog aria-label={title} ref={ref} className="panel" onCancel={close}><div className="flex items-center justify-between mb-4"><h2>{title}</h2><button className="btn" onClick={close} aria-label={t('Close','关闭')}><X/></button></div>{children}</dialog>
}
