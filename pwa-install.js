(() => {
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/pwa-sw.js').catch(() => {}));
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (installed || sessionStorage.getItem('partshub-install-dismissed')) return;
  const panel = document.createElement('aside');
  panel.setAttribute('aria-label','Install PartsHub');
  panel.style.cssText='padding:16px;margin:12px auto;max-width:850px;border:1px solid #888;border-radius:12px;background:#182633;color:white;font:16px system-ui';
  panel.innerHTML='<strong style="font-size:20px">Install PartsHub Free</strong><p>Find automotive parts and compare retailer options from your home screen. No account required for basic browsing.</p><p style="font-size:13px">Installing PartsHub does not request access to your contacts or photos. Like other websites, the service may process searches and standard connection information; retailer links lead to independent websites with their own privacy policies.</p><p id="ph-install-instructions"></p><button id="ph-install-button" type="button" hidden>Install PartsHub</button> <button id="ph-install-dismiss" type="button">Not now</button>';
  const addPanel = () => { if (!panel.isConnected) document.body.prepend(panel); };
  let promptEvent;
  if (/iPhone|iPad|iPod/.test(navigator.userAgent)) {
    panel.querySelector('#ph-install-instructions').textContent='On iPhone: open in Safari, tap Share, then Add to Home Screen.';
    addPanel();
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault(); promptEvent=event; addPanel();
    panel.querySelector('#ph-install-button').hidden=false;
  });
  panel.querySelector('#ph-install-button').addEventListener('click',async () => {
    if (!promptEvent) return;
    const p=promptEvent; promptEvent=null;
    panel.querySelector('#ph-install-button').hidden=true;
    await p.prompt(); await p.userChoice;
  });
  panel.querySelector('#ph-install-dismiss').addEventListener('click',()=>{panel.remove();sessionStorage.setItem('partshub-install-dismissed','1')});
  window.addEventListener('appinstalled',()=>panel.remove());
})();