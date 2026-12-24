// 23/12 SIMULADOR do robo de rotas. NAO toca no TrackEat nem no banco: roda a funcao decide() do robo com mapas gravados.
// uso: node simula.mjs [n_sinteticos=1000]   (le sim\rota-*.mjs e sim\mapas\*.json.gz)
import fs from 'fs'; import zlib from 'zlib'; import vm from 'vm';
const N = +(process.argv[2] || 1000);
const LOJAS = { av: 'rota-trackeat', sb: 'rota-sb', ahu: 'rota-ahu' };
const km = (a, b, c, d) => { const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r * Math.cos(a * r); return 6371 * Math.sqrt(x * x + y * y); };
const rumo = (a, b, c, d) => { const r = Math.PI / 180; return (Math.atan2((d - b) * Math.cos(a * r), c - a) / r + 360) % 360; };
const difAng = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
let rnd = +(process.argv[3] || 12345); const rand = () => (rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648;

function carrega(loja) {
  let src = fs.readFileSync(`C:\\CDM\\sim\\${LOJAS[loja]}.mjs`, 'utf8');
  src = src.replace("import fs from 'fs'; import { spawn } from 'child_process';", 'const fs = __fs, spawn = __spawn;').replace(/\nliga\(\);/, '\n');
  src += '\n;globalThis.__api = { decide, porteiro, paradas, fatiaOk, MERCHANT };';
  return new vm.Script(src, { filename: LOJAS[loja] + '.mjs' });
}
const scripts = {}; for (const l of Object.keys(LOJAS)) scripts[l] = carrega(l);
function contexto(loja) {
  const S = { now: Date.now(), files: { 'LIGADO.txt': '' }, logs: [] };
  try { S.files['regua-motoboys.json'] = fs.readFileSync(`C:\\CDM\\${LOJAS[loja]}\\regua-motoboys.json`, 'utf8'); } catch (e) {}
  const nome = p => String(p).split(/[\\/]/).pop();
  const __fs = { existsSync: p => nome(p) in S.files, readFileSync: p => { const n = nome(p); if (n in S.files) return S.files[n]; const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; },
    writeFileSync: (p, d) => { S.files[nome(p)] = String(d); }, appendFileSync: (p, d) => { if (/log$/.test(nome(p))) S.logs.push(String(d).trim()); }, renameSync: (a, b) => { S.files[nome(b)] = S.files[nome(a)]; delete S.files[nome(a)]; }, mkdirSync() {} };
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(S.now); } static now() { return S.now; } }
  const ctx = { __fs, __spawn: () => ({ stdout: { on() {} }, on() {} }), Date: FDate, Math, JSON, String, Number, Set, Map, Object, Array, RegExp, Error, Buffer, isFinite, isNaN, parseInt, parseFloat, Promise, AbortSignal,
    console: { log: () => {} }, setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, fetch: async () => ({ json: async () => ({}) }), WebSocket: class {}, process: { pid: 99999, exit: c => { throw new Error('EXIT ' + c); }, argv: [] } };
  ctx.globalThis = ctx; vm.createContext(ctx); scripts[loja].runInContext(ctx); return { ctx, S, api: ctx.__api };
}
const mapas = fs.readdirSync('C:\\CDM\\sim\\mapas').filter(f => /\.json\.gz$/.test(f)).sort((a, b) => +a.split('-')[1].split('.')[0] - +b.split('-')[1].split('.')[0]);
const le = f => JSON.parse(zlib.gunzipSync(fs.readFileSync('C:\\CDM\\sim\\mapas\\' + f)).toString('utf8'));
const falhas = [], cont = { replay: 0, montou: 0, refaz: 0, barrado: 0, segurou8: 0, espera: 0, sint: 0, sintAdd: 0, sintNao: 0 };
const falha = (tipo, txt) => { falhas.push(tipo + ': ' + txt); };
const lado = (L, a, b, lim = 75) => { const e = km(a.lat, a.lng, b.lat, b.lng); if (e <= 1.5) return true; return difAng(rumo(L[0], L[1], a.lat, a.lng), rumo(L[0], L[1], b.lat, b.lng)) <= lim; };
const pt = d => ({ ped: d.intOrderDisplayId, st: d.idDeliveryStatus, grupo: d.idDeliveryGroup || 0, ent: d.idDeliveryPerson || 0, nome: d.deliveryPersonName || '', lat: d.deliveryAddressLatitude, lng: d.deliveryAddressLongitude });

function confere(loja, j, r, api, ctx, tag) {
  if (!r) return; const M = api.MERCHANT; const loj = (j.stores || []).find(s => Number(s.idMerchant) === M); const L = [loj.storeLatitude, loj.storeLongitude];
  const ds = (j.deliveries || []).filter(d => Number(d.idMerchant) === M).map(pt);
  if (r.montar) { cont.montou++; const R = r.montar;
    if (new Set(R.map(d => d.ped)).size !== R.length) falha('repetido', tag);
    if (R.length > 6) falha('mais de 6', tag + ' ' + R.length);
    if (!r.adiantada && R.some(d => d.st !== 14 || d.grupo)) falha('pedido nao pronto ou ja em rota', tag + ' ' + R.map(d => d.ped + '/' + d.st + '/' + d.grupo).join(' '));
    for (const a of R) for (const b of R) { if (km(a.lat, a.lng, b.lat, b.lng) > 3.5) falha('mais de 3,5 km entre paradas', tag + ' #' + a.ped + ' #' + b.ped); if (!lado(L, a, b, 90)) falha('direcao misturada (mais de 90 graus)', tag + ' #' + a.ped + ' #' + b.ped); }
    if (api.paradas(R) < 3 && !(ctx._tranq || ctx._dupla || ctx._soltar || r.prazo != null)) falha('rota de menos de 3 sem motivo', tag + ' n=' + R.length + ' paradas=' + api.paradas(R) + ' tranq=' + ctx._tranq + ' | ' + r.por + ' | ' + R.map(d => d.ped + '@' + d.lat.toFixed(4) + ',' + d.lng.toFixed(4) + '/' + d.apto).join(' '));
    const bar = api.porteiro(r); if (bar) { cont.barrado++; if (!/ja tem rota do robo esperando/.test(bar)) falha('robo decidiu mas porteiro barrou (trava)', tag + ' ' + bar); } }
  if (r.refazer) { cont.refaz++; const x = r.refazer, no = ds.filter(d => String(d.grupo) === String(x.grupo)), nv = ds.find(d => String(d.ped) === String(x.novo));
    if (!no.length || !nv) { falha('refaz com pedido/grupo inexistente', tag); return; }
    if (no.some(d => d.st !== 14)) falha('refaz em rota que ja saiu', tag);
    if (nv.st !== 14 || nv.grupo) falha('refaz com pedido nao pronto', tag);
    if (no.some(d => km(d.lat, d.lng, nv.lat, nv.lng) > 3)) falha('refaz longe (>3 km)', tag + ' #' + x.novo);
    if (no.some(d => !lado(L, d, nv))) falha('refaz misturou direcao', tag + ' #' + x.novo);
    const max = [4, 5, 6, 6, 6][ctx._nivel ?? 0] ?? 4; if (no.length + 1 > max) falha('refaz passou do maximo', tag + ' ' + (no.length + 1) + '>' + max);
    const moto = no.find(d => d.ent); if (moto && x.para !== moto.nome) falha('refaz trocaria o motoboy', tag + ' ' + moto.nome + ' -> ' + x.para);
    const todos = [...x.peds, x.novo, ...(x.depois || [])].map(String); if (new Set(todos).size !== no.length + 1) falha('refaz perdeu/duplicou pedido', tag); }
  if (r.espera) { cont.espera++; }
}

// 1) REPLAY: cada loja na ordem do tempo, mesmo contexto (o robo lembra o que viu)
for (const loja of Object.keys(LOJAS)) { const { ctx, S, api } = contexto(loja);
  for (const f of mapas.filter(m => m.startsWith(loja + '-'))) { S.now = +f.split('-')[1].split('.')[0]; let j; try { j = le(f); } catch (e) { continue; }
    cont.replay++; let r; try { r = api.decide(j); } catch (e) { falha('ERRO no robo', loja + ' ' + f + ' ' + e.message); continue; }
    if (r && r.espera && /espero|esperando|segur/.test(r.espera)) { const m = r.espera.match(/pronto ha (\d+) min/); if (m && +m[1] >= 8 && /livres na fila [1-9]/.test(r.resumo)) cont.segurou8++; }
    confere(loja, j, r, api, ctx, loja + ' ' + f);
    if (r && r.refazer) ctx._refeitos.add(String(r.refazer.grupo)); } }

// 2) SINTETICOS: rota montada (ainda na loja) + um pronto novo perto ou longe; o robo deve acrescentar so quando a regra manda
const comGrupo = []; for (const f of mapas) { const loja = f.split('-')[0]; try { const j = le(f); comGrupo.push([loja, f, j]); } catch (e) {} if (comGrupo.length > 400) break; }
for (let i = 0; i < N && comGrupo.length; i++) { const [loja, f, j0] = comGrupo[Math.floor(rand() * comGrupo.length)];
  const { ctx, S, api } = contexto(loja); S.now = +f.split('-')[1].split('.')[0]; const M = api.MERCHANT;
  const j = JSON.parse(JSON.stringify(j0)); const mine = (j.deliveries || []).filter(d => Number(d.idMerchant) === M);
  const grupos = {}; for (const d of mine) if (d.idDeliveryGroup) (grupos[d.idDeliveryGroup] ||= []).push(d);
  const elegiveis = Object.values(grupos).filter(g => g.every(d => d.idDeliveryStatus === 14 && d.deliveryAddressLatitude));
  // tira os prontos soltos reais para isolar o teste; as vezes cria uma rota sintetica de 2 ou 3 a partir de prontos/entregues
  j.deliveries = j.deliveries.filter(d => !(Number(d.idMerchant) === M && d.idDeliveryStatus === 14 && !d.idDeliveryGroup));
  let g; if (elegiveis.length && rand() < 0.6) g = elegiveis[Math.floor(rand() * elegiveis.length)];
  else { const base = mine.filter(d => d.deliveryAddressLatitude).slice(0, 2 + Math.floor(rand() * 4)); if (base.length < 2) { i--; continue; }
    const gid = 900000 + i, temMoto = rand() < 0.5; g = base.map((d, k) => { const c = JSON.parse(JSON.stringify(d)); c.idDelivery = 800000 + i * 10 + k; c.intOrderDisplayId = 70000 + i * 10 + k; c.idDeliveryStatus = 14; c.idDeliveryGroup = gid; c.idDeliveryPerson = temMoto ? 7777 : 0; c.deliveryPersonName = temMoto ? 'Motoboy Teste' : ''; return c; });
    j.deliveries.push(...g); }
  if (rand() < 0.15) g[0].idDeliveryStatus = 15; // motoboy ja saiu: nao pode mexer
  const ref = g[Math.floor(rand() * g.length)], longe = rand() < 0.35, dkm = longe ? 1.5 + rand() * 3 : 0.1 + rand() * 0.85, ang = rand() * 2 * Math.PI;
  const nv = JSON.parse(JSON.stringify(ref)); nv.idDelivery = 990000 + i; nv.intOrderDisplayId = 60000 + i; nv.idDeliveryGroup = 0; nv.idDeliveryPerson = 0; nv.deliveryPersonName = ''; nv.idDeliveryStatus = 14; nv.deliveryAddressComplement = ''; { const t = new Date(+f.split('-')[1].split('.')[0] - (14 + rand() * 10) * 60e3 - 3 * 3600e3).toISOString().slice(0, 19); nv.orderCreatedAt = t; nv.limitTime_OrderCreatedAt = t; }
  nv.deliveryAddressLatitude = ref.deliveryAddressLatitude + dkm / 111 * Math.cos(ang); nv.deliveryAddressLongitude = ref.deliveryAddressLongitude + dkm / (111 * Math.cos(ref.deliveryAddressLatitude * Math.PI / 180)) * Math.sin(ang);
  j.deliveries.push(nv); ctx._nivel = Math.floor(rand() * 5);
  let r; try { r = api.decide(j); } catch (e) { falha('ERRO no robo (sintetico)', e.message); continue; } cont.sint++;
  confere(loja, j, r, api, ctx, 'sint' + i + ' ' + loja);
  const loj = j.stores.find(s => Number(s.idMerchant) === M), L = [loj.storeLatitude, loj.storeLongitude], P = { lat: nv.deliveryAddressLatitude, lng: nv.deliveryAddressLongitude };
  const gp = g.map(d => ({ lat: d.deliveryAddressLatitude, lng: d.deliveryAddressLongitude })), max = [4, 5, 6, 6, 6][ctx._nivel] ?? 4;
  const perto = g.length === 2 ? gp.every(x => km(x.lat, x.lng, P.lat, P.lng) <= 3) : gp.some(x => km(x.lat, x.lng, P.lat, P.lng) <= 1);
  if (process.env.DBG == i) console.log(JSON.stringify({ g: g.map(d => [d.intOrderDisplayId, d.idDeliveryGroup, d.idDeliveryStatus, d.idDeliveryPerson, d.deliveryPersonName, +km(d.deliveryAddressLatitude, d.deliveryAddressLongitude, P.lat, P.lng).toFixed(2), Math.round(difAng(rumo(L[0], L[1], d.deliveryAddressLatitude, d.deliveryAddressLongitude), rumo(L[0], L[1], P.lat, P.lng)))]), r: r && (r.refazer || r.espera || r.resumo), nivel: ctx._nivel, logs: S.logs.slice(-3) }));
  const deve = g.length >= 2 && g.every(d => d.idDeliveryStatus === 14) && g.length < max && perto && gp.every(x => km(x.lat, x.lng, P.lat, P.lng) <= 3 && lado(L, x, P));
  const fez = r && r.refazer && String(r.refazer.novo) === String(nv.intOrderDisplayId);
  if (deve && fez) cont.sintAdd++; if (!deve && !fez) cont.sintNao++;
  if (fez && !deve) { const ok2 = Object.values(grupos).some(o => o !== g); if (!ok2) falha('acrescentou sem dever', 'sint' + i + ' ' + loja + ' ' + g.length + ' paradas, ' + dkm.toFixed(2) + ' km'); }
  if (deve && !fez) { // pode ter ido para outra rota elegivel ou ser lado limite (angulo do robo e por fatia): conta mas mostra
    if (!(r && r.refazer)) falha('NAO acrescentou e devia', 'sint' + i + ' ' + loja + ' ' + g.length + ' paradas, ' + dkm.toFixed(2) + ' km, max ' + max + (g[0].idDeliveryPerson ? ', com motoboy' : '')); }
}
// 3) SINTETICOS de rota nova: 1 a 7 prontos soltos (um grupo do mesmo lado + avulsos), motoboys livres 0 a 3
cont.nova = 0; cont.novaMontou = 0; cont.novaDeviaMontar = 0;
for (let i = 0; i < N && comGrupo.length; i++) { const [loja, f, j0] = comGrupo[Math.floor(rand() * comGrupo.length)];
  const { ctx, S, api } = contexto(loja); S.now = +f.split('-')[1].split('.')[0]; const M = api.MERCHANT;
  const j = JSON.parse(JSON.stringify(j0)); const loj = j.stores.find(s => Number(s.idMerchant) === M); const L = [loj.storeLatitude, loj.storeLongitude];
  j.deliveries = j.deliveries.filter(d => Number(d.idMerchant) !== M); const molde = (j0.deliveries || []).find(d => Number(d.idMerchant) === M); if (!molde) { i--; continue; }
  const nGrupo = Math.floor(rand() * 5), nAvulso = Math.floor(rand() * 3), base = rand() * 360, raio = 1 + rand() * 4, R = [];
  const poe = (angG, distK, k, minPronto) => { const c = JSON.parse(JSON.stringify(molde)); c.idDelivery = 700000 + i * 10 + k; c.intOrderDisplayId = 50000 + i * 10 + k; c.idDeliveryStatus = 14; c.idDeliveryGroup = 0; c.idDeliveryPerson = 0; c.deliveryPersonName = ''; c.deliveryAddressComplement = '';
    const a = angG * Math.PI / 180; c.deliveryAddressLatitude = L[0] + distK / 111 * Math.cos(a); c.deliveryAddressLongitude = L[1] + distK / (111 * Math.cos(L[0] * Math.PI / 180)) * Math.sin(a);
    const t = new Date(S.now - (15 + minPronto) * 60e3 - 3 * 3600e3).toISOString().slice(0, 19); c.orderCreatedAt = t; c.limitTime_OrderCreatedAt = t; R.push(c); };
  for (let k = 0; k < nGrupo; k++) poe(base + (rand() - 0.5) * 30, raio + (rand() - 0.5) * 1.2, k, rand() * 14);
  for (let k = 0; k < nAvulso; k++) poe(base + 120 + rand() * 120, 1 + rand() * 4, 5 + k, rand() * 14);
  if (!R.length) { i--; continue; } j.deliveries.push(...R);
  const livres = Math.floor(rand() * 4); j.deliveryPersons = [...(j.deliveryPersons || []).filter(p => Number(p.idMerchant) !== M), ...Array.from({ length: livres }, (_, k) => ({ idMerchant: M, idDeliveryPerson: 5000 + k, deliveryPersonName: 'Teste ' + k, flagActive: true, isUnavailable: false, isDelivering: false, isPendingOffer: false, deliveryPersonQueuePosition: k + 1 }))];
  let r; try { r = api.decide(j); } catch (e) { falha('ERRO no robo (rota nova)', e.message); continue; } cont.nova++;
  confere(loja, j, r, api, ctx, 'nova' + i + ' ' + loja + ' grupo ' + nGrupo + ' avulso ' + nAvulso + ' livres ' + livres);
  if (r && r.montar) cont.novaMontou++;
  const velhoGrupo = R.slice(0, nGrupo).some(c => (S.now - Date.parse(c.orderCreatedAt + '-03:00')) / 60e3 - 15 >= 10);
  if (nGrupo >= 3 && livres >= 1 && velhoGrupo) { cont.novaDeviaMontar++; if (!(r && r.montar)) falha('SEGUROU: 3+ prontos do mesmo lado, motoboy livre, 10+ min', 'nova' + i + ' ' + loja + ' grupo ' + nGrupo + ' livres ' + livres + ' | ' + (r && r.espera)); }
}
const porTipo = {}; for (const x of falhas) { const t = x.split(':')[0]; porTipo[t] = (porTipo[t] || 0) + 1; }
console.log(JSON.stringify({ mapas: mapas.length, ...cont, falhas: falhas.length, porTipo }, null, 1));
console.log(falhas.slice(0, 25).join('\n'));
