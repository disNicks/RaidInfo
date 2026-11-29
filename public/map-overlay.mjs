const SVG = 'http://www.w3.org/2000/svg';
const MAX_EDGE = 1200;
const OVERLAY_STYLE = ".map-label{fill:#d5dfc9;paint-order:stroke;stroke:#102017;stroke-width:3px;stroke-linejoin:round;opacity:.75;font-weight:600}.marker-text{font-weight:700;text-anchor:middle;dominant-baseline:central}";

export function overlayViewport(map) {
  const [x,y,w,h] = map.viewBox;
  const scale = MAX_EDGE / (1.1 * Math.max(w,h));
  const width = Math.max(1, Math.round(w * 1.1 * scale));
  const height = Math.max(1, Math.round(h * 1.1 * scale));
  const viewWidth = width / scale;
  const viewHeight = height / scale;
  return {
    width, height,
    view:{x:x+(w-viewWidth)/2, y:y+(h-viewHeight)/2, w:viewWidth, h:viewHeight},
  };
}

export function pointOnOverlay(view, x, y) {
  return {x:view.x + view.w * x, y:view.y + view.h * y};
}

async function rasterize({drawing, parts, width, height, view}) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.setAttribute('viewBox', [view.x,view.y,view.w,view.h].join(' '));
  svg.setAttribute('font-family', 'Segoe UI, sans-serif');
  const style = document.createElementNS(SVG, 'style');
  style.textContent = OVERLAY_STYLE;
  svg.append(style, drawing());
  for (const markup of Object.values(parts)) {
    const layer = document.createElementNS(SVG, 'g');
    layer.innerHTML = markup;
    svg.append(layer);
  }
  const source = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([source], {type:'image/svg+xml;charset=utf-8'}));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('Не удалось отрисовать карту для оверлея');
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function startMapOverlay({getFrame, onMark, onQuestConfirm, onQuestToast}) {
  const client = crypto.randomUUID();
  const params = new URLSearchParams({client});
  const events = new EventSource('/api/overlay/events?'+params);
  const frames = new Map();
  let active = false, revision = 0, running = false, queued = false, signature;
  let toastQueue=Promise.resolve();
  const post = (route, query, body, type='image/png') => fetch('/api/overlay/'+route+'?'+query, {
    method:'POST',
    headers:{'X-RaidInfo':'1', ...(body ? {'Content-Type':type} : {})},
    body,
  });

  async function publish() {
    if (!active) return;
    if (running) { queued = true; return; }
    running = true;
    const generation = revision;
    try {
      const frame = await getFrame();
      if (generation !== revision || frame.signature === signature) return;
      const png = await rasterize(frame);
      if (generation !== revision) return;
      const id = crypto.randomUUID();
      frames.set(id, {map:frame.map, mode:frame.mode, floor:frame.floor, view:frame.view});
      if (frames.size > 64) frames.delete(frames.keys().next().value);
      const query = new URLSearchParams({client, id, context:frame.context});
      const response = await post('frame', query, png);
      if (response.ok && generation === revision) signature = frame.signature;
      if (!response.ok) frames.delete(id);
    } catch (error) {
      console.warn('RaidInfo overlay:', error.message);
    } finally {
      running = false;
      if (queued) { queued = false; void publish(); }
    }
  }

  events.addEventListener('preload', () => {
    active = true;
    revision++;
    signature = undefined;
    void publish();
  });
  function deactivate() { active = false; revision++; }
  events.addEventListener('inactive', deactivate);
  events.addEventListener('error', deactivate);
  events.addEventListener('show', publish);
  events.addEventListener('refresh', publish);
  events.addEventListener('mark', event => {
    const {frame, x, y, kind} = JSON.parse(event.data);
    const snapshot = frames.get(frame);
    if (!snapshot) return;
    onMark(snapshot, pointOnOverlay(snapshot.view,x,y), kind);
    void publish();
  });
  events.addEventListener('quest-confirm', async event => {
    if (!active||!onQuestConfirm) return;
    const request=JSON.parse(event.data),generation=revision;
    try {
      const result=await onQuestConfirm(request);
      if (active&&generation===revision)await post('quest-prompt',params,JSON.stringify({id:request.id,...result}),'application/json');
    } catch (error) {
      console.warn('RaidInfo quest confirmation:',error.message);
      if(active&&generation===revision)void post('quest-prompt',params,JSON.stringify({id:request.id,message:'Не удалось подтвердить цель'}),'application/json').catch(()=>{});
    }
  });
  events.addEventListener('quest-toast', event=>{
    if(!active||!onQuestToast)return;
    const notice=JSON.parse(event.data), generation=revision;
    toastQueue=toastQueue.then(async()=>{
      if(!active||generation!==revision)return;
      await onQuestToast(notice,async()=>{
        if(!active||generation!==revision)return null;
        const query=new URLSearchParams({client,token:notice.token});
        const response=await post('quest-capture',query);
        return response.ok?response.json():null;
      });
    }).catch(error=>console.warn('RaidInfo quest notification:',error.message));
  });
  const claim = () => { void post('active', params).catch(() => {}); };
  events.addEventListener('open', () => { if (document.hasFocus()) claim(); });
  window.addEventListener('focus', claim);
  return publish;
}
