/* Content stays in this page's memory. No analytics or persistent drafts. */
(() => {
 'use strict';
 const brand = document.querySelector('.brand');
 if (brand && window.VNFEST_LOGO_SVG) {
  brand.innerHTML = window.VNFEST_LOGO_SVG;
  brand.setAttribute('aria-label', 'VNFestCN');
 }
 const $ = id => document.getElementById(id);
 const form = $('letterForm');
 const infoDialog = $('infoDialog');
 const mobileLayout = matchMedia('(max-width: 680px)');
 document.documentElement.classList.add('info-dialog-ready');
 document.querySelectorAll('[data-info-section]').forEach(button => {
  button.addEventListener('click', event => {
   infoDialog.toggleAttribute('data-instant', event.detail === 0);
   const section = document.querySelector(button.dataset.infoSection).cloneNode(true);
   $('infoDialogTitle').textContent = section.querySelector('h2').textContent;
   section.querySelector('h2').remove();
   section.removeAttribute('aria-labelledby');
   section.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
   $('infoDialogContent').replaceChildren(...section.childNodes);
   infoDialog.showModal();
  });
 });
 $('closeInfoDialog').addEventListener('click', event => {
  infoDialog.toggleAttribute('data-instant', event.detail === 0);
  infoDialog.close();
 });
 infoDialog.addEventListener('cancel', () => infoDialog.setAttribute('data-instant', ''));
 infoDialog.addEventListener('click', event => {
  const bounds = infoDialog.getBoundingClientRect();
  if (event.target === infoDialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) infoDialog.close();
 });
 mobileLayout.addEventListener('change', event => {
  if (!event.matches && infoDialog.open) { infoDialog.setAttribute('data-instant', ''); infoDialog.close(); }
 });
 let name = '', requestID = '', lastPayload = '', submitting = false;
 const loginDialog = $('loginDialog');
 let loginPopup = null, popupTimer = null;
 async function loadOAuthOptions() {
  try {
   const response = await fetch('/api/auth.php?action=oauth_config', {credentials:'same-origin',cache:'no-store'});
   const config = await response.json();
   if (!response.ok || !config.success) return;
   $('oauthQQ').hidden = !config.qq_configured;
   $('oauthDiscord').hidden = !config.discord_configured;
   $('oauthOptions').hidden = !config.qq_configured && !config.discord_configured;
  } catch (_) { /* Account/password login remains available. */ }
 }
 function openLogin() { $('loginError').hidden = true; if (!loginDialog.open) loginDialog.showModal(); loadOAuthOptions(); }
 function stopPopupCheck() { if (popupTimer) clearInterval(popupTimer); popupTimer = null; }
 $('openLogin').addEventListener('click', openLogin);
 function resetUnsignedChoice() { if (!name) { form.elements.identity_mode.value = 'anonymous'; identity(); } }
 $('closeLogin').addEventListener('click', () => { resetUnsignedChoice(); loginDialog.close(); });
 loginDialog.addEventListener('cancel', resetUnsignedChoice);
 loginDialog.addEventListener('close', () => { if (!loginDialog.open) { $('modalPassword').value = ''; stopPopupCheck(); if (!name) { form.elements.identity_mode.value = 'anonymous'; identity(); } } });
 $('modalLoginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('modalLoginSubmit'); if (button.disabled) return;
  button.disabled = true; button.textContent = '登录中…'; $('loginError').hidden = true;
  try {
   const response = await fetch('/api/auth.php?action=login_local', {method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:$('modalUsername').value.trim(),password:$('modalPassword').value})});
   const data = await response.json();
   if (!response.ok || !data.success) throw new Error(data.message || '登录失败，请检查账号和密码。');
   if (await session()) { loginDialog.close(); $('formMessage').hidden = true; }
   else throw new Error('登录状态未更新，请稍后重试。');
  } catch (error) { $('loginError').textContent = error.message || '网络异常，请稍后重试。'; $('loginError').hidden = false; }
  finally { $('modalPassword').value = ''; button.disabled = false; button.textContent = '登录'; }
 });
 function openLoginPopup(url) {
  loginPopup = window.open(url, 'vnfestOpinionLogin', 'popup,width=560,height=760');
  if (!loginPopup) { $('loginError').textContent = '浏览器拦截了登录窗口，请允许弹出窗口后重试。'; $('loginError').hidden = false; return; }
  $('otherLoginHint').hidden = false; stopPopupCheck();
  popupTimer = setInterval(async () => {
   if (loginPopup.closed) { stopPopupCheck(); if (await session()) { $('formMessage').hidden = true; if (loginDialog.open) loginDialog.close(); } return; }
   try {
    const response = await fetch(api+'session',{credentials:'same-origin',cache:'no-store'});
    if (response.ok && (await response.json()).success && await session()) { stopPopupCheck(); $('formMessage').hidden = true; if (loginDialog.open) loginDialog.close(); }
   } catch (_) { /* Keep the popup available while the network recovers. */ }
  }, 2000);
 }
 $('otherLogin').addEventListener('click', () => openLoginPopup('/login.html?redirect=index.html'));
 $('oauthQQ').addEventListener('click', () => openLoginPopup('/api/auth.php?action=qq_auth&mode=login&return_to=index.html'));
 $('oauthDiscord').addEventListener('click', () => openLoginPopup('/api/auth.php?action=discord_auth&mode=login&return_to=index.html'));
 const api = '/api/opinion_letters.php?action=';
 const randomID = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
 function identity() {
  const signed = form.elements.identity_mode.value === 'signed';
  $('identityHint').textContent = signed ? (name ? `随信保存账号 ID 和显示名称：${name}` : '账号署名需要登录。') : '不随信保存账号 ID 和账号名称。';
 }
 function message(text, expired = false) {
  const box = $('formMessage'); box.replaceChildren(document.createTextNode(text)); box.hidden = false;
  if (expired) {
   const button = document.createElement('button'); button.type = 'button'; button.className = 'login-retry'; button.textContent = '重新登录'; button.addEventListener('click', openLogin); box.append(button);
  }
 }
 async function session() {
  $('retrySession').hidden = true;
  try {
   const response = await fetch(api + 'session', {cache:'no-store', credentials:'same-origin'});
   const data = await response.json();
   if (response.status === 401) {
    name = ''; $('sessionStatus').textContent = '未登录 · 可匿名投递'; $('loginPrompt').hidden = false; form.hidden = false; identity(); return false;
   }
   if (!response.ok || !data.success) throw new Error();
   name = data.name; $('sessionStatus').textContent = `已登录 · ${name}`; $('loginPrompt').hidden = true; form.hidden = false; identity(); return true;
  } catch {
   name = ''; $('sessionStatus').textContent = '暂时无法确认登录状态，可匿名投递。'; $('loginPrompt').hidden = false; $('retrySession').hidden = false; form.hidden = false; identity(); return false;
  }
 }
 form.addEventListener('change', event => { identity(); if (event.target.name === 'identity_mode' && event.target.value === 'signed' && !name) openLogin(); });
 $('content').addEventListener('input', () => {$('contentCount').textContent = `${Array.from($('content').value).length} / 10000`;});
 $('retrySession').addEventListener('click', session);
 form.addEventListener('submit', async event => {
  event.preventDefault(); if (submitting) return;
  const payload = Object.fromEntries(new FormData(form));
  if (payload.identity_mode === 'signed' && !name) { openLogin(); return; }
  delete payload.consent;
  for (const key of ['title','content']) payload[key] = payload[key].trim();
  for (const [key,min,max,label] of [['title',2,120,'标题'],['content',10,10000,'正文']]) {
   const count = Array.from(payload[key]).length;
   if (count < min || count > max) {message(`${label}请填写 ${min}–${max} 字。`); form.elements[key].focus(); return;}
  }
  if (!$('consent').checked) {message('请确认提交方式。'); return;}
  const serialized = JSON.stringify(payload);
  if (serialized !== lastPayload) { requestID = randomID(); lastPayload = serialized; }
  payload.request_id = requestID;
  submitting = true; $('submitLetter').disabled = true; $('submitLetter').textContent = '正在投递…'; $('formMessage').hidden = true;
  try {
   const response = await fetch(api+'submit', {method:'POST', credentials:'same-origin', cache:'no-store', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
   const data = await response.json();
   if (!response.ok || !data.success) {message(data.message || '投递未完成，请保留内容并重试。', response.status===401); return;}
   $('receiptID').value = data.id; form.hidden = true; $('receipt').hidden = false; $('receipt').focus();
  } catch {message('网络异常，尚未确认提交结果。请保留当前页面并重试。');}
  finally {submitting = false; $('submitLetter').disabled = false; $('submitLetter').textContent = '提交信件';}
 });
 $('anotherLetter').addEventListener('click', () => {
  form.reset(); requestID=''; lastPayload=''; $('receipt').hidden=true; form.hidden=false; $('formMessage').hidden=true; $('contentCount').textContent='0 / 10000'; identity(); $('title').focus();
 });
 session();
})();
