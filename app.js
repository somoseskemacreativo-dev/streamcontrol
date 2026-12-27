'use strict';
const $=s=>document.querySelector(s), KEY='streamcontrol.v1', enc=new TextEncoder(), dec=new TextDecoder();
const defaults=['Netflix','HBO / Max','Prime Video','Spotify','ChatGPT'];
let db=null, cryptoKey=null, salt=null, tab='active', filter='all', search='', serviceFilter='', installEvent, toastTimer, writeQueue=Promise.resolve();
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const b64=a=>btoa(Array.from(new Uint8Array(a),x=>String.fromCharCode(x)).join(''));
const un64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const utc=s=>Date.parse(s+'T00:00:00Z');
const add=(s,n)=>new Date(utc(s)+n*86400000).toISOString().slice(0,10);
const diff=(a,b)=>Math.round((utc(a)-utc(b))/86400000);
const fmt=s=>s?new Intl.DateTimeFormat('es',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(utc(s))):'—';
// La ausencia de un plazo significa exactamente lo que significaba en la versión inicial.
const DEFAULT_TERM = {value:30, unit:'days'};
const SUPPLIER_NOTICE = 7;

function termEnd(start, term = DEFAULT_TERM) {
  if (term.unit === 'days') return add(start,term.value);
  // Se conserva el día inicial o el último día disponible, incluso en febrero.
  const date = new Date(utc(start));
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth()+term.value,1);
  const last = new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
  date.setUTCDate(Math.min(day,last));
  return date.toISOString().slice(0,10);
}
function termLabel(term = DEFAULT_TERM) {
  const unit = term.unit === 'months' ? ['mes','meses'] : ['día','días'];
  return `${esc(term.value)} ${unit[term.value === 1 ? 0 : 1]}`;
}
const expires = r => add(termEnd(r.start,r.term),r.extra || 0);
const supplierEnd = s => s?.term && s.start ? termEnd(s.start,s.term) : null;

// El cambio de día solo cambia la vista. No reescribir la bóveda por abrirla o consultarla.
function archivedAt(r) {
  if (r.archived) return r.archived;
  const limit = add(expires(r),4);
  return today() >= limit ? limit : null;
}
function supplierNotice(r) {
  const end = supplierEnd(r.supplier);
  if (!end || archivedAt(r)) return null;
  const days = diff(end,today());
  if (days > SUPPLIER_NOTICE) return null;
  const text = days < 0 ? `Venció hace ${-days} ${days === -1 ? 'día' : 'días'}` :
    days === 0 ? 'Vence hoy' : `Vence en ${days} ${days === 1 ? 'día' : 'días'}`;
  return {days,text};
}

function validPhone(phone) {
  return /^[1-9]\d{6,14}$/.test(phone);
}
function phoneLink(phone, who) {
  if (!validPhone(phone)) return esc(phone);
  return `<a class="contact whatsapp" href="https://wa.me/${phone}" target="_blank" rel="noopener noreferrer"
    aria-label="Abrir WhatsApp del ${who} +${phone}">+${phone}</a>`;
}
function webLink(raw) {
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (['https:','http:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {}
  return '';
}
function supplierContact(s) {
  const link = webLink(s.url);
  return [
    s.name ? `<strong>${esc(s.name)}</strong>` : '',
    s.phone ? phoneLink(s.phone,'proveedor') : '',
    link ? `<a class="contact" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Abrir enlace ↗</a>` : ''
  ].filter(Boolean).join(' ');
}
function state(r){if(archivedAt(r))return 'archived';const n=diff(expires(r),today());return n<0?'late':n===0?'today':n<=db.warn?'soon':'ok'}
function status(r){let n=diff(expires(r),today());return ({archived:'Archivada',late:`Vencida · ${-n} d`,today:'Vence hoy',soon:`Vence en ${n} d`,ok:`Activa · ${n} d`})[state(r)]}

async function derive(password,s){let base=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt:s,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
// Cada ventana comprueba que el contenido de partida sigue siendo el mismo al escribir.
let loadedVault = null, writing = false;
const conflictMessage = 'Otra ventana cambió la bóveda. No se guardó este cambio. Vuelve a desbloquear para ver la última versión.';
function writeVault(expected,raw) {
  function commit() {
    if (localStorage.getItem(KEY) !== expected) throw Error(conflictMessage);
    localStorage.setItem(KEY,raw);
    loadedVault = raw;
  }
  return navigator.locks ? navigator.locks.request(KEY,commit) : commit();
}
function save() {
  const snapshot=JSON.stringify(db), k=cryptoKey, s=b64(salt), expected=loadedVault;
  writeQueue=writeQueue.catch(()=>{}).then(async()=>{
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},k,enc.encode(snapshot));
    await writeVault(expected,JSON.stringify({v:1,salt:s,iv:b64(iv),data:b64(cipher)}));
  });
  return writeQueue;
}
function toast(msg){$('#toast').textContent=msg;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3500)}
async function mutate(fn) {
  if (writing) return false;
  const before=JSON.stringify(db);
  writing=true;
  try {
    fn();
    if (JSON.stringify(db)!==before) await save();
  } catch(err) {
    db=JSON.parse(before);
    const message=err.message===conflictMessage ? conflictMessage : 'No se pudo guardar. Revisa el espacio disponible.';
    if ($('#modal').open) $('#save-error').textContent=message;
    else toast(message);
    return false;
  } finally {
    writing=false;
  }
  render();
  return true;
}
function gate(){const exists=!!localStorage.getItem(KEY);$('#gate-title').textContent=exists?'Desbloquea tu bóveda':'Tu negocio, al día.';$('#gate-copy').textContent=exists?'Introduce tu contraseña maestra para continuar.':'Crea una contraseña maestra para proteger tus datos en este dispositivo.';$('#confirm-wrap').hidden=exists;$('#master-confirm').required=!exists;$('#unlock-btn').textContent=exists?'Desbloquear':'Crear bóveda';$('#master').value='';$('#master-confirm').value='';$('#gate-error').textContent='';$('#gate').hidden=false;$('#app').hidden=true;$('#view').replaceChildren();$('#modal-body').replaceChildren()}
$('#unlock-form').addEventListener('submit',async e=>{e.preventDefault();let p=$('#master').value;const btn=$('#unlock-btn');btn.disabled=true;$('#gate-error').textContent='';try{if(!crypto.subtle)throw Error('Abre la aplicación por HTTPS o localhost.');let raw=localStorage.getItem(KEY);loadedVault=raw;if(raw){let o=JSON.parse(raw);salt=un64(o.salt);cryptoKey=await derive(p,salt);db=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(o.iv)},cryptoKey,un64(o.data))));if(!Array.isArray(db.sales)||!Array.isArray(db.services))throw Error('Respaldo incompatible.')}else{if(p!==$('#master-confirm').value)throw Error('Las contraseñas no coinciden.');salt=crypto.getRandomValues(new Uint8Array(16));cryptoKey=await derive(p,salt);db={services:[...defaults],warn:3,sales:[]};await save()}$('#master').value='';$('#master-confirm').value='';$('#gate').hidden=true;$('#app').hidden=false;tab='active';filter='all';search='';serviceFilter='';render()}catch(err){db=null;cryptoKey=null;salt=null;$('#gate-error').textContent=err.message===conflictMessage||err.message==='Las contraseñas no coinciden.'||err.message.startsWith('Abre')?err.message:'No se pudo desbloquear. Verifica la contraseña, el respaldo o el almacenamiento.'}finally{btn.disabled=false}});
$('#lock').onclick=async()=>{try{await writeQueue}catch{};if($('#modal').open)$('#modal').close();db=null;loadedVault=null;cryptoKey=null;salt=null;gate()};
function render(){if(!db)return;$('#today').textContent=fmt(today());$('#page-title').textContent=({active:'Vencimientos',history:'Historial',stats:'Estadísticas',settings:'Ajustes'})[tab];document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('selected',b.dataset.tab===tab));if(tab==='active'||tab==='history')renderList();else if(tab==='stats')renderStats();else renderSettings()}
function alertPanel(active) {
  const due=active.filter(r=>supplierNotice(r));
  if (!due.length && filter!=='supplier') return '';
  const urgent=due.filter(r=>supplierNotice(r).days<=0).length;
  return `<button class="purchase-alert ${urgent?'urgent':''}" data-filter="${filter==='supplier'?'all':'supplier'}"
      aria-pressed="${filter==='supplier'}">
    <span><strong>Compras a proveedores · ${due.length}</strong>
    <small>${urgent ? `${urgent} vencidas o con vencimiento hoy. ` : ''}Avisos desde ${SUPPLIER_NOTICE} días antes.</small></span>
    <b>${filter==='supplier'?'Ver todas':'Revisar'} →</b>
  </button>`;
}
function renderList() {
  const active=db.sales.filter(r=>!archivedAt(r)), history=db.sales.length-active.length;
  if (filter==='supplier' && !active.some(r=>supplierNotice(r))) filter='all';
  const upcoming=active.filter(r=>['soon','today'].includes(state(r))).length;
  const late=active.filter(r=>state(r)==='late').length;
  const metrics=[['all','En control',active.length,''],['ok','Al día',active.length-upcoming-late,''],
    ['soon','Por vencer / hoy',upcoming,'soon'],['late','Vencidas',late,'late']];
  const dashboard=tab==='active' ? `<div class="metrics">${metrics.map(([id,label,n,cls])=>`
    <button class="metric ${cls} ${filter===id?'current':''}" data-filter="${id}">
      <strong>${n}</strong><span>${label}</span>
    </button>`).join('')}</div>${alertPanel(active)}` :
    `<div class="panel"><h3>${history} ciclos archivados</h3>
      <p class="muted small">Las ventas salen del control el cuarto día posterior al vencimiento. Su historial se conserva.</p></div>`;
  $('#view').innerHTML=dashboard+`<div class="toolbar">
    <input id="search" aria-label="Buscar" placeholder="Cliente, cuenta, perfil o proveedor" value="${esc(search)}">
    <select id="service-filter" aria-label="Filtrar servicio"><option value="">Todos los servicios</option>
    ${db.services.map(s=>`<option ${s===serviceFilter?'selected':''}>${esc(s)}</option>`).join('')}</select></div><div id="sales"></div>`;
  drawSales();
  $('#search').oninput=e=>{search=e.target.value;drawSales()};
  $('#service-filter').onchange=e=>{serviceFilter=e.target.value;drawSales()};
}
function drawSales() {
  let rows=db.sales.filter(r=>!!archivedAt(r)===(tab==='history'));
  if (tab==='active'&&filter!=='all') {
    rows=rows.filter(r=>filter==='supplier' ? !!supplierNotice(r) :
      filter==='soon' ? ['soon','today'].includes(state(r)) : state(r)===filter);
  }
  if (serviceFilter) rows=rows.filter(r=>r.service===serviceFilter);
  const q=search.trim().toLowerCase(), digits=q.replace(/\D/g,'');
  if (q) rows=rows.filter(r=>[r.name,r.phone,r.account,r.profile,r.service,r.supplier?.name,r.supplier?.phone,r.supplier?.url]
    .some(x=>String(x||'').toLowerCase().includes(q)) || (digits && (r.phone.includes(digits)||r.supplier?.phone?.includes(digits))));
  rows.sort((a,b)=>tab==='history' ? archivedAt(b).localeCompare(archivedAt(a)) :
    filter==='supplier' ? supplierEnd(a.supplier).localeCompare(supplierEnd(b.supplier)) : expires(a).localeCompare(expires(b)));
  $('#sales').innerHTML=rows.length ? rows.map(card).join('') :
    `<div class="empty"><h3>${tab==='history'?'Sin registros archivados':'No hay ventas en esta vista'}</h3>
      <p>${tab==='history'?'Los ciclos vencidos aparecerán aquí automáticamente.':'Agrega una venta o cambia los filtros.'}</p></div>`;
}
function supplierPanel(r) {
  const s=r.supplier;
  if (!s) return '';
  const end=supplierEnd(s), notice=supplierNotice(r);
  return `<section class="purchase ${notice ? notice.days<=0?'urgent':'upcoming' : ''}">
    <div class="purchase-contact"><span class="kicker">Proveedor</span>${supplierContact(s)}</div>
    ${end?`<div class="purchase-period">
      <span>Compra de ${termLabel(s.term)} · Vence el <b>${fmt(end)}</b></span>
      ${notice?`<strong class="due">${notice.text}</strong>`:''}
    </div>`:''}
    ${!archivedAt(r)?`<button class="secondary" data-id="${esc(r.id)}" data-action="supplier">${end?'Renovar proveedor':'+ Vigencia'}</button>`:''}
  </section>`;
}
function card(r) {
  const id=esc(r.id);
  return `<article class="sale ${state(r)}">
    <div class="client-record">
      <div class="sale-top"><span class="sale-title">${esc(r.service)}</span>
        <span class="type">${esc(r.type)}${r.profile?' · '+esc(r.profile):''}</span></div>
      <div class="sale-info">
        <span><b>Cliente:</b> ${esc(r.name)} ${phoneLink(r.phone,'cliente')}</span>
        <span><b>Entrega:</b> ${fmt(r.start)}</span>
        <span><b>Vence:</b> ${fmt(expires(r))} · ${termLabel(r.term)}</span>
        ${r.extra?`<span><b>Compensación:</b> +${r.extra} d</span>`:''}
      </div>
    </div>
    <span class="status ${state(r)}">${status(r)}</span>
    ${supplierPanel(r)}
    <div class="actions">
      <button class="wa" data-action="wa" data-id="${id}">Avisar al cliente</button>
      ${!archivedAt(r)?`
        <button class="secondary" data-action="extra" data-id="${id}">+ Días</button>
        <button class="secondary" data-action="edit" data-id="${id}">Editar</button>
        ${!r.supplier?`<button class="secondary" data-action="supplier" data-id="${id}">+ Proveedor</button>`:''}`:''}
      <button class="secondary" data-action="renew" data-id="${id}">Renovar cliente</button>
      <button class="plain" data-action="detail" data-id="${id}">Ver datos</button>
    </div>
  </article>`;
}
function openModal(title,html){$('#modal-title').textContent=title;$('#modal-body').innerHTML=html+'<p class="error" id="save-error" role="alert"></p>';$('#modal').showModal();$('#modal').scrollTop=0}
$('#close-modal').onclick=()=>$('#modal').close();$('#modal').addEventListener('close',()=>$('#modal-body').replaceChildren());
function termFields(prefix,label,term,required) {
  const unit=term?.unit || (prefix==='client'?'days':'months');
  return `<div class="term-field"><label for="${prefix}-value">${label}</label>
    <div class="term-pair">
      <input id="${prefix}-value" name="${prefix}Value" type="number" inputmode="numeric"
        min="1" step="1" value="${esc(term?.value)}" placeholder="Cantidad" ${required?'required':''}>
      <select name="${prefix}Unit" aria-label="Unidad de ${label.toLowerCase()}">
        <option value="days" ${unit==='days'?'selected':''}>Días</option>
        <option value="months" ${unit==='months'?'selected':''}>Meses</option>
      </select>
    </div></div>`;
}
function readTerm(f,prefix,required) {
  const raw=f.elements[prefix+'Value'].value;
  if (!required && raw==='') return null;
  const unit=f.elements[prefix+'Unit'].value, value=Number(raw);
  const max=unit==='months' ? 1200 : 36525;
  if (!Number.isInteger(value) || value<1 || value>max) {
    throw Error(`Indica una duración entre 1 y ${max} ${unit==='months'?'meses':'días'}.`);
  }
  return {value,unit};
}
function supplierFields(s={},renew=false) {
  const end=supplierEnd(s);
  const start=renew ? (end>today()?end:today()) : s.start||'';
  return `<div class="form-grid supplier-fields">
    <label class="full">Nombre del proveedor
      <input name="supplierName" value="${esc(s.name)}" maxlength="100" placeholder="Ej. Distribuidor X"></label>
    <label>WhatsApp del proveedor
      <input name="supplierPhone" value="${esc(s.phone)}" type="tel" placeholder="+58 412 1234567"></label>
    <label>Enlace del proveedor
      <input name="supplierUrl" value="${esc(s.url)}" type="text" inputmode="url" maxlength="2048" placeholder="https://…"></label>
    <p class="muted small full">Puedes usar el enlace si el proveedor no tiene WhatsApp.</p>
    <label>Inicio de la compra
      <input name="supplierStart" value="${esc(start)}" type="date" min="2000-01-01" max="2199-12-31"></label>
    ${termFields('supplier','Duración comprada',s.term,renew)}
  </div>
  <div id="provider-preview" class="preview supplier-preview" aria-live="polite"></div>`;
}
function supplierDates(f,required,delivery) {
  const term=readTerm(f,'supplier',required);
  const start=f.elements.supplierStart.value;
  if (!term && start) throw Error('Indica cuánto dura la compra al proveedor.');
  return term ? {start:start||(required?today():delivery||f.elements.start?.value||today()),term} : {};
}
function previewSupplier(f,required,delivery) {
  const preview=$('#provider-preview');
  try {
    const dates=supplierDates(f,required,delivery), end=supplierEnd(dates);
    preview.textContent=end ?
      `Inicio ${fmt(dates.start)} · Vence ${fmt(end)} · Aviso desde ${fmt(add(end,-SUPPLIER_NOTICE))}` :
      'Añade la duración para recibir un aviso en Control 7 días antes. Si omites el inicio, se usará la fecha de entrega o, si no está disponible, hoy.';
  } catch(err) {preview.textContent=err.message}
}
function readSupplier(f,required,delivery) {
  const name=f.elements.supplierName.value.trim();
  const raw=f.elements.supplierPhone.value.trim();
  const phone=raw.replace(/\D/g,'');
  if (raw && (!/^\+?[\d\s().-]+$/.test(raw) || !validPhone(phone))) {
    throw Error('Revisa el WhatsApp del proveedor. Usa el código de país, sin cero inicial.');
  }
  const input=f.elements.supplierUrl.value.trim();
  const url=input ? webLink(/^[a-z][\w+.-]*:/i.test(input) ? input : 'https://'+input) : '';
  if (input && !url) throw Error('Indica un enlace web válido del proveedor (https://…).');
  const dates=supplierDates(f,required,delivery);
  return name || phone || url || dates.term ? {name,phone,url,...dates} : null;
}

// Solo las acciones explícitas del proveedor modifican el ciclo de compra, nunca la venta.
function supplierForm(r) {
  const renew=!!supplierEnd(r.supplier);
  openModal(renew?'Renovar proveedor':'Agregar proveedor',`
    <form id="purchase-form">
      <p class="context-note">${esc(r.service)} · ${esc(r.name)} ${phoneLink(r.phone,'cliente')}<br>
        El cliente mantiene su vencimiento del <b>${fmt(expires(r))}</b>.</p>
      ${supplierFields(r.supplier,renew)}
      <p class="error" role="alert" id="purchase-error"></p>
      <div class="form-actions"><button type="button" class="ghost" data-close>Cancelar</button>
        <button class="primary">${renew?'Guardar renovación':'Guardar proveedor'}</button></div>
    </form>`);
  const f=$('#purchase-form');
  f.oninput=()=>previewSupplier(f,renew,r.start);
  f.oninput();
  f.onsubmit=async e=>{
    e.preventDefault();
    let supplier;
    try {
      supplier=readSupplier(f,renew,r.start);
      if (!supplier) throw Error('Agrega los datos del proveedor o la duración de la compra.');
      if (renew && supplierEnd(supplier)<=supplierEnd(r.supplier)) {
        throw Error('El nuevo vencimiento debe ser posterior al actual. Para corregir una fecha usa Editar.');
      }
    } catch(err) {$('#purchase-error').textContent=err.message;return}
    const btn=f.querySelector('.primary');
    btn.disabled=true;
    const ok=await mutate(()=>{
      const record=db.sales.find(row=>row.id===r.id);
      if (renew) record.supplierHistory=[...(record.supplierHistory||[]),record.supplier];
      record.supplier=supplier;
    });
    if (ok) {
      $('#modal').close();
      toast(renew?'Compra renovada. El plazo del cliente sigue igual.':'Proveedor guardado');
    } else btn.disabled=false;
  };
}

function saleForm(r=null,renew=false) {
  const base=r||{}, extra=r&&!renew?r.extra:0;
  const start=renew ? (archivedAt(r)||diff(today(),expires(r))>=0 ? today() : expires(r)) : base.start||today();
  openModal(renew?'Renovar cliente':r?'Editar venta':'Nueva venta',`
    <form id="sale-form">
      <div class="form-grid">
        <label>Servicio<select name="service" required>
          ${db.services.map(s=>`<option ${s===base.service?'selected':''}>${esc(s)}</option>`).join('')}
        </select></label>
        <label>Tipo de acceso<select name="type">
          <option ${base.type==='Perfil'?'selected':''}>Perfil</option>
          <option ${base.type==='Cuenta completa'?'selected':''}>Cuenta completa</option>
        </select></label>
        <label class="full" id="profile-wrap">Nombre del perfil (opcional)<input name="profile" value="${esc(base.profile)}" maxlength="80"></label>
        <label>Cliente (opcional)<input name="name" value="${esc(base.name)}" maxlength="100"></label>
        <label>WhatsApp del cliente<input name="phone" type="tel" placeholder="+58 412 1234567" value="${esc(base.phone)}" required></label>
        <label class="full">Cuenta / correo<input name="account" value="${esc(base.account)}" required maxlength="250" autocomplete="off"></label>
        <label class="full">Contraseña<input name="password" value="${esc(base.password)}" required type="password" maxlength="500" autocomplete="new-password"></label>
        <label>Fecha de entrega<input type="date" name="start" min="2000-01-01" max="2099-12-31" required value="${esc(start)}"></label>
        ${termFields('client','Duración del cliente',base.term||DEFAULT_TERM,true)}
      </div>
      <div class="preview" id="expiry-preview" aria-live="polite"></div>
      <details class="supplier-section" ${base.supplier?'open':''}>
        <summary>Proveedor y compra <span>Opcional</span></summary>
        ${supplierFields(base.supplier)}
      </details>
      <p class="error" id="form-error" role="alert"></p>
      <div class="form-actions">
        <button type="button" class="ghost" data-close>Cancelar</button>
        <button class="primary">${renew?'Registrar renovación':'Guardar venta'}</button>
      </div>
    </form>`);
  const f=$('#sale-form');
  function preview(){
    const date=f.elements.start.value;
    $('#profile-wrap').hidden=f.elements.type.value!=='Perfil';
    try {
      const term=readTerm(f,'client',true);
      $('#expiry-preview').textContent=date ?
        `Cliente · Vence ${fmt(add(termEnd(date,term),extra))} · ${termLabel(term)}${extra?' + '+extra+' de compensación':''}` : '';
    } catch(err) {$('#expiry-preview').textContent=err.message}
    previewSupplier(f,false);
  }
  f.oninput=preview;
  preview();
  f.onsubmit=async e=>{
    e.preventDefault();
    const fields=Object.fromEntries(new FormData(f));
    const o={service:fields.service,type:fields.type,profile:fields.type==='Perfil'?fields.profile:'',
      phone:fields.phone.replace(/\D/g,''),name:fields.name.trim(),account:fields.account.trim(),
      password:fields.password,start:fields.start};
    let supplier, term;
    try {
      if (!validPhone(o.phone)) throw Error('Introduce un WhatsApp internacional válido, sin cero inicial.');
      if (!o.account) throw Error('Introduce la cuenta.');
      term=readTerm(f,'client',true);
      supplier=readSupplier(f,false);
    } catch(err) {
      $('#form-error').textContent=err.message;
      f.querySelector('details').open=true;
      return;
    }
    if (term.unit!=='days'||term.value!==30||base.term) o.term=term;
    if (supplier) o.supplier=supplier;
    const btn=f.querySelector('.primary');
    btn.disabled=true;
    const ok=await mutate(()=>{
      const existing=r&&db.sales.find(row=>row.id===r.id);
      if (r&&!renew) {
        Object.assign(existing,o);
        if (!supplier) delete existing.supplier;
      } else {
        if (renew&&!archivedAt(existing)) {
          existing.archived=today();
          existing.archiveReason='Renovada';
        }
        db.sales.push({...o,id:crypto.randomUUID(),extra:0,adjustments:[],archived:null,created:today()});
      }
    });
    if (ok) {
      $('#modal').close();
      toast(renew?'Renovación guardada':'Venta guardada');
    } else btn.disabled=false;
  };
}
function extraForm(r){openModal('Compensar días',`<p class="muted">${esc(r.service)} · ${esc(r.name)} ${phoneLink(r.phone,'cliente')}</p><form id="extra-form"><label>Días adicionales<input type="number" name="days" min="1" max="365" step="1" value="1" required></label><label>Motivo de la compensación<textarea name="reason" rows="2" required maxlength="300" placeholder="Ej. falla del servicio"></textarea></label><div class="preview" id="extra-preview"></div><div class="form-actions"><button type="button" class="ghost" data-close>Cancelar</button><button class="primary">Aplicar días</button></div></form>`);let f=$('#extra-form');let preview=()=>{$('#extra-preview').textContent=`Vence actualmente: ${fmt(expires(r))} → Nuevo: ${fmt(add(expires(r),Number(f.elements.days.value)||0))}`};f.oninput=preview;preview();f.onsubmit=async e=>{e.preventDefault();let n=Number(f.elements.days.value),reason=f.elements.reason.value.trim();if(!Number.isInteger(n)||n<1||n>365||!reason)return;let b=f.querySelector('.primary');b.disabled=true;if(await mutate(()=>{const sale=db.sales.find(s=>s.id===r.id);sale.extra+=n;sale.adjustments.push({days:n,reason,date:today()})})){$('#modal').close();toast('Vencimiento actualizado')}else b.disabled=false}}
function supplierDetail(s,title) {
  if (!s) return '';
  const end=supplierEnd(s);
  return `<div class="supplier-detail"><small>${title}</small>${supplierContact(s)}
    ${end?`<p>${termLabel(s.term)} · ${fmt(s.start)} → ${fmt(end)}</p>
      <small>Aviso desde ${fmt(add(end,-SUPPLIER_NOTICE))}</small>`:''}</div>`;
}
function detail(r) {
  const archived=archivedAt(r);
  openModal('Datos de la suscripción',`<div class="detail">
    <div><small>Servicio</small>${esc(r.service)} · ${esc(r.type)} ${esc(r.profile)}</div>
    <div><small>Cliente · WhatsApp</small>${esc(r.name)} ${phoneLink(r.phone,'cliente')}</div>
    <div><small>Cuenta</small>${esc(r.account)} <button class="plain" id="copy-account">Copiar</button></div>
    <div><small>Contraseña</small><span id="password-value">••••••••</span>
      <button class="plain" id="show-pass">Mostrar</button><button class="plain" id="copy-pass">Copiar</button></div>
    <div><small>Cliente · ${termLabel(r.term)}${r.extra?` + ${r.extra} d`:''}</small>${fmt(r.start)} → ${fmt(expires(r))}</div>
    ${archived?`<div><small>Archivo</small>${fmt(archived)} · ${esc(r.archiveReason||'Vencimiento')}</div>`:''}
    ${r.adjustments.map(a=>`<div><small>${fmt(a.date)} · +${a.days} días</small>${esc(a.reason)}</div>`).join('')}
    ${supplierDetail(r.supplier,'Proveedor')}
    ${(r.supplierHistory||[]).slice().reverse().map(s=>supplierDetail(s,'Compra anterior')).join('')}
  </div><button class="danger" id="delete-sale">Eliminar registro definitivamente</button>`);
  let visible=false;
  $('#show-pass').onclick=()=>{
    visible=!visible;
    $('#password-value').textContent=visible?r.password:'••••••••';
    $('#show-pass').textContent=visible?'Ocultar':'Mostrar';
  };
  const copy=async v=>{try{await navigator.clipboard.writeText(v);toast('Copiado')}catch{toast('No se pudo copiar.')}};
  $('#copy-account').onclick=()=>copy(r.account);
  $('#copy-pass').onclick=()=>copy(r.password);
  $('#delete-sale').onclick=async()=>{
    if(confirm('¿Eliminar esta venta y su historial? No se puede deshacer.')&&await mutate(()=>{
      db.sales=db.sales.filter(x=>x.id!==r.id)
    })) {
      $('#modal').close();
      toast('Registro eliminado');
    }
  };
}
function renderStats(){let all=db.sales, clients=new Map();for(const r of all){let c=clients.get(r.phone)||{phone:r.phone,name:'',n:0,active:0,services:new Set()};c.name=r.name||c.name;c.n++;c.active+=!archivedAt(r)?1:0;c.services.add(r.service);clients.set(r.phone,c)}let by=db.services.map(s=>[s,all.filter(r=>r.service===s).length]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]);let total=all.length;let month=today().slice(0,7);$('#view').innerHTML=`<div class="metrics">${[[total,'Ciclos registrados'],[clients.size,'Clientes únicos'],[all.filter(r=>!archivedAt(r)).length,'En control'],[all.filter(r=>r.created?.startsWith(month)).length,'Registrados este mes']].map(([n,t])=>`<div class="metric"><strong>${n}</strong><span>${t}</span></div>`).join('')}</div><div class="panel"><h2>Consumo por plataforma</h2><p class="muted small">Incluye todas las ventas y renovaciones registradas.</p>${by.length?by.map(([s,n])=>`<div class="statrow"><b>${esc(s)}</b><span>${n} · ${Math.round(n/total*100)}%</span><div class="bar"><i style="width:${n/total*100}%"></i></div></div>`).join(''):'<p class="muted">Sin datos todavía.</p>'}<p class="muted small">Perfiles: ${all.filter(r=>r.type==='Perfil').length} · Cuentas completas: ${all.filter(r=>r.type==='Cuenta completa').length}</p></div><div class="panel"><h2>Base de clientes</h2>${[...clients.values()].sort((a,b)=>b.n-a.n).map(c=>`<div class="client"><div><b>${esc(c.name||"Cliente")}</b><p class="small muted">${phoneLink(c.phone,"cliente")} · ${esc([...c.services].join(', '))}</p></div><div><b>${c.n} ciclo(s)</b><p class="small muted">${c.active} en control</p></div></div>`).join('')||'<p class="muted">Sin clientes todavía.</p>'}</div>`}
function renderSettings(){$('#view').innerHTML=`<div class="panel"><h2>Plataformas</h2><div class="service-list">${db.services.map(s=>`<span>${esc(s)}</span>`).join('')}</div><form id="service-form"><label>Agregar otra plataforma<input name="service" required maxlength="60" placeholder="Ej. Disney+"></label><button class="primary">Agregar servicio</button></form></div><div class="panel"><h2>Alertas del cliente</h2><form id="warn-form"><label>Avisar con cuántos días de anticipación<input type="number" name="days" min="1" max="15" step="1" value="${db.warn}" required></label><p class="muted small">Vence hoy: día 0. Vencida: días 1 a 3 posteriores. Archivo: a partir del día 4. Las compras a proveedores tienen un aviso independiente desde 7 días antes. Ambos avisos aparecen dentro de la aplicación.</p><button class="primary">Guardar ajuste</button></form></div><div class="panel"><h2>Respaldo y seguridad</h2><p class="muted">Exporta un archivo cifrado para recuperar tus datos en otro dispositivo. Necesitarás la misma contraseña maestra. Importar reemplaza la bóveda de este navegador.</p><div class="actions"><button id="backup" class="secondary">Exportar respaldo</button><button id="restore" class="secondary">Importar respaldo</button></div></div>`;$('#service-form').onsubmit=async e=>{e.preventDefault();let s=e.target.elements.service.value.trim();if(!s||db.services.some(x=>x.toLowerCase()===s.toLowerCase())){toast('La plataforma ya existe o el nombre no es válido');return}if(await mutate(()=>db.services.push(s)))toast('Plataforma agregada')};$('#warn-form').onsubmit=async e=>{e.preventDefault();let n=Number(e.target.elements.days.value);if(Number.isInteger(n)&&n>=1&&n<=15&&await mutate(()=>db.warn=n))toast('Alerta actualizada')};$('#backup').onclick=async()=>{try{await writeQueue;let a=document.createElement('a');let u=URL.createObjectURL(new Blob([localStorage.getItem(KEY)],{type:'application/json'}));a.href=u;a.download=`streamcontrol-respaldo-${today()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}catch{toast('No se pudo exportar')}};$('#restore').onclick=()=>$('#restore-file').click()}
$('#restore-locked').onclick=()=>$('#restore-file').click();$('#restore-file').onchange=async e=>{let f=e.target.files[0];e.target.value='';if(!f)return;try{const expected=db?loadedVault:localStorage.getItem(KEY);let raw=await f.text(),o=JSON.parse(raw);if(o.v!==1||un64(o.salt).length!==16||un64(o.iv).length!==12||un64(o.data).length<17)throw Error();if(localStorage.getItem(KEY)&&!confirm('Importar reemplazará la bóveda actual. ¿Tienes un respaldo de tus datos?'))return;let p=prompt('Contraseña maestra del respaldo (para verificarlo):');if(p===null)return;let s=un64(o.salt),k=await derive(p,s),data=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(o.iv)},k,un64(o.data))));if(!Array.isArray(data.sales)||!Array.isArray(data.services)||!Number.isInteger(data.warn))throw Error();await writeQueue.catch(()=>{});await writeVault(expected,raw);location.reload()}catch(err){toast(err.message===conflictMessage?conflictMessage:'Respaldo inválido, contraseña incorrecta o error de almacenamiento.')}};
$('#new').onclick=()=>saleForm();
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if (!b||!db) return;
  if (b.dataset.tab) {
    tab=b.dataset.tab;
    filter='all';search='';serviceFilter='';
    render();
  }
  if (b.dataset.filter) {
    filter=b.dataset.filter;
    if (filter==='supplier') {search='';serviceFilter=''}
    renderList();
  }
  if (b.hasAttribute('data-close')) $('#modal').close();
  if (!b.dataset.action) return;
  const r=db.sales.find(x=>x.id===b.dataset.id);
  if (!r) return;
  switch(b.dataset.action) {
    case 'extra':extraForm(r);break;
    case 'edit':saleForm(r);break;
    case 'renew':saleForm(r,true);break;
    case 'supplier':supplierForm(r);break;
    case 'detail':detail(r);break;
    case 'wa':{
      if (!validPhone(r.phone)) return;
      const msg=`Hola${r.name?' '+r.name:''}, te contacto por tu acceso de ${r.service}. ${diff(expires(r),today())<0?'Venció':'Vence'} el ${fmt(expires(r))}. ¿Deseas renovar?`;
      window.open(`https://wa.me/${r.phone}?text=${encodeURIComponent(msg)}`,'_blank','noopener,noreferrer');
      break;
    }
  }
});
let lastDate=today();
function checkDate(){
  if (!db || lastDate===today()) return;
  lastDate=today();
  render();
}
setInterval(checkDate,60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkDate()});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('#install').hidden=false});$('#install').onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;$('#install').hidden=true}};window.addEventListener('appinstalled',()=>{$('#install').hidden=true});if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});gate();
