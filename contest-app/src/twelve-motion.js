let pending;
let activeTransition,revision=0;
export function switchTwelveView(update){
  const ticket=++revision;
  activeTransition?.skipTransition();
  if(!document.startViewTransition||matchMedia('(max-width: 820px), (prefers-reduced-motion: reduce)').matches){
    delete document.documentElement.dataset.twelveTransition;
    return update();
  }
  document.documentElement.dataset.twelveTransition='true';
  const transition=document.startViewTransition(()=>ticket===revision?update():undefined);
  activeTransition=transition;
  transition.ready.catch(()=>{});
  transition.finished.catch(()=>{}).finally(()=>{
    if(activeTransition===transition){activeTransition=null;delete document.documentElement.dataset.twelveTransition}
  });
  return transition.updateCallbackDone.catch(()=>{});
}
function engine(){
  if(window.gsap)return Promise.resolve(window.gsap);
  if(!pending)pending=new Promise(resolve=>{
    const script=document.createElement('script');
    script.src='/js/lib/gsap-3.13.0.min.js';script.async=true;
    script.onload=()=>resolve(window.gsap||null);
    script.onerror=()=>{script.remove();pending=null;resolve(null)};
    document.head.append(script);
  });
  return pending;
}

// One animation owner per panel. State and focus never wait for the timeline.
export function contestMotion(node,options={}){
  let disposed=false,serial=0,gsap,tween;
  const media=matchMedia('(prefers-reduced-motion: reduce)');
  const narrow=matchMedia('(max-width: 1080px)');
  function clear(){tween?.kill();tween=null;gsap?.set(node,{clearProps:'opacity,transform'});}
  async function play(next){
    options=next;const ticket=++serial;clear();
    if(!next.enabled||media.matches||document.documentElement.dataset.twelveTransition)return;
    gsap=await engine();
    if(disposed||ticket!==serial||!gsap||!node.isConnected||media.matches)return;
    const outer=node.parentElement?.closest('.panel-enter');
    if(outer&&gsap.isTweening(outer))return;
    tween=gsap.fromTo(node,{opacity:.25,y:narrow.matches?5:10},{opacity:1,y:0,duration:narrow.matches?.23:.3,ease:'power2.out',clearProps:'opacity,transform',overwrite:true});
  }
  const reset=()=>{++serial;clear()};
  media.addEventListener('change',reset);narrow.addEventListener('change',reset);
  play(options);
  return {update:next=>{if(next.enabled!==options.enabled||next.key!==options.key)play(next)},destroy(){disposed=true;reset();media.removeEventListener('change',reset);narrow.removeEventListener('change',reset)}};
}
