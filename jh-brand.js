/* JH Studio supplied brand kit — adapted to the approved scanner layout.
 * Existing app.js and screen-transition logic are intentionally untouched. */
window.JHBrand = (() => {
  let current = null;
  function mount({mode='home',target=document.body,assetBase='./assets/'}={}) {
    if (current) current.remove();
    const host = document.createElement('div');
    host.id = 'jh-brand-root';
    if (mode === 'game') {
      // The current lab already places the small game copyright in its two existing footers.
      host.innerHTML = '<span class="jh-brand-game">© JH Studio</span>';
    } else {
      host.innerHTML = `
        <div class="jh-brand-home">
          <img class="jh-brand-logo" src="${assetBase}brand-logo-small.webp" alt="보건플레이랩 by JH Studio">
          <button type="button" class="jh-info" aria-haspopup="dialog" aria-controls="jh-brand-dialog" aria-expanded="false">ⓘ 저작권 안내</button>
        </div>
        <dialog class="jh-brand-dialog" id="jh-brand-dialog" aria-labelledby="jh-brand-title" aria-describedby="jh-brand-intro jh-brand-warning">
          <button type="button" class="jh-close" aria-label="닫기" autofocus>×</button>
          <img class="jh-brand-dialog-logo jh-brand-logo" src="${assetBase}brand-logo-small.webp" alt="보건플레이랩 by JH Studio">
          <h2 id="jh-brand-title">콘텐츠 저작권 및 이용 안내</h2>
          <p id="jh-brand-intro">본 웹앱은 초등학교 보건교육을 목적으로 보건교사가 기획·제작한 체험형 교육 콘텐츠입니다.</p>
          <p class="jh-warning" id="jh-brand-warning">제작자의 사전 허락 없이 본 콘텐츠와 소스코드를 무단 복제·수정·재배포하거나 상업적으로 이용하는 것을 금지합니다.</p>
          <small>© 2026 JH Studio. All rights reserved.</small>
        </dialog>`;
      const button = host.querySelector('.jh-info');
      const dialog = host.querySelector('dialog');
      const closeButton = host.querySelector('.jh-close');
      function open() {
        if (!dialog.open) dialog.showModal();
        button.setAttribute('aria-expanded','true');
        closeButton.focus();
      }
      function close() { if (dialog.open) dialog.close(); }
      button.addEventListener('click',open);
      closeButton.addEventListener('click',close);
      dialog.addEventListener('click',e=>{
        if (e.target!==dialog) return;
        const r=dialog.getBoundingClientRect();
        if (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) close();
      });
      dialog.addEventListener('close',()=>{
        button.setAttribute('aria-expanded','false');
        if (!target.hidden) button.focus();
      });
    }
    target.appendChild(host);
    current=host;
    return host;
  }
  return {mount};
})();
{
  const landing = document.getElementById('landingApp');
  if (landing) window.JHBrand.mount({target:landing});
}
