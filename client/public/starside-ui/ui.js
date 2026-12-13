/* Vanilla JS. Load after index.js. All paths resolve relative to this script. */
(() => {
  const root = new URL('.', document.currentScript.src);
  const catalog = window.StarsideIndex;
  function get(id) {
    const key = catalog.items[id] || catalog.components[id] || id;
    const asset = catalog.assets[key];
    if (!asset) throw new Error('Unknown Starside UI asset ' + id);
    return asset;
  }
  function source(id, format = 'svg') {
    return new URL(get(id)[format],root).href;
  }
  function image(id, alt = '', format = 'svg') {
    const asset = get(id);
    const node = new Image(asset.w,asset.h);
    node.alt = alt;
    node.src = source(id,format);
    node.style.maxWidth = '100%';
    node.style.height = 'auto';
    return node;
  }
  function draw(ctx, sheet, id, x, y, scale = 1) {
    const asset = get(id);
    ctx.drawImage(sheet,...asset.atlas.xywh,x,y,asset.w * scale,asset.h * scale);
  }
  function bind(el, family = 'secondary') {
    el.classList.add('sm-control');
    el.dataset.sm = family;
    return el;
  }
  function setState(el,state) {
    if (state === 'disabled') el.disabled = true;
    else {
      el.disabled = false;
      el.dataset.state = state;
      if (el.hasAttribute('aria-pressed')) el.setAttribute('aria-pressed',String(state === 'selected'));
    }
  }
  window.StarsideUI = {get,source,image,draw,bind,setState,root};
})();
