import {useState,useRef,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {ClipboardPaste, FilePlus2, ShieldCheck, Play, X, PanelsTopLeft, Search, Database, Plus,ArrowUp,FolderOpen} from 'lucide-react'
import {Lang,Preferences,pref,remember,Modal} from './ui'
import './base.css'
import './home.css'
import Reader from './Reader'

function example(zh:boolean){
 const titles=zh?['日落时的海岸线','雪山下的湖泊','古老的杉树林','晨雾中的城市','秋日山谷','夜空中的星轨']:['Sunset along the coast','An alpine lake','Ancient cedar forest','City in the morning mist','Autumn valley','Star trails at night']
 const locations=['Monterey','Banff','Yakushima','Porto','Dolomites','Atacama']
 return titles.map((title,i)=>JSON.stringify({id:i+1,title,location:locations[i],tags:['photo',i===3?'city':'nature'],camera:{iso:100*(i+1),lens:'35mm'},notes:'# '+title+'\n\n**'+locations[i]+'** · 2026\n\n- RAW\n- JPEG',favorite:i%2===0})).join('\n')
}
function App(){
 const [zh,setZh]=useState(pref('lang',navigator.language.startsWith('zh')?'zh':'en')==='zh')
 const t=(en:string,cn:string)=>zh?cn:en
 const [source,setSource]=useState<File>(), [err,error]=useState(''),[paste,setPaste]=useState(false),[drag,setDrag]=useState(false)
 const picker=useRef<HTMLInputElement>(null)
 const version=useRef(0)
 const open=async (file?:File)=>{
 if(!file)return
 const id=++version.current
 error('')
 if(!file.size||file.size>0xffffffff){error(file.size?t('File exceeds the 32-bit index limit. Choose a smaller file.','文件超出 32 位索引范围，请换个小一点的文件。'):t('Empty file. Choose a file with records.','文件为空，请重新选择。'));return}
 try{await file.slice(0,1).arrayBuffer();if(id===version.current){setSource(file);scrollTo(0,0)}}catch{if(id===version.current)error(t('Cannot read the file. Please choose again.','读取失败，请重新选择。'))}
 }
 useEffect(()=>{document.documentElement.lang=zh?'zh-CN':'en'},[zh])
 const pick=()=>picker.current?.click()
 const home=()=>{version.current++;setSource(undefined);error('');scrollTo(0,0)}
 const faq=[
 [t('What is a JSONL file?','什么是 JSONL 文件？'),t('JSON Lines stores one JSON value per line. You can open .jsonl and .ndjson files, or paste newline-separated JSON.','JSON Lines 每行保存一个 JSON 值。你可以打开 .jsonl 和 .ndjson 文件，或直接粘贴按行分隔的数据。')],
 [t('Where is my data processed?','数据会上传吗？'),t('Your browser reads the file locally. No account or upload is needed. Closing the file clears the session.','文件仅在本地浏览器中处理，无需注册或上传，关闭文件即可清除会话。')],
 [t('What happens if a line is invalid?','某一行格式有误怎么办？'),t('You can still inspect the original text of that line and read the other records.','可以查看该行原文，其他记录仍可正常阅读。')]]
 const features=[
 [PanelsTopLeft,t('Flexible views','多种阅读视图'),t('Switch between a split view and a continuous feed of records.','分栏逐条查看，或连续滚动阅读。')],
 [Search,t('Field search','字段搜索'),t('Find text anywhere or narrow your search to a nested field.','全文检索或指定嵌套字段，支持正则表达式。')],
 [Database,t('Large files','大文件浏览'),t('Start reading while the rest of your file is indexed in the background.','后台建立索引，首批记录就绪即可阅读。')]] as const
 return <Lang.Provider value={t}><div className={source?'workspace':'home'} onDragOver={e=>{e.preventDefault();if(e.dataTransfer.types.includes('Files'))setDrag(true)}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDrag(false)}} onDrop={e=>{e.preventDefault();setDrag(false);open(e.dataTransfer.files[0])}}>
 <input type="file" hidden ref={picker} onChange={e=>{open(e.target.files?.[0]);e.target.value=''}}/>
 <header className="top"><div>
 <button className="brand" aria-label={t('Home','首页')} onClick={home}><img src="./logo.svg" alt=""/><span>JSONL Reviewer</span></button>
 {source?<><span className="filename truncate" title={source.name}>{source.name}</span><button className="btn" onClick={pick} title={t('Open file','打开文件')}><FilePlus2/><span className="hidden sm:inline">{t('Open file','打开文件')}</span></button></>:<nav><a href="#features">{t('Features','功能')}</a><a href="#steps">{t('How it works','使用方法')}</a><a href="#faq">{t('FAQ','常见问题')}</a></nav>}
 <Preferences toggle={()=>{remember('lang',zh?'en':'zh');setZh(!zh)}}/>
 {source&&<button className="btn" aria-label={t('Close file','关闭文件')} onClick={home}><X/></button>}
 </div></header>
 {err&&<div className="toast panel warn" role="alert">{err}<button className="btn" onClick={()=>error('')} aria-label={t('Dismiss','忽略')}><X/></button></div>}
 {drag&&<div className="drop-hint">{t('Drop to open','松开打开文件')}</div>}
 {source?<Reader key={version.current} file={source}/>:<main>
 <div className="hero">
 <h1>{t('Make ','轻松阅读 ')}<span>JSONL</span>{t(' readable.',' 文件')}</h1>
 <p>{t('Browse, search, and explore JSON Lines files right in your browser.','直接在浏览器中浏览、搜索和查看 JSON Lines 数据。')}</p>
 <div className="drop-panel panel"><div className="drop-inner">
 <img src="./folder.svg" alt="" width="180" height="118"/>
 <h2>{t('Drop your JSONL file here','拖放 JSONL 文件到这里')}</h2>
 <p className="muted">{t('Supports .jsonl and .ndjson files','支持 .jsonl 和 .ndjson 文件')}</p>
 <button className="primary" onClick={pick}><FolderOpen/>{t('Open file','打开文件')}</button>
 <div className="alternatives"><button className="btn" onClick={()=>setPaste(true)}><ClipboardPaste/>{t('Paste text','粘贴文本')}</button><i/><button className="btn" onClick={()=>open(new File([example(zh)],'demo.jsonl'))}><Play/>{t('Try demo','试用示例')}</button></div>
 </div></div>
 <div className="privacy"><ShieldCheck/>{t('Your files stay on your device. Nothing is uploaded.','文件仅在本机处理，不会上传。')}</div>
 </div>
 <section className="features" id="features">{features.map(([Icon,name,body])=><div key={name}><span><Icon/></span><div><h2>{name}</h2><p>{body}</p></div></div>)}</section>
 <section className="info" id="steps"><h2>{t('How it works','使用方法')}</h2><ol>{[t('Open a file, paste JSON Lines, or try the demo.','打开文件、粘贴文本或试用示例。'),t('Select a line to inspect its structure, read formatted text, or copy the original.','选择记录并查看结构、阅读格式化内容或复制原文。'),t('Search all lines or choose a field. Clear your search to see the surrounding lines.','搜索全文或选择字段，清空搜索后查看上下文。')].map(s=><li key={s}>{s}</li>)}</ol></section>
 <section className="info" id="faq"><h2>{t('Frequently asked questions','常见问题')}</h2>{faq.map(([q,a])=><details key={q}><summary>{q}<Plus/></summary><p>{a}</p></details>)}</section>
 <footer>JSONL Reviewer <button className="btn" onClick={home}><ArrowUp/>{t('Back to top','回到顶部')}</button></footer>
 </main>}
 {paste&&<Modal close={()=>setPaste(false)} title={t('Paste JSON Lines','粘贴 JSON Lines')}><form onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);setPaste(false);open(new File([String(data.get('text'))],'paste.jsonl'))}}>
 <textarea name="text" rows={9} autoFocus required spellCheck={false} aria-label="JSONL" className="w-full font-mono" placeholder={'{"id":1}\n{"id":2}'}/><button className="primary mt-3">{t('Open text','打开文本')}</button></form></Modal>}
 </div></Lang.Provider>
}
createRoot(document.getElementById('root')!).render(<App/>)
