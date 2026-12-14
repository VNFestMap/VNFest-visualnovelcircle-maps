import {useEffect,useRef} from 'react';
import {useClubManager} from '../context.jsx';

export default function ContestTab(){
 const {selected,selectedKey}=useClubManager();const frame=useRef(null);
 const initialTheme=useRef(document.documentElement.dataset.theme==='dark'?'dark':'light');
 const club=selected?.club_id??selected?.id??Number(String(selectedKey).split('|')[0]);const country=selected?.country||String(selectedKey).split('|')[1]||'china';
 const sendTheme=()=>{const theme=document.documentElement.dataset.theme==='dark'?'dark':'light';frame.current?.contentWindow?.postMessage({type:'vnfest:contest:theme',theme},location.origin)};
 useEffect(()=>{
   function receive(e){
     if(e.origin!==location.origin||e.source!==frame.current?.contentWindow)return;
     if(e.data?.type==='vnfest:contest:ready'){sendTheme();return}
     if(e.data?.type!=='vnfest:contest:resize')return;
     // Integrated layout owns its viewport height.
   }
   const observer=new MutationObserver(sendTheme);observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
   window.addEventListener('message',receive);return()=>{observer.disconnect();window.removeEventListener('message',receive)}
 },[]);
 if(!club||club<1)return <div className="cm-full-state">请选择一个同好会。</div>;
 return <iframe ref={frame} title="赛事活动管理" onLoad={sendTheme} src={`/admin/contests/index.html?club_id=${encodeURIComponent(club)}&country=${encodeURIComponent(country)}&theme=${initialTheme.current}`} className="cm-contest-frame"/>;
}
