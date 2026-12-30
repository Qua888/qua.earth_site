// Load only the same-origin, built home page. Reuse the authorized media
// player across the boundary and leave normal navigation as a fallback.
export async function openHome(url: string, release: () => void) {
  try {
    const response = await fetch(url, {signal: AbortSignal.timeout(6500)});
    if (!response.ok) throw Error('Home unavailable');
    const home = new DOMParser().parseFromString(await response.text(), 'text/html');
    const module = home.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src');
    const css = home.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')?.getAttribute('href');
    const content = home.querySelector('#tapScreen');
    const player = home.querySelector('#music');
    if (!module || !css || !content || !player || ![module,css].every(path =>
      /^\/original\/assets\/index-[\w-]+\.(js|css)$/.test(path))) throw Error('Use standard arrival');

    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = css;
    style.media = 'print';
    await new Promise<void>((resolve,reject) => {
      const timeout = setTimeout(reject,6500);
      style.onload = () => {clearTimeout(timeout);resolve();};
      style.onerror = () => {clearTimeout(timeout);reject();};
      document.head.append(style);
    });
    history.pushState({quaHome:true},'',url);
    window.addEventListener('popstate', () => {
      if (history.state?.quaPortalExit) location.reload();
    });
    release();
    document.title = home.title;
    document.head.querySelectorAll('link[rel="stylesheet"]').forEach(el => {
      if (el !== style) el.remove();
    });
    style.media = 'all';
    const arrival = home.head.querySelector('style');
    if (arrival) document.head.append(arrival);
    document.documentElement.classList.add('portal-arrival');
    document.body.replaceChildren(content, player);
    document.body.inert = true;
    await import(/* @vite-ignore */ module);
    try { sessionStorage.removeItem('qua.portal-arrival'); } catch {}
    const finish = () => {
      document.documentElement.classList.remove('portal-arrival','portal-arrival--revealing');
      document.body.inert = false;
    };
    const reveal = () => {
      document.documentElement.classList.add('portal-arrival--revealing');
      content.addEventListener('animationend',event=>{
        if (event.target===content) finish();
      });
      setTimeout(finish,2700);
    };
    const deadline=performance.now()+1800;
    const ready = () => {
      if (document.querySelector<HTMLElement>('#pyramid')?.dataset.sceneReady==='true'
        || performance.now()>deadline) reveal();
      else requestAnimationFrame(ready);
    };
    requestAnimationFrame(ready);
  } catch {
    if (location.pathname===url) location.reload();
    else location.assign(url);
  }
}
