<script>
 let {
  title='赛事活动',
  auth=null,
  hall=false,
  parentHref='',
  parentLabel='',
  showAccount=true,
  showMap=false,
  showTheme=false,
  forceLight=true,
  dark=false,
  onToggleTheme=null,
  onPrimary=null,
  children
 }=$props();
 const logo=typeof window!=='undefined'?window.VNFEST_LOGO_SVG:'';
 let accountHref=$derived(auth?.user_id?'/user.html':'/login.html?redirect='+encodeURIComponent(typeof location!=='undefined'?location.pathname+location.search:'/contests/'));
 let primary=$derived(hall?{href:'/index.html?guest=1',label:'返回地图'}:parentHref?{href:parentHref,label:parentLabel||'返回'}:{href:'/contests/',label:'赛事大厅'});
 function followPrimary(event){if(!onPrimary)return;event.preventDefault();onPrimary()}
</script>
<header class="vn-topbar vn-topbar--platform" class:vn-topbar--light={forceLight} data-page-header>
 <div class="vn-topbar-leading">
  <a class="vn-topbar-brand" href="/index.html?guest=1" aria-label="VNFest 首页">
   <span class="vn-topbar-logo">
    {#if logo}{@html logo}{:else}<span class="vn-topbar-wordmark">VNFest</span>{/if}
   </span>
   <span class="vn-topbar-divider" aria-hidden="true"></span>
   <span class="vn-topbar-sub" title={title}>{title}</span>
  </a>
 </div>
 <nav class="vn-topbar-actions" aria-label="页面操作">
  <a class="vn-topbar-action" href={primary.href} aria-label={primary.label} title={primary.label} onclick={followPrimary}>
   {#if hall}
    <svg class="vn-topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.3 3.7 5 3.7 8s-1.2 5.7-3.7 8c-2.5-2.3-3.7-5-3.7-8S9.5 6.3 12 4Z"/></svg>
   {:else}
    <svg class="vn-topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M8 4h8v4a4 4 0 0 1-8 0V4Z"/><path d="M8 6H5v1a4 4 0 0 0 4 4M16 6h3v1a4 4 0 0 1-4 4M12 12v5M8 20h8M9 17h6"/></svg>
   {/if}
   <span>{primary.label}</span>
  </a>
  {#if showMap}
   <a class="vn-topbar-action" href="/index.html?guest=1" aria-label="返回地图" title="返回地图">
    <svg class="vn-topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.3 3.7 5 3.7 8s-1.2 5.7-3.7 8c-2.5-2.3-3.7-5-3.7-8S9.5 6.3 12 4Z"/></svg>
    <span>返回地图</span>
   </a>
  {/if}
  {#if showAccount}
   <a class="vn-topbar-action" href={accountHref}>
    <svg class="vn-topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.5 3.3-5.2 7-5.2s6.2 1.7 7 5.2"/></svg>
    <span>{auth?.user_id?'用户中心':'登录'}</span>
   </a>
  {/if}
  {@render children?.()}
  {#if showTheme}
   <button class="vn-topbar-action is-icon is-theme" type="button" aria-label={dark?'切换到浅色主题':'切换到深色主题'} title={dark?'切换到浅色主题':'切换到深色主题'} onclick={onToggleTheme}>
    {#key dark}
    {#if dark}
     <svg class="vn-topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.2M12 19.8V22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2 12h2.2M19.8 12H22M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>
    {:else}
     <svg class="vn-topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20.2 15.2A8.5 8.5 0 0 1 8.8 3.8a8.5 8.5 0 1 0 11.4 11.4Z"/></svg>
    {/if}
    {/key}
   </button>
  {/if}
 </nav>
</header>
