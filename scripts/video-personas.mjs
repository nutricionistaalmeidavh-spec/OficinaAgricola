// Grava personas fictícias usando a ArtiSys Oficina de verdade (gateway PostgreSQL descartável).
// Uso: POSTGRES_TEST_URL=... node scripts/video-personas.mjs [atendente|balcao|all] [saida]
// Saída: <saida>/<persona>.webm + <persona>.timeline.json (marcas de capítulo para edição).
// Somente dados fictícios. Nunca aponte para um banco com clientes reais.
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {mkdir,rename,readdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';

if(!process.env.POSTGRES_TEST_URL)throw Error('POSTGRES_TEST_URL obrigatório (banco descartável)');
const which=process.argv[2]||'all';
const output=path.resolve(process.argv[3]||'video-artifacts');
const viewport={width:1920,height:1080};
const PORT='3351',base='http://127.0.0.1:'+PORT;
const ADMIN={name:'Marcos Oliveira',username:'marcos',password:'Demo@2026!Oficina'};
const logs=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

await rm(output,{recursive:true,force:true});
await mkdir(output,{recursive:true});

const server=spawn(process.execPath,['src/start-postgres-unified.js'],{env:{...process.env,
  OFICINA_POSTGRES_REGISTRY_URL:process.env.POSTGRES_TEST_URL,
  OFICINA_POSTGRES_OPERATIONS_URL:process.env.POSTGRES_TEST_URL,
  OFICINA_POSTGRES_PORT:PORT,OFICINA_REGISTRY_NEW_INSTALL:'true',
  OFICINA_POSTGRES_PROVISION_NEW_UNITS:'true',OFICINA_POSTGRES_SCHEMA_PREFIX:'video',
  OFICINA_POSTGRES_STORAGE_ROOT:path.join(output,'storage')},stdio:['ignore','pipe','pipe']});
server.stdout.on('data',c=>logs.push(String(c)));server.stderr.on('data',c=>logs.push(String(c)));

// Cursor visível + clique destacado, injetados em toda página (só existem no vídeo).
const CURSOR_JS=`(()=>{
  const add=()=>{
    if(document.getElementById('__cur'))return;
    const c=document.createElement('div');c.id='__cur';
    c.style.cssText='position:fixed;left:0;top:0;z-index:2147483647;width:30px;height:30px;pointer-events:none;will-change:transform;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))';
    c.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="30" height="30"><path d="M3 2l7 19 3-8 8-3z" fill="white" stroke="black" stroke-width="1.5"/></svg>';
    document.documentElement.appendChild(c);
    addEventListener('mousemove',e=>{c.style.transform='translate('+e.clientX+'px,'+e.clientY+'px)'},true);
    addEventListener('mousedown',e=>{
      const r=document.createElement('div');
      r.style.cssText='position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #7c3aed;border-radius:50%;width:12px;height:12px;left:'+(e.clientX-6)+'px;top:'+(e.clientY-6)+'px;transition:all .45s ease-out;opacity:.9';
      document.documentElement.appendChild(r);
      requestAnimationFrame(()=>{r.style.width='56px';r.style.height='56px';r.style.left=(e.clientX-28)+'px';r.style.top=(e.clientY-28)+'px';r.style.opacity='0'});
      setTimeout(()=>r.remove(),520);
    },true);
  };
  if(document.documentElement)add();else addEventListener('DOMContentLoaded',add);
  addEventListener('load',add);
})();`;

function actor(page,marks,t0){
  let last={x:viewport.width/2,y:viewport.height/2};
  const mark=label=>{marks.push({label,ms:Date.now()-t0})};
  async function moveTo(loc){
    await loc.scrollIntoViewIfNeeded();
    const box=await loc.boundingBox();
    if(!box)return;
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y,{steps:28});last={x,y};await sleep(180);
  }
  return {
    mark,
    async click(loc,pause=500){await moveTo(loc);await loc.click();await sleep(pause);},
    async type(loc,text,pause=400){await moveTo(loc);await loc.click();await loc.fill('');await loc.pressSequentially(text,{delay:55});await sleep(pause);},
    async select(loc,value,pause=500){await moveTo(loc);await loc.selectOption(value);await sleep(pause);},
    hold:sleep
  };
}

async function waitHealth(){
  for(let n=0;n<160;n++){
    if(server.exitCode!==null)throw Error('Gateway encerrou: '+logs.join('').slice(-1500));
    try{if((await fetch(base+'/api/health')).ok)return;}catch{}
    await sleep(250);
  }
  throw Error('Gateway PostgreSQL não iniciou');
}

async function finish(context,page,name,marks){
  const video=page.video();
  await context.close();
  const tmp=await video.path();
  await rename(tmp,path.join(output,name+'.webm'));
  await writeFile(path.join(output,name+'.timeline.json'),JSON.stringify({persona:name,viewport,marks},null,2));
}

async function login(a,page){
  await page.goto(base);
  const form=page.locator('#loginForm');
  await form.waitFor({state:'visible'});
  const user=form.locator('[name=username]');
  if(await user.count())await a.type(user,ADMIN.username,300);
  await a.type(form.locator('[name=password]'),ADMIN.password,300);
  await a.click(form.locator('button[type=submit]'),900);
}

const personas={
  // Atendente: cliente chega com o carro, abre a OS e registra o diagnóstico.
  async atendente(browser){
    const marks=[],t0=Date.now();
    const context=await browser.newContext({viewport,recordVideo:{dir:path.join(output,'.tmp'),size:viewport}});
    await context.addInitScript(CURSOR_JS);
    const page=await context.newPage();const a=actor(page,marks,t0);
    a.mark('login');await login(a,page);
    a.mark('painel');await a.hold(1500);
    a.mark('nova-os');await a.click(page.locator('#startFirstOrder'),700);
    await a.select(page.locator('#osCustomer'),'new');
    const f=n=>page.locator('#modalBody [name="'+n+'"]');
    a.mark('cadastro-cliente-veiculo');
    await a.type(f('newCustomerName'),'Carlos Pereira');
    await a.type(f('newCustomerPhone'),'16991234567');
    await a.type(f('newMachineType'),'Carro');
    await a.type(f('newMachineBrand'),'Fiat');
    await a.type(f('newMachineModel'),'Uno Way 1.0');
    await a.type(f('newMachinePlate'),'QRS4D56');
    a.mark('defeito-relatado');
    await a.type(page.locator('#modalBody [name=problemReported]'),'Barulho na suspensão dianteira ao passar em buraco');
    await a.click(page.locator('#modalBody button[type=submit]'),900);
    a.mark('diagnostico');
    const diag=page.locator('#diagnosisForm');
    await diag.waitFor({state:'visible'});
    await a.type(diag.locator('textarea'),'Buchas da bandeja desgastadas. Trocar as duas buchas e alinhar.',600);
    await a.click(diag.locator('button[type=submit]'),1500);
    a.mark('fim');await a.hold(1500);
    await finish(context,page,'atendente',marks);
  },
  // Balcão: venda de peça com prévia de total, baixa de estoque e caixa aberto.
  async balcao(browser){
    // Preparação fora do vídeo: peça, estoque e caixa (dados fictícios).
    const prep=await browser.newContext({viewport});
    const pp=await prep.newPage();const pa=actor(pp,[],Date.now());
    await login(pa,pp);
    const part=await pp.evaluate(async()=>{
      const p=await api('/api/parts',{method:'POST',body:{requestId:newCommandId(),sku:'FIL-OLEO-01',description:'Filtro de óleo universal',barcode:'7891234567895',salePriceCents:3500}});
      await api('/api/inventory/movements',{method:'POST',body:{requestId:newCommandId(),partId:p.id,type:'ENTRADA',quantity:20}});
      await api('/api/cash/open',{method:'POST',body:{requestId:newCommandId(),openingCents:10000}});
      return p;
    });
    await prep.close();

    const marks=[],t0=Date.now();
    const context=await browser.newContext({viewport,recordVideo:{dir:path.join(output,'.tmp'),size:viewport}});
    await context.addInitScript(CURSOR_JS);
    const page=await context.newPage();const a=actor(page,marks,t0);
    a.mark('login');await login(a,page);
    a.mark('menu-vendas');
    const nav=page.locator('[data-page="sales"]');
    if(await nav.isVisible())await a.click(nav,700);
    else{await page.locator('#mobileMoreBtn').click();await page.locator('[data-mobile-page="sales"]').click();}
    a.mark('nova-venda');await a.click(page.locator('#newSale'),700);
    await page.locator('[data-sale-part] option[value="'+part.id+'"]').waitFor({state:'attached'});
    a.mark('escolher-peca');await a.select(page.locator('[data-sale-part]'),String(part.id));
    await a.type(page.locator('[data-sale-qty]'),'2',500);
    a.mark('previa-total');await page.locator('#salePreview').filter({hasText:'70,00'}).waitFor({state:'visible'});
    await a.hold(1800);
    a.mark('confirmar-venda');await a.click(page.locator('#modalBody button[type=submit]'),500);
    await page.locator('#modal').waitFor({state:'hidden'});
    a.mark('estoque-baixado');await a.hold(2000);
    await finish(context,page,'balcao',marks);
  }
};

let browser,failed=null;
try{
  await waitHealth();
  browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  // Primeiro acesso (cadastro do administrador) fora do vídeo.
  const setup=await browser.newContext({viewport});const sp=await setup.newPage();
  await sp.goto(base);await sp.locator('#setupForm').waitFor({state:'visible'});
  for(const [n,v] of Object.entries({name:ADMIN.name,username:ADMIN.username,password:ADMIN.password,confirmPassword:ADMIN.password}))await sp.locator('#setupForm [name="'+n+'"]').fill(v);
  await sp.locator('#setupForm button[type=submit]').click();
  await sp.locator('#loginForm').waitFor({state:'visible'});
  await setup.close();

  const order=which==='all'?['atendente','balcao']:[which];
  for(const name of order){
    if(!personas[name])throw Error('Persona desconhecida: '+name);
    await personas[name](browser);
    console.log('gravado:',name);
  }
}catch(e){failed=e;console.error(e);}
finally{
  await browser?.close().catch(()=>{});
  server.kill('SIGTERM');
  await writeFile(path.join(output,'server.log'),logs.join('')).catch(()=>{});
  await rm(path.join(output,'.tmp'),{recursive:true,force:true}).catch(()=>{});
  await rm(path.join(output,'storage'),{recursive:true,force:true}).catch(()=>{});
}
if(failed)process.exit(1);
