// Node 22+ sin dependencias. Solo datos ficticios, sin conexiones ni perfiles de navegador.
'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { test } = require('node:test');
process.env.TZ = 'America/Caracas';
const root = join(__dirname, '..');
const KEY = 'streamcontrol.v1';
const pass = webcrypto.randomUUID();
const copy = x => JSON.parse(JSON.stringify(x));
const event = target => ({target, preventDefault(){}});
const source = readFileSync(join(root,'app.js'),'utf8');

const oldRow = {
  name:'Prueba', phone:'12025550101', service:'Spotify', type:'Perfil', profile:'Test',
  start:'2026-12-15', extra:4, adjustments:[{days:4,reason:'Falla',date:'2026-12-16'}],
  created:'2026-12-15', archived:null, account:'prueba@example.invalid', password:'solo-pruebas', id:'101'
};
const legacy = {
  warn:3, services:['Spotify','Netflix'], sales:[
    oldRow,
    {...oldRow,id:'102',service:'Netflix',name:'',start:'2026-10-10',archived:'2026-11-13'},
    {...oldRow,id:'103',start:'2026-11-01',extra:0,adjustments:[]}
  ]
};

// Construir exactamente el sobre v1 anterior, sin depender del código de guardado actual.
async function fixture(data) {
  const salt=webcrypto.getRandomValues(new Uint8Array(16));
  const iv=webcrypto.getRandomValues(new Uint8Array(12));
  const base=await webcrypto.subtle.importKey('raw',Buffer.from(pass),'PBKDF2',false,['deriveKey']);
  const key=await webcrypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},
    base,{name:'AES-GCM',length:256},false,['encrypt']);
  const cipher=await webcrypto.subtle.encrypt({name:'AES-GCM',iv},key,Buffer.from(JSON.stringify(data)));
  const b64=v=>Buffer.from(v).toString('base64');
  return JSON.stringify({v:1,salt:b64(salt),iv:b64(iv),data:b64(cipher)});
}
function storage(raw=null) {
  return {raw,writes:0,
    getItem(k){assert.equal(k,KEY);return this.raw},
    setItem(k,v){assert.equal(k,KEY);if(this.full)throw Error('Sin espacio');this.raw=v;this.writes++}
  };
}

function app(store=storage(),js=source) {
  let now='2026-12-27', download, promptValue=pass;
  const elements=new Map();
  function el(id){
    if(!elements.has(id)) elements.set(id,{
      hidden:false, value:'', textContent:'', innerHTML:'', elements:{},
      classList:{toggle(){},add(){},remove(){}},
      addEventListener(k,fn){this['on'+k]=fn},
      querySelector:child=>el(id+' '+child),
      showModal(){this.open=true}, close(){this.open=false}, replaceChildren(){},
      click(){if(this.onclick)return this.onclick()}
    });
    return elements.get(id);
  }
  class TestURL extends URL {
    static createObjectURL(blob){download=blob;return 'blob:prueba'}
    static revokeObjectURL(){}
  }
  const context=vm.createContext({
    document:{querySelector:el,createElement:el,querySelectorAll:()=>[],addEventListener(){}},
    navigator:{locks:{request:async(k,f)=>{assert.equal(k,KEY);return f()}}},
    window:{addEventListener(){}}, location:{reload(){context.reloaded=true}},
    Date:class extends Date {constructor(...args){super(...(args.length?args:[now+'T12:00:00-04:00']))}},
    FormData:class {
      constructor(f){this.data=Object.entries(f.elements).map(([k,field])=>[k,field.value])}
      [Symbol.iterator](){return this.data[Symbol.iterator]()}
    },
    localStorage:store,crypto:webcrypto,TextEncoder,TextDecoder,btoa,atob,Blob,URL:TestURL,
    setInterval(){},setTimeout(){},clearTimeout(){},confirm:()=>true,prompt:()=>promptValue
  });
  const run=s=>vm.runInContext(s,context);
  vm.runInContext(js,context,{filename:'app.js'});
  const read=()=>copy(run('db'));
  function form(id,values){
    const f=el(id);
    f.elements=Object.fromEntries(Object.entries(values).map(([k,value])=>[k,{value:String(value)}]));
    return ()=>f.onsubmit(event(f));
  }
  return {run,read,el,form,day:d=>{now=d;run('checkDate()')},
    async unlock(password=pass){
      el('#master').value=password;el('#master-confirm').value=password;
      await el('#unlock-form').onsubmit(event());
      return run('db!==null');
    },
    async backup(){
      run("tab='settings';render()");
      await el('#backup').click();
      return download.text();
    },
    async restore(content,password=pass){
      context.reloaded=false;promptValue=password;
      await el('#restore-file').onchange(event({files:[new Blob([content])]}));
      return context.reloaded;
    }
  };
}

const provider = {
  supplierName:'Proveedor X',supplierPhone:'+1 202 555 0102',supplierUrl:'',
  supplierStart:'2026-12-27',supplierValue:3,supplierUnit:'months'
};
const sale = {
  name:'Cliente ficticio',phone:'+1 202 555 0103',account:'cliente@example.invalid',
  password:'ficticia',service:'Spotify',profile:'',type:'Cuenta completa',
  start:'2026-12-27',clientValue:12,clientUnit:'months',...provider
};
async function addSale(a,fields=sale){
  const submit=a.form('#sale-form',fields);
  a.run('saleForm()');
  await submit();
  assert.equal(a.el('#modal').open,false,a.el('#form-error').textContent);
}

test('v1: desbloqueo, historial calculado, consultas y cambio de día sin escrituras',async()=>{
  const original=await fixture(legacy), store=storage(original), a=app(store);
  assert.equal(await a.unlock('incorrecta'),false);
  assert(await a.unlock());
  assert.equal(a.run('expires(db.sales[0])'),'2027-01-18');
  assert.equal(a.run('archivedAt(db.sales[2])'),'2026-12-05');
  for(const tab of ['active','history','stats','settings']) a.run("tab='"+tab+"';render()");
  a.day('2027-01-22');
  assert.equal(a.run('archivedAt(db.sales[0])'),'2027-01-22');
  assert.deepEqual(a.read(),legacy);
  assert.equal(await a.backup(),original);
  assert.equal(store.writes,0);
  await addSale(a);
  assert.deepEqual(a.read().sales.slice(0,3),legacy.sales);
});

test('Spotify 12/3, aviso independiente desde 7 días, renovación y respaldo cifrado',async()=>{
  const store=storage(), a=app(store);
  assert(await a.unlock());
  await addSale(a);
  const initial=a.read().sales[0];
  assert.equal(a.run('expires(db.sales[0])'),'2027-12-27');
  assert.equal(a.run('supplierEnd(db.sales[0].supplier)'),'2027-03-27');
  assert.match(a.el('#sales').innerHTML,/href="https:\/\/wa\.me\/12025550103"/);
  assert.match(a.el('#sales').innerHTML,/href="https:\/\/wa\.me\/12025550102"/);
  a.run('detail(db.sales[0])');
  assert.match(a.el('#modal-body').innerHTML,/wa\.me\/12025550103/);
  a.run("tab='stats';render()");
  assert.match(a.el('#view').innerHTML,/wa\.me\/12025550103/);
  a.run("tab='active';render()");
  const writes=store.writes;
  a.day('2027-03-19');
  assert.equal(a.run('supplierNotice(db.sales[0])'),null);
  a.day('2027-03-20');
  assert.equal(a.run('supplierNotice(db.sales[0]).days'),7);
  assert.equal(a.run('state(db.sales[0])'),'ok');
  assert.match(a.el('#view').innerHTML,/data-filter="supplier"/);
  assert.match(a.el('#sales').innerHTML,/Vence en 7 días/);
  assert.equal(store.writes,writes);
  const submit=a.form('#purchase-form',{...provider,supplierStart:'2027-03-27'});
  a.run('supplierForm(db.sales[0])');
  assert.match(a.el('#modal-body').innerHTML,/value="2027-03-27"/);
  await submit();
  const expected=copy(initial);
  expected.supplierHistory=[initial.supplier];
  expected.supplier.start='2027-03-27';
  assert.deepEqual(a.read().sales,[expected]);
  assert.equal(a.run('supplierEnd(db.sales[0].supplier)'),'2027-06-27');
  assert.equal(a.run('supplierNotice(db.sales[0])'),null);
  const raw=await a.backup();
  assert(!raw.includes(provider.supplierName));
  const other=storage(), b=app(other);
  assert.equal(await b.restore(raw,'incorrecta'),false);
  assert.equal(other.raw,null);
  assert(await b.restore(raw));
  const fresh=app(other);
  assert(await fresh.unlock());
  assert.deepEqual(fresh.read(),a.read());
});

test('Contacto sin WhatsApp, compra en días con otra fecha, filtros y plazos vencidos',async()=>{
  const a=app();
  assert(await a.unlock());
  await addSale(a);
  await addSale(a,{...sale,supplierName:'Otro',supplierPhone:'',supplierUrl:'example.invalid/pago',
    supplierStart:'2026-12-12',supplierUnit:'days',supplierValue:16});
  assert.equal(a.run('supplierNotice(db.sales[1]).days'),1);
  a.run("filter='supplier';drawSales()");
  assert.match(a.el('#sales').innerHTML,/href="https:\/\/example\.invalid\/pago"/);
  assert(!a.el('#sales').innerHTML.includes('Proveedor X'));
  a.day('2026-12-28');
  assert.match(a.el('#sales').innerHTML,/Vence hoy/);
  a.day('2026-12-29');
  assert.match(a.el('#sales').innerHTML,/Venció hace 1 día/);
  a.day('2028-01-02');
  assert.equal(a.run('supplierNotice(db.sales[1])'),null);
  assert.equal(a.run("webLink('javascript:alert(1)')"),'');
  assert.equal(a.run("webLink('data:text/plain,prueba')"),'');
});

test('Meses calendario, compensaciones y fin de mes',()=>{
  const a=app();
  for(const [start,months,end] of [['2028-01-31',1,'2028-02-29'],['2027-01-31',1,'2027-02-28'],
    ['2028-02-29',12,'2029-02-28'],['2027-11-30',3,'2028-02-29']]) {
    assert.equal(a.run("termEnd('"+start+"',{unit:'months',value:"+months+"})"),end);
  }
  assert.equal(a.run("expires({start:'2027-01-31',term:{unit:'months',value:1},extra:3})"),'2027-03-03');
});

test('Agregar proveedor conserva todos los campos previos y otras ventas',async()=>{
  const store=storage(await fixture(legacy)), a=app(store);
  assert(await a.unlock());
  const submit=a.form('#purchase-form',{...provider,supplierStart:''});
  a.run('supplierForm(db.sales[0])');
  await submit();
  const expected=copy(legacy);
  expected.sales[0].supplier={name:'Proveedor X',phone:'12025550102',url:'',start:oldRow.start,term:{value:3,unit:'months'}};
  assert.deepEqual(a.read(),expected);
});

test('Ventana antigua, cambio de día y falta de espacio conservan la última venta',async()=>{
  const store=storage(await fixture(legacy)), a=app(store), b=app(store);
  assert(await a.unlock());assert(await b.unlock());
  await addSale(a);
  const latest=store.raw;
  b.day('2027-01-22');
  assert.equal(await b.run('mutate(()=>db.warn=10)'),false);
  assert.equal(store.raw,latest);
  assert.deepEqual(b.read(),legacy);
  store.full=true;
  assert.equal(await a.run('mutate(()=>db.warn=12)'),false);
  assert.equal(store.raw,latest);
  assert.equal(a.read().warn,3);
  const c=app(store);
  assert(await c.unlock());
  assert.deepEqual(c.read(),a.read());
});

test('Cuatro compras trimestrales completan el año sin duplicar al cliente',async()=>{
  const a=app();
  assert(await a.unlock());
  await addSale(a);
  for(const start of ['2027-03-27','2027-06-27','2027-09-27']){
    a.day(start);
    const renew=a.form('#purchase-form',{...provider,supplierStart:start});
    a.run('supplierForm(db.sales[0])');
    await renew();
    assert.equal(a.run('expires(db.sales[0])'),'2027-12-27');
  }
  assert.equal(a.read().sales.length,1);
  assert.equal(a.read().sales[0].supplierHistory.length,3);
  assert.equal(a.run('supplierEnd(db.sales[0].supplier)'),'2027-12-27');
  const next=a.form('#sale-form',{...sale,start:'2027-12-27',supplierStart:'2027-09-27'});
  a.run('saleForm(db.sales[0],true)');
  await next();
  assert.equal(a.read().sales[0].archiveReason,'Renovada');
  assert.equal(a.run('expires(db.sales[1])'),'2028-12-27');
  assert.equal(a.run('supplierEnd(db.sales[1].supplier)'),'2027-12-27');
});

test('Caché de la interfaz independiente de la bóveda y de otras PWA',async()=>{
  const data=new Map([['otra-app',[]],['streamcontrol-shell-v3',[]]]);
  const caches={
    async open(key){return {addAll:async paths=>data.set(key,Array.from(paths))}},
    async keys(){return [...data.keys()]},
    async delete(key){return data.delete(key)}
  };
  const events={};
  const self={addEventListener:(name,fn)=>events[name]=fn,skipWaiting(){},clients:{claim(){}}};
  vm.runInNewContext(readFileSync(join(root,'sw.js'),'utf8'),{self,caches});
  for(const name of ['install','activate']){
    let task;
    events[name]({waitUntil:p=>task=p});
    await task;
  }
  assert(data.has('otra-app'));
  assert(!data.has('streamcontrol-shell-v3'));
  assert.equal(data.size,2);
  const assets=Array.from(data.values()).find(list=>list.length);
  assert(assets.includes('./app.js'));
  for(const path of assets) assert(readFileSync(join(root,path.split('?')[0].slice(2)||'index.html')).length>0);
});
