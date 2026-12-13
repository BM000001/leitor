'use strict';
const $=s=>document.querySelector(s), view=$('#view'), audio=$('#audio'), player=$('#player');
const demo={version:1,title:'Nossa saga',description:'Um espaço para ler, escutar e explorar a história.',chapters:[{id:'demo',title:'Capítulo demonstrativo',blocks:[{type:'text',text:'Este texto é uma demonstração do leitor, não um trecho oficial da obra.'},{type:'text',text:'As luzes da cidade atravessavam a janela. Lá embaixo, o mundo seguia seu ritmo, indiferente às histórias que começavam naquela noite.'}],annexes:['demo-anexo']}],annexes:[{id:'demo-anexo',title:'O universo da história',blocks:[{type:'text',text:'Aqui aparecerão os aprofundamentos e referências reais relacionados aos capítulos.'}]}]};
let book=demo, state={theme:'light',font:20,chapter:null,positions:{},times:{},done:[],playing:null}, db, active=null, activeAudio=null, restoring=false, saveTimer, storageReady=false, importing=false;
let generation, stale = false;
history.scrollRestoration = 'manual';
function el(tag,txt,cls){const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n}
function link(txt,href,cls){const a=el('a',txt,cls);a.href=href;return a}
function route(){return location.hash.slice(1)||'inicio'}
function asset(s,kind){return typeof s==='string'&& (kind==='image'?/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i:/^data:audio\/(mpeg|mp3|mp4|aac|ogg|wav|webm|x-wav);base64,[A-Za-z0-9+/=]+$/i).test(s)}
function external(s){try{return ['https:','http:'].includes(new URL(s).protocol)}catch{return false}}
function validate(b){if(!b||b.version!==1||typeof b.title!=='string'||!Array.isArray(b.chapters)||!b.chapters.length||!Array.isArray(b.annexes))throw Error('Formato de acervo inválido.');const validId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x)&&!['__proto__','constructor','prototype'].includes(x);for(const list of [b.chapters,b.annexes]){const ids=new Set();for(const i of list){if(!i||!validId(i.id)||ids.has(i.id)||typeof i.title!=='string'||!Array.isArray(i.blocks))throw Error('Item inválido ou ID duplicado.');ids.add(i.id);for(const block of i.blocks){if(!block||!((block.type==='text'&&typeof block.text==='string')||(block.type==='image'&&asset(block.src,'image')&&typeof block.alt==='string')||(block.type==='link'&&external(block.url)&&typeof block.text==='string')))throw Error('Bloco inválido.');}if(i.audio!==undefined&&!asset(i.audio,'audio'))throw Error('Áudio inválido.');if(i.annexes!==undefined&&(!Array.isArray(i.annexes)||i.annexes.some(id=>!b.annexes.some(a=>a.id===id))))throw Error('Referência a anexo inválida.');}}return b}
class StaleAcervoError extends Error {
  constructor() {
    super('O acervo foi substituído em outra aba. Recarregue esta página.');
  }
}

function openDB() {
  return new Promise((resolve, reject) => {
    // A versão antiga gravava sem verificar geração. A atualização exige seu fechamento.
    const request = indexedDB.open('leitor-v1', 2);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Feche as outras abas do Leitor e recarregue para atualizar.'));
    };
    request.onupgradeneeded = () => {
      const store = !request.result.objectStoreNames.contains('data')
        ? request.result.createObjectStore('data')
        : request.transaction.objectStore('data');
      store.put(0, 'generation');
    };
    request.onsuccess = () => {
      const connection = request.result;
      if (blocked) {
        connection.close();
        return;
      }
      connection.onversionchange = () => {
        connection.close();
        flagStale('O armazenamento foi atualizado em outra aba. Recarregue esta página.');
      };
      resolve(connection);
    };
    request.onerror = () => reject(request.error);
  });
}

function readSnapshot(...keys) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('data');
    const store = transaction.objectStore('data');
    const requests = keys.map(key => store.get(key));
    transaction.oncomplete = () => resolve(requests.map(request => request.result));
    transaction.onabort = () => reject(transaction.error);
  });
}

function writeAcervo(nextState, nextBook) {
  const expectedGeneration = generation;
  const snapshot = structuredClone(nextState);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('data', 'readwrite');
    const store = transaction.objectStore('data');
    const current = store.get('generation');
    let failure;
    let committedGeneration = expectedGeneration;

    transaction.oncomplete = () => resolve(committedGeneration);
    transaction.onabort = () => reject(failure || transaction.error || new Error('Gravação interrompida.'));

    current.onsuccess = () => {
      try {
        if (current.result !== expectedGeneration) throw new StaleAcervoError();
        if (nextBook) {
          committedGeneration++;
          store.put(nextBook, 'book');
          store.put(committedGeneration, 'generation');
        }
        store.put(snapshot, 'state');
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
  });
}

function notice(message) { $('#status').textContent = message; }

function flagStale(message) {
  stale = true;
  clearTimeout(saveTimer);
  saveTimer = null;
  $('#import').disabled = true;
  $('#backup').disabled = true;
  $('#storage-warning').textContent = message;
  notice(message);
}

function saveState() {
  return writeAcervo(state).catch(error => {
    if (error instanceof StaleAcervoError) flagStale(error.message);
    else notice('Falha ao salvar. Exporte um backup.');
  });
}

function save() {
  if (!storageReady || stale || importing || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (storageReady && !stale && !importing) saveState();
  }, 250);
}

function bootState(saved, collection, defaults = {theme: 'light', font: 20}) {
  const ids = new Set(collection.chapters.map(chapter => chapter.id));
  const restored = {
    theme: defaults.theme, font: defaults.font, chapter: null,
    positions: {}, times: {}, done: [], playing: null,
  };
  if (['light', 'dark', 'sepia'].includes(saved?.theme)) restored.theme = saved.theme;
  if (Number.isFinite(saved?.font)) restored.font = Math.min(30, Math.max(16, saved.font));
  if (ids.has(saved?.chapter)) restored.chapter = saved.chapter;
  if (Array.isArray(saved?.done)) restored.done = saved.done.filter(id => ids.has(id));
  for (const key of ['positions', 'times']) {
    for (const [id, value] of Object.entries(saved?.[key] || {})) {
      if (ids.has(id) && Number.isFinite(value) && value >= 0) restored[key][id] = value;
    }
  }
  return restored;
}

function prefs(){document.documentElement.dataset.theme=state.theme;document.documentElement.style.setProperty('--size',state.font+'px');$('#theme').value=state.theme;$('#fontSize').value=state.font}
function entry(title,desc,href){const a=link('',href,'entry'), wrap=el('div');wrap.append(el('strong',title),el('small',desc));a.append(wrap,el('span','›','arrow'));return a}
function header(k,title,desc){view.append(el('div',k,'eyebrow'),el('h1',title));if(desc)view.append(el('p',desc,'muted'))}
function blocks(container,items){for(const b of items){if(b.type==='text')container.append(el('p',b.text));else if(b.type==='image'){const f=el('figure'),img=el('img');img.src=b.src;img.alt=b.alt;f.append(img);if(b.caption)f.append(el('figcaption',b.caption));container.append(f)}else if(b.type==='link'){const p=el('p'),a=link(b.text,b.url);a.target='_blank';a.rel='noopener noreferrer';p.append(a);container.append(p)}}}
function rememberPosition(){if(active&&!restoring){state.positions[active]=window.scrollY;save()}}
function render(){rememberPosition();active=null;restoring=true;view.replaceChildren();let r=route(), [page,id]=r.split('/');view.dataset.page=page;document.querySelectorAll('nav a').forEach(a=>{const p=a.hash.slice(1);if(p===page||p==='capitulos'&&page==='ler'||p==='anexos'&&page==='anexo')a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
if(page==='inicio'){header('Biblioteca pessoal',book.title,book.description);const c=book.chapters.find(x=>x.id===state.chapter)||book.chapters[0],h=el('section',undefined,'hero');h.append(el('div','Continue a história','eyebrow'),el('h2',c.title));const pr=el('div',undefined,'progress'),bar=el('span');bar.style.width=100*book.chapters.filter(x=>state.done.includes(x.id)).length/book.chapters.length+'%';pr.append(bar);h.append(pr,el('p',book.chapters.filter(x=>state.done.includes(x.id)).length+' de '+book.chapters.length+' capítulos concluídos','muted'),link('Continuar leitura','#ler/'+c.id,'primary'));view.append(h,entry('Capítulos','Leia no seu ritmo','#capitulos'),entry('Audiolivro','Escute a narrativa','#audio'),entry('Anexos','Explore os conhecimentos','#anexos'))}
else if(page==='capitulos'){header('A história','Capítulos');book.chapters.forEach((c,i)=>view.append(entry(c.title,(state.done.includes(c.id)?'Concluído · ':'')+'Capítulo '+(i+1),'#ler/'+c.id)))}
else if(page==='ler'){const c=book.chapters.find(x=>x.id===id);if(!c){view.append(link('Voltar aos capítulos','#capitulos'))}else{active=c.id;state.chapter=c.id;save();view.append(link('‹ Todos os capítulos','#capitulos'));const i=book.chapters.indexOf(c);header('Capítulo '+(i+1),c.title);const article=el('article',undefined,'reader');blocks(article,c.blocks);view.append(article);if(c.annexes?.length){view.append(el('h2','Aprofundamento'));for(const a of book.annexes.filter(a=>c.annexes.includes(a.id)))view.append(entry(a.title,'Anexo','#anexo/'+a.id))}const done=el('button',state.done.includes(c.id)?'Marcar como não concluído':'Concluir capítulo');done.onclick=()=>{state.done=state.done.includes(c.id)?state.done.filter(x=>x!==c.id):[...state.done,c.id];save();done.textContent=state.done.includes(c.id)?'Marcar como não concluído':'Concluir capítulo'};view.append(done);const pager=el('div',undefined,'pager');if(i>0)pager.append(link('‹ Anterior','#ler/'+book.chapters[i-1].id));if(i+1<book.chapters.length)pager.append(link('Próximo ›','#ler/'+book.chapters[i+1].id));view.append(pager)}}
else if(page==='audio'){header('Escuta','Audiolivro','Os capítulos narrados estarão disponíveis aqui.');book.chapters.forEach(c=>{const row=el('div',undefined,'entry'),wrap=el('div');wrap.append(el('strong',c.title),el('small',c.audio?'Narração disponível':'Narração ainda não importada'));row.append(wrap);if(c.audio){const b=el('button','Escutar');b.onclick=()=>play(c);row.append(b)}view.append(row)})}
else if(page==='anexos'){header('Conhecimento','Anexos','Aprofundamento opcional, fora da narrativa.');if(!book.annexes.length)view.append(el('p','Nenhum anexo disponível.'));book.annexes.forEach(a=>view.append(entry(a.title,'Aprofundamento','#anexo/'+a.id)))}
else if(page==='anexo'){const a=book.annexes.find(x=>x.id===id);view.append(link('‹ Todos os anexos','#anexos'));if(a){header('Aprofundamento',a.title);const article=el('article',undefined,'reader');blocks(article,a.blocks);view.append(article)}}
else{view.append(link('Voltar ao início','#inicio'))}
const target=active?Number(state.positions[active])||0:0;requestAnimationFrame(()=>{window.scrollTo(0,target);restoring=false});}
function play(c){if(activeAudio===c.id){audio.play().catch(()=>notice('Toque no controle de áudio para iniciar.'));return}if(activeAudio)state.times[activeAudio]=audio.currentTime;audio.pause();activeAudio=c.id;state.playing=c.id;player.hidden=false;$('#nowPlaying').textContent=c.title;audio.src=c.audio;audio.playbackRate=Number($('#speed').value);audio.onloadedmetadata=()=>{const t=state.times[c.id]||0;if(Number.isFinite(audio.duration)&&t<audio.duration)audio.currentTime=t};audio.play().catch(()=>notice('Toque no controle de áudio para iniciar.'));save()}
audio.addEventListener('timeupdate',()=>{if(activeAudio){state.times[activeAudio]=audio.currentTime;save()}});$('#speed').onchange=()=>audio.playbackRate=Number($('#speed').value);
$('#settings').onclick=()=>$('#prefs').showModal();$('#theme').onchange=e=>{state.theme=e.target.value;prefs();save()};$('#fontSize').oninput=e=>{state.font=Number(e.target.value);prefs();save()};
$('#import').onchange = async event => {
  const input = event.target;
  const file = input.files[0];
  if (!file || importing) return;
  importing = true;
  try {
    if (stale) throw new StaleAcervoError();
    if (!storageReady) throw new Error('Armazenamento indisponível ou recuperação incompleta.');
    if (file.size > 100 * 1024 * 1024) throw new Error('Limite de 100 MB por pacote.');
    const data = JSON.parse(await file.text());
    const nextBook = validate(data?.book || data);
    if (!confirm('Substituir o acervo atual? Exporte um backup antes se necessário.')) return;
    const nextState = bootState(data.book ? data.state : null, nextBook, state);

    clearTimeout(saveTimer);
    saveTimer = null;
    generation = await writeAcervo(nextState, nextBook);

    audio.onloadedmetadata = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    activeAudio = null;
    player.hidden = true;
    active = null;
    book = nextBook;
    state = nextState;
    prefs();
    if (location.hash === '#inicio') render();
    else location.hash = 'inicio';
    notice('Acervo importado com sucesso.');
  } catch (error) {
    if (error instanceof StaleAcervoError) flagStale(error.message);
    notice('Importação não concluída: ' + error.message);
  } finally {
    importing = false;
    input.value = '';
    save();
  }
};

$('#backup').onclick = async () => {
  if (!storageReady || stale || importing) {
    notice('Backup indisponível: recarregue ou aguarde a importação.');
    return;
  }
  const expectedGeneration = generation;
  const snapshot = {book, state: structuredClone(state)};
  try {
    const [current] = await readSnapshot('generation');
    if (current !== expectedGeneration) throw new StaleAcervoError();
    const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot)], {type: 'application/json'}));
    const anchor = el('a');
    anchor.href = url;
    anchor.download = 'leitor-backup.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    if (error instanceof StaleAcervoError) flagStale(error.message);
    else notice('Não foi possível exportar o backup: ' + error.message);
  }
};

window.addEventListener('pagehide', () => {
  if (active && !restoring) state.positions[active] = window.scrollY;
  if (activeAudio) state.times[activeAudio] = audio.currentTime;
  if (storageReady && !stale && !importing) saveState();
});
window.addEventListener('hashchange', () => {
  render();
  view.focus({preventScroll: true});
});
window.addEventListener('scroll', rememberPosition, {passive: true});

(async () => {
  try {
    db = await openDB();
    const [storedBook, storedState, storedGeneration] = await readSnapshot('book', 'state', 'generation');
    if (!Number.isSafeInteger(storedGeneration) || storedGeneration < 0) {
      throw new Error('Geração do acervo inválida.');
    }
    if (storedBook !== undefined) book = validate(storedBook);
    state = bootState(storedState, book);
    generation = storedGeneration;
    storageReady = true;
  } catch (error) {
    flagStale('Acervo não recuperado. Nenhum dado será sobrescrito. ' + error.message);
  }
  prefs();
  render();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => notice('Modo offline indisponível neste navegador.'));
  }
})();
