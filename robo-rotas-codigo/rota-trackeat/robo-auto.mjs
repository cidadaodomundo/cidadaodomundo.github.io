const JUNTAR_DESLIGADO = true; // 22/11 19h30: juntar em rota ja feita falhou 2x (pedido ja ofertado sai da lista)
// CDM - ROBO DE ROTAS SOZINHO (Agua Verde). 22/11/2026, pedido do Fabio: "voce tem que ser muito rapido".
// ESCUTA o mapa que a pagina do TrackEat ja pede (GetDashboardMapData, ~10 s) e decide como um despachante:
//   - rota vai para UM lado so (angulo a partir da loja) ou fica tudo pertinho (500 m);
//   - normal 3; 2 quando o 3o nao vem logo; 1 so perto do prazo; 4-5 se pouco motoboy livre ou muito pronto parado; ate 6 se tudo a 500 m;
//   - espera o 3o do mesmo lado no maximo 4 min (historico 01-21/11: mediana 15 min de cozinha, erro ~5 min).
// MODOS: sem LIGADO.txt = SO OLHA (escreve no log o que faria). Com LIGADO.txt = MONTA (chama montar-rota.mjs --confirmo --liberado-pico).
// PARAR: criar DESLIGADO.txt nesta pasta (para tudo na hora).
import fs from 'fs'; import { spawn } from 'child_process';
const DIR = 'C:\\CDM\\rota-trackeat\\', LOG = DIR + 'robo-auto.log';
const MERCHANT = 58, ANG = 35, PERTO_KM = 0.5, ESPERA_MAX = 4 * 60e3;
const log = s => { const l = new Date(Date.now() - 3 * 3600e3).toISOString().slice(11, 19) + ' ' + s; console.log(l); try { fs.appendFileSync(LOG, l + '\n'); } catch (e) {} };
const km = (a, b, c, d) => { const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r * Math.cos(a * r); return 6371 * Math.sqrt(x * x + y * y); };
const paradas = a => { const u = []; for (const d of a) if (!u.some(x => km(x.lat, x.lng, d.lat, d.lng) <= 0.04 && (x.apto || '') === (d.apto || ''))) u.push(d); /* 13/12 aptos diferentes = 2 */ return u.length; }; // 12/12 20h20 Fabio: mesmo predio = 1 entrega
const rumo = (a, b, c, d) => { const r = Math.PI / 180; return (Math.atan2((d - b) * Math.cos(a * r), c - a) / r + 360) % 360; };
const difAng = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
// 08/12 18h30 Fabio "sim" (regras do Alejo): PIZZA - 10 fatias no pico (11h-12h, 19h-21h), 8 fora; perto junta ate 3 fatias vizinhas, longe (3 km+) ate 2
const fatiaN = () => { const n = new Date(), h = n.getHours() + n.getMinutes() / 60; return (h >= 11 && h < 12) || (h >= 19 && h < 21) ? 10 : 8; };
const fatiaDif = (a, b) => { const n = fatiaN(), fa = Math.floor((((a % 360) + 360) % 360) / (360 / n)), fb = Math.floor((((b % 360) + 360) % 360) / (360 / n)); const d = Math.abs(fa - fb) % n; return Math.min(d, n - d); };
const fatiaOk = (x, d) => fatiaDif(x.ang, d.ang) <= ((x.dist >= 3 || d.dist >= 3) ? 1 : 2);
// hora do TrackEat: aceita ISO (sem fuso = Curitiba -03:00) ou dd/mm/aaaa hh:mm:ss
const hora = s => { if (!s) return NaN; s = String(s).trim(); let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) return Date.parse(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6] || '00'}-03:00`);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) return Date.parse(s + '-03:00'); return Date.parse(s); };
const prontoDesde = new Map((() => { try { return Object.entries(JSON.parse(fs.readFileSync(DIR + 'pronto-desde.json', 'utf8'))).map(([k, v]) => [isNaN(k) ? k : Number(k), v]); } catch { return []; } })()); const _inicio = Date.now(); let ocupado = false, ultAcao = 0, ultMapa = Date.now(), ultResumo = '';
// VIGIA (22/11): conta ao banco pessoal que esta vivo (rota_robo_batida). Se alguem mandou "PARAR ROBO" ao numero de IA, cria DESLIGADO.txt.
const SUPA = 'https://kqvoatdprjwxyadhvtdd.supabase.co/rest/v1/rpc/rota_robo_batida', SUPA_KEY = 'sb_publishable_tp_dgwYNsZZOC3uNYTuybw_mUDNHEmV';
let CHAVE = ''; try { CHAVE = fs.readFileSync('C:\\CDM\\Empresa\\Integracoes\\chaves-escritorio2\\rota_robo.chave.txt', 'utf8').trim(); } catch (e) {}
const banco = async (evento, texto = null, dados = {}) => { if (!CHAVE) return null; try {
  const r = await fetch(SUPA, { method: 'POST', headers: { apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_chave: CHAVE, p_evento: evento, p_texto: texto, p_dados: dados }), signal: AbortSignal.timeout(12000) });
  const j = await r.json(); if (j && j.parar && !fs.existsSync(DIR + 'DESLIGADO.txt')) { fs.writeFileSync(DIR + 'DESLIGADO.txt', 'PARAR ROBO pelo WhatsApp ' + new Date().toISOString());
    log('PARAR ROBO pelo WhatsApp'); await banco('alerta', 'Recebi PARAR ROBO pelo WhatsApp. Parei de montar rotas.'); process.exit(0); } return j; } catch (e) { return null; } };
let ultDados = {};
const GR = DIR + 'grupos-robo.json'; let meusGrupos = new Set(); try { meusGrupos = new Set(JSON.parse(fs.readFileSync(GR, 'utf8'))); } catch (e) {}
const pedsDoRobo = new Set();
const guardaGrupos = txt => { for (const m of String(txt).matchAll(/Grupo (\d+)/g)) meusGrupos.add(m[1]); try { fs.writeFileSync(GR, JSON.stringify([...meusGrupos].slice(-200))); } catch (e) {} };
/* 21/12 unico */ try { const v = JSON.parse(fs.readFileSync(DIR + 'vivo.txt', 'utf8')); if (v.pid !== process.pid && Date.now() - v.em < 120000) { let vivo = false; try { process.kill(v.pid, 0); vivo = true; } catch (e) {} if (vivo) { console.log('ja tem robo vivo ' + v.pid); process.exit(0); } } } catch (e) {}
const _vivo = () => { try { fs.writeFileSync(DIR + 'vivo.tmp', JSON.stringify({ em: Date.now(), mapa_ha_s: Math.round((Date.now() - ultMapa) / 1000), pid: process.pid })); fs.renameSync(DIR + 'vivo.tmp', DIR + 'vivo.txt'); } catch (e) {} };
_vivo(); setInterval(() => { try { const v = JSON.parse(fs.readFileSync(DIR + 'vivo.txt', 'utf8')); if (v.pid !== process.pid && Date.now() - v.em < 60000) { let vivo = false; try { process.kill(v.pid, 0); vivo = true; } catch (e) {} if (vivo && v.pid < process.pid) { log('DUPLICADO: ja tem robo ' + v.pid + ', saio'); process.exit(0); } } } catch (e) {} _vivo(); }, 30000);
setInterval(() => banco('batida', null, { ligado: fs.existsSync(DIR + 'LIGADO.txt'), mapa_ha_s: Math.round((Date.now() - ultMapa) / 1000), ...ultDados }), 60000);

/* 14/12 icone da equipe (Fabio 13/12): le rota_robo_comando_ler e pausa/religa */
const LOJA_CMD = DIR.includes('rota-sb') ? 'SB' : DIR.includes('rota-ahu') ? 'AHU' : 'AV';
let _cmdEm; try { _cmdEm = fs.readFileSync(DIR + 'comando-visto.txt', 'utf8').trim(); } catch (e) { _cmdEm = ''; }
setInterval(async () => { if (!CHAVE) return; try {
  const r = await fetch(SUPA.replace('rota_robo_batida', 'rota_robo_comando_ler'), { method: 'POST', headers: { apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_chave: CHAVE, p_loja: LOJA_CMD }), signal: AbortSignal.timeout(10000) });
  const j = await r.json(); if (!j || !j.ok || !j.acao || !j.em) return;
  if (!_cmdEm) { _cmdEm = j.em; fs.writeFileSync(DIR + 'comando-visto.txt', j.em); return; }
  if (j.em === _cmdEm) return; _cmdEm = j.em; fs.writeFileSync(DIR + 'comando-visto.txt', j.em);
  if (j.acao === 'parar') { for (const a of ['LIGADO.txt', 'LIGADO-noite.txt']) if (fs.existsSync(DIR + a)) fs.renameSync(DIR + a, DIR + 'LIGADO-pausa.txt'); log('ICONE equipe: PARAR robo'); banco('alerta', 'Equipe apertou PARAR ROBO no icone (' + LOJA_CMD + ')'); }
  else { if (fs.existsSync(DIR + 'LIGADO-pausa.txt')) fs.renameSync(DIR + 'LIGADO-pausa.txt', DIR + 'LIGADO.txt'); log('ICONE equipe: LIGAR robo'); banco('alerta', 'Equipe apertou LIGAR ROBO no icone (' + LOJA_CMD + ')'); }
} catch (e) {} }, 15000);


// MEDIDOR (22/11, Fabio: "meca quanto tempo ta demorando depois que voce botou como pronto... se tem motoboy na loja, por que ele nao foi").
// Para cada rota que o robo montou: hora montada, hora que um motoboy ficou com ela, hora que saiu da loja; a cada leitura anota
// quantos motoboys estavam NA LOJA (GPS a ate 250 m) e livres. Ao sair, escreve no log e no banco (evento 'rota', dados.medida).
let acomp = new Map(); try { acomp = new Map(JSON.parse(fs.readFileSync(DIR + 'acomp.json', 'utf8')).map(([k, v]) => [Number(k), v])); } catch (e) {}
setInterval(() => { try { fs.writeFileSync(DIR + 'acomp.json', JSON.stringify([...acomp])); } catch (e) {} }, 15000); // grupo -> {montada, peds, livresAoMontar, motoboy, comMotoboy, leituras, naLoja, livreNaLoja}
let fechados = new Set([65144, 65145, 65147, 65148, 65160, 65172]); try { fechados = new Set(JSON.parse(fs.readFileSync(DIR + 'fechados.json', 'utf8'))); } catch (e) {}
const H = t => new Date(t - 3 * 3600e3).toISOString().slice(11, 16);
function mede(j, ds, L, agora) {
  const motos = (j.deliveryPersons || []).filter(p => Number(p.idMerchant) === MERCHANT && p.flagActive);
  const naLoja = motos.filter(p => p.latitude && km(L[0], L[1], p.latitude, p.longitude) <= 0.25);
  const livreNaLoja = naLoja.filter(p => !p.isDelivering && !p.isUnavailable && !p.isPendingOffer);
  for (const d of ds) if (d.grupo && (pedsDoRobo.has(String(d.ped)) || meusGrupos.has(String(d.grupo))) && !acomp.has(d.grupo) && !fechados.has(d.grupo) && d.st === 14)
    acomp.set(d.grupo, { montada: agora, peds: ds.filter(x => x.grupo === d.grupo).map(x => x.ped), motoboy: null, comMotoboy: 0, leituras: 0, naLoja: 0, livreNaLoja: 0 });
  for (const [g, a] of acomp) { const itens = ds.filter(x => x.grupo === g);
    if (!itens.length) { acomp.delete(g); continue; }
    const orig = j.deliveries.find(x => x.idDeliveryGroup === g) || {}; const rid = orig.idDeliveryPerson || 0, nome = orig.deliveryPersonName || '';
    if (rid && !a.comMotoboy) { a.comMotoboy = agora; a.motoboy = nome; }
    else if (nome && a.motoboy && nome !== a.motoboy) { a.trocas = (a.trocas || []).concat(`${a.motoboy} ficou ${((agora - a.comMotoboy) / 60e3).toFixed(1)} min com a rota e foi trocado por ${nome} as ${H(agora)}`); a.motoboy = nome; a.comMotoboy = agora; }
    if (rid) { const p = motos.find(m => m.idDeliveryPerson === rid); if (p) { const t = agora - (a.ultT || agora); a.ultT = agora;
        if (p.latitude && km(L[0], L[1], p.latitude, p.longitude) <= 0.25) a.motoNaLojaMs = (a.motoNaLojaMs || 0) + t; if (p.isPendingOffer) a.ofertaMs = (a.ofertaMs || 0) + t; } }
    if (itens.every(x => x.st === 14)) { a.leituras++; if (!rid) { if (naLoja.length) a.naLoja++; if (livreNaLoja.length) a.livreNaLoja++; } continue; }
    const espera = (agora - a.montada) / 60e3, semMoto = a.comMotoboy ? (a.comMotoboy - a.montada) / 60e3 : espera;
    let motivo = espera <= 3 ? 'saiu rapido' : !a.comMotoboy || semMoto > 2
      ? (a.livreNaLoja > a.leituras / 3 ? 'TINHA MOTOBOY LIVRE NA LOJA e demorou para alguem pegar' : a.naLoja > a.leituras / 3 ? 'motoboys na loja mas ocupados/indisponiveis' : 'nenhum motoboy na loja: esperou alguem voltar')
      : 'motoboy ja tinha a rota e demorou para sair (' + Math.round(espera - semMoto) + ' min)';
    const txt = `rota ${g} (${a.peds.map(p => '#' + p).join('+')}): montada ${H(a.montada)}, motoboy ${a.motoboy || '?'} ${a.comMotoboy ? 'as ' + H(a.comMotoboy) : ''}, saiu ${H(agora)} = ${espera.toFixed(1)} min | ${motivo} | motoboy NA LOJA com a rota na mao: ${((a.motoNaLojaMs || 0) / 60e3).toFixed(1)} min; oferta sem aceitar: ${((a.ofertaMs || 0) / 60e3).toFixed(1)} min${a.trocas ? ' | TROCAS: ' + a.trocas.join('; ') : ''}`;
    log('MEDIDA ' + txt); banco('rota', null, { medida: { grupo: g, pedidos: a.peds, montada: a.montada, com_motoboy: a.comMotoboy, saiu: agora, espera_min: +espera.toFixed(1), motoboy: a.motoboy, id_motoboy: rid, motivo, trocas: a.trocas || [], moto_na_loja_min: +((a.motoNaLojaMs || 0) / 60e3).toFixed(1), oferta_sem_aceitar_min: +((a.ofertaMs || 0) / 60e3).toFixed(1) } });
    acomp.delete(g); fechados.add(g); try { fs.writeFileSync(DIR + 'fechados.json', JSON.stringify([...fechados].slice(-300))); } catch (e) {} }
  // volta estimada de quem esta na rua (GPS ate a loja, ~25 km/h + 2 min): usado no resumo
  const volta = motos.filter(p => p.isDelivering && p.latitude).map(p => km(L[0], L[1], p.latitude, p.longitude) * 2.4 + 2).sort((a, b) => a - b);
  globalThis._volta = volta.length ? Math.round(volta[0]) : null; globalThis._naLoja = naLoja.length;
}

function decide(j) {
  const loja = (j.stores || []).find(s => Number(s.idMerchant) === MERCHANT); if (!loja) return null; globalThis._viuLoja = Date.now();
  const L = [loja.storeLatitude, loja.storeLongitude], agora = Date.now(); globalThis._L = L;
  const ds = (j.deliveries || []).filter(d => Number(d.idMerchant) === MERCHANT).map(d => ({
    id: d.idDelivery, ped: d.intOrderDisplayId, st: d.idDeliveryStatus, grupo: d.idDeliveryGroup || 0, ent: d.idDeliveryPerson || 0,
    lat: d.deliveryAddressLatitude, lng: d.deliveryAddressLongitude, apto: (String(d.deliveryAddressComplement || '').match(/\d+/g) || []).join('-'), bairro: d.deliveryAddressDistrict || '',
    criado: hora(d.orderCreatedAt), limite: hora(d.limitTime_OrderCreatedAt), _c: d.orderCreatedAt, _l: d.limitTime_OrderCreatedAt, compl: [d.deliveryAddressComplement, d.deliveryAddressReference, d.deliveryAddress, d.deliveryAddressStreet].filter(x => typeof x === 'string').join(' ') }));
  try { compara(ds, agora); } catch (e) {}
  try { globalThis._esperando = [...meusGrupos].filter(g => { const no = ds.filter(d => String(d.grupo) === String(g)); return no.length && no.every(d => d.st === 14 && !d.ent); }).length; } catch (e) { globalThis._esperando = 0; }
  /* 12/12 refaz */ if (/* 23/12 RELIGADO (Fabio 21/12: 4o, 5o, 6o na rota montada, mesmo motoboy) */ !globalThis._semRefaz && fs.existsSync(DIR + 'LIGADO.txt')) { for (const d of ds) { d.dist = km(L[0], L[1], d.lat, d.lng); d.ang = rumo(L[0], L[1], d.lat, d.lng); } globalThis._refeitos = globalThis._refeitos || new Set(); const soltos = ds.filter(d => d.st === 14 && !d.grupo && d.lat);
    for (const g of new Set(ds.filter(d => d.grupo).map(d => String(d.grupo)))) /* 15/12 Fabio: qualquer rota montada sem motoboy pode receber pedido */ { if (globalThis._refeitos.has(String(g))) continue; globalThis._pedRef = globalThis._pedRef || new Set(); if (ds.some(d => String(d.grupo) === String(g) && globalThis._pedRef.has(String(d.ped)))) continue; const no = ds.filter(d => String(d.grupo) === String(g)); if (no.length < 2 || !no.every(d => d.st === 14 && d.lat && !(d.ent && fs.existsSync(DIR + 'refaz-sem-motoboy.txt'))) /* 23/12 Fabio: qualquer rota que ainda nao saiu, com ou sem motoboy (mesmo motoboy via --para) */ /* 16/12 Fabio: com motoboy so rota do robo, mesmo motoboy; antes 15/12 23h37 Fabio: NAO mexer em rota com motoboy marcado (trocava o motoboy) */ || no.length >= ([4, 5, 6, 6, 6][globalThis._nivel ?? 0] ?? 4)) continue; /* 15/12 21h55: MAX_N ainda nao existe aqui (derrubava o robo) */ /* 14/12 Fabio/equipe: rota do robo sem motoboy recebe vizinho pronto */
      const _para = no.some(d => d.ent) ? String(((j.deliveries || []).find(x => String(x.idDeliveryGroup) === String(g) && x.deliveryPersonName) || {}).deliveryPersonName || '') : ''; if (no.some(d => d.ent) && !_para) continue;
      const c = soltos.filter(d => (no.length === 2 ? no.every(x => km(x.lat, x.lng, d.lat, d.lng) <= 3) : no.some(x => km(x.lat, x.lng, d.lat, d.lng) <= 1)) && no.every(x => km(x.lat, x.lng, d.lat, d.lng) <= 3 && (km(x.lat, x.lng, d.lat, d.lng) <= 1.5 || difAng(x.ang, d.ang) <= 75)) /* 23/12: nunca misturar direcao (ate 75 graus, ou vizinho a 1,5 km) */).sort((p, q) => km(no[0].lat, no[0].lng, p.lat, p.lng) - km(no[0].lat, no[0].lng, q.lat, q.lng))[0];
      if (c) { globalThis._refeitos.add(String(g)); const _o = [...no].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)); let _i = 0, _m = 1e9; _o.forEach((x, i) => { const k = km(x.lat, x.lng, c.lat, c.lng); if (k < _m) { _m = k; _i = i; } }); const _p = _o.map(d => d.ped); return { resumo: 'refaz', refazer: { grupo: g, peds: _p.slice(0, _i + 1), novo: c.ped, depois: _p.slice(_i + 1), para: _para } }; } } }
  for (const d of ds) if (d.grupo && pedsDoRobo.has(String(d.ped)) && !meusGrupos.has(String(d.grupo))) guardaGrupos('Grupo ' + d.grupo);
  for (const d of ds) { d.dist = km(L[0], L[1], d.lat, d.lng); d.ang = rumo(L[0], L[1], d.lat, d.lng); }
  try { mede(j, ds, L, agora); } catch (e) {}
  const _seg = (() => { try { return new Set(fs.readFileSync(DIR + 'segura.txt', 'utf8').match(/\d+/g) || []); } catch (e) { return new Set(); } })(); const prontos = ds.filter(d => d.st === 14 && !d.grupo && !_seg.has(String(d.ped)) && !(globalThis._larga && globalThis._larga.has(String(d.ped))) /* 23/12 */);
  for (const d of prontos) if (!prontoDesde.has(d.id)) prontoDesde.set(d.id, (agora - _inicio < 60e3 && d.criado) ? Math.min(agora, d.criado + 15 * 60e3) : agora);
  for (const k of [...prontoDesde.keys()]) if (!prontos.find(d => d.id === k)) prontoDesde.delete(k); try { fs.writeFileSync(DIR + 'pronto-desde.json', JSON.stringify(Object.fromEntries(prontoDesde))); } catch {}
  const preparo = ds.filter(d => d.st === 1);
  const livres = (j.deliveryPersons || []).filter(p => Number(p.idMerchant) === MERCHANT && p.flagActive && !p.isUnavailable && !p.isDelivering && p.deliveryPersonQueuePosition > 0).length;
  globalThis._ds = ds; /* 12/12 adiantada so olhando */ try { if (false /* 12/12 20h23 adiantada DESLIGADA: misturou lados 77848 */ && livres === 0 && Date.now() - (globalThis._ultAdi || 0) > 120000) { const soltos = ds.filter(d => d.st === 14 && !d.grupo && d.lat), coz = ds.filter(d => d.st === 1 && !d.grupo && d.lat && (agora - Date.parse(d._c)) / 60e3 >= 12);
    const A0 = soltos[0] || coz[0]; if (A0) { const viz = [...soltos, ...coz].filter(d => d !== A0 && km(A0.lat, A0.lng, d.lat, d.lng) <= 3).sort((p, q) => km(A0.lat, A0.lng, p.lat, p.lng) - km(A0.lat, A0.lng, q.lat, q.lng)).slice(0, 2);
      const g = [A0, ...viz]; if (g.length === 3 && g.some(d => d.st === 1)) { globalThis._ultAdi = Date.now(); log('ADIANTADA (so olhando) ' + g.map(d => '#' + d.ped + (d.st === 1 ? '(cozinha ' + Math.round((agora - Date.parse(d._c)) / 60e3) + ' min)' : '(pronto)')).join(' + ') + ' | motoboys livres 0'); if (fs.existsSync(DIR + 'LIGADO.txt')) return { resumo: 'adiantada', montar: g, adiantada: true, por: 'ADIANTADA (sem motoboy livre; cozinha 12+ min)' }; } } } } catch (e) {}
  const _fila = (j.deliveryPersons || []).filter(p => Number(p.idMerchant) === MERCHANT && p.flagActive && !p.isUnavailable && p.deliveryPersonQueuePosition > 0).sort((a, b) => a.deliveryPersonQueuePosition - b.deliveryPersonQueuePosition)[0];
  const fila1Ocupado = !!_fila && (_fila.isPendingOffer || (j.deliveries || []).some(d => d.idDeliveryGroup && d.idDeliveryStatus === 14 && d.idDeliveryPerson === _fila.idDeliveryPerson));
  // 23/11: com 0-1 motoboy livre e bastante pedido, a equipe faz rota de 4 (aprendiz 22/11: 24 de 28 rotas com 4)
  let ALVO = 3; /* 13/12 18h15 Fabio: ALVO/max pelo cenario (ALVO_N/MAX_N) */ const ALVO_N = [3, 4, 4, 5, 5], MAX_N = [4, 5, 6, 6, 6]; /* 13/12 20h29 Fabio: rota de 4, 5, 6 */ // 23/11 11h14 Fabio: "continua mandando com 3"
  // REGUA 25/11 22h15 (Fabio aprovou, so olhando): tamanho da rota pelo PROXIMO DA FILA e pelo dia. Nao escolhe motoboy nem mexe na fila.
  // Almoco = 3 sempre. Jantar: ter/qua 3; seg/qui 3 ou 4 (4o so bem pertinho, 800 m); sex/sab/dom ate 4 (4o do mesmo lado, ate 1,5 km). Nunca 5.
  // Rota de 4 so se o proximo da fila for do grupo bom; grupo pior e os demais ficam em 3. Fonte: relatorio Google Doc 1zj4Sjd_...
  { const br = new Date(agora - 3 * 3600e3), dow = br.getUTCDay(), hm = br.getUTCHours() * 60 + br.getUTCMinutes();
    const nome = _fila ? String(_fila.deliveryPersonName || _fila.name || _fila.nome || _fila.deliveryPerson || '') : '';
    const n = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const grupo = BONS.some(x => n(nome).includes(n(x))) ? 'bom' : PIORES.some(x => n(nome).includes(n(x))) ? 'pior' : 'demais';
    const turno = hm < 16 * 60 ? 'almoco' : 'jantar';
    let dist4 = 0; if (turno === 'jantar' && grupo === 'bom') dist4 = [1, 4].includes(dow) ? 0.8 : [5, 6, 0].includes(dow) ? 1.5 : 0;
    globalThis._regua = { nome: nome || '?', grupo, turno, dia: ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'][dow], max: dist4 ? 4 : 3, dist4 };
    // 02/12 22h30 Fabio aprovou (so olhando): SINCRONIA COM O ROBO DE TEMPO DO ERP. Mesma conta dele: pedidos abertos por motoboy
    // (AV: almoco 1,5/2,5/4/5; jantar 3/4/5/6 -> Medio/Dificil/Chuva/Apocalipse). Tempo alto = falta motoboy = rota maior (Alejo).
    // Padrao/Medio 3; Dificil ate 4 (4o ate 1,5 km); Chuva/Apocalipse ate 5 (mesma direcao, ate 1,5 km).
    const abertos = ds.filter(d => d.st === 1 || d.st === 14).length;
    const ativos = (j.deliveryPersons || []).filter(p => Number(p.idMerchant) === MERCHANT && p.flagActive).length; // conta tambem quem esta na rua
    const carga = abertos / Math.max(1, ativos), deg = turno === 'almoco' ? [1.5, 2.5, 4, 5] : [3, 4, 5, 6];
    const nivel = deg.filter(x => carga >= x).length, NOMES = ['Padrao', 'Medio', 'Dificil', 'Chuva', 'Apocalipse']; globalThis._nivel = nivel; ALVO = ALVO_N[nivel] ?? 3;
    const r = globalThis._regua; r.tempo = NOMES[nivel]; r.carga = Math.round(carga * 10) / 10; r.abertos = abertos; r.ativos = ativos;
    if (nivel >= 3) { r.max = 6; /* 12/12 Fabio: maximo 6 */ r.dist4 = Math.max(r.dist4, 1.5); } else if (nivel === 2) { r.max = Math.max(r.max, 5); r.dist4 = Math.max(r.dist4, 1.5); } }
  const resumo = `prontos sem rota ${prontos.length} | em preparo ${preparo.length} | motoboys livres na fila ${livres}`;
  if (!prontos.length) return { resumo };
  // o mais antigo pronto puxa a rota
  const _iso = d => !prontos.some(x => x !== d && km(x.lat, x.lng, d.lat, d.lng) <= 3);
  prontos.sort((a, b) => (_iso(a) - _iso(b)) || prontoDesde.get(a.id) - prontoDesde.get(b.id) || a.criado - b.criado);
  const A = prontos[0], esperaA = agora - prontoDesde.get(A.id); globalThis._soltar = false; globalThis._prazo = null; globalThis._dupla = false; globalThis._tranq = false;
  // perto da loja (menos de 1 km) o angulo engana: ai vale a distancia entre os dois (ate 1,5 km)
  const mesmoLado = d => { const entre = km(A.lat, A.lng, d.lat, d.lng); if (entre <= PERTO_KM) return true;
    if (Math.min(A.dist, d.dist) < 1) return entre <= 1.5 && difAng(d.ang, A.ang) <= 75; return fatiaOk(A, d) && entre <= 3; }; // 08/12 18h36: 3931+3930 (Fabio) nao juntava; perto ate 2 fatias do mais antigo, longe 1, ate 3 km
  const vizinhos = prontos.slice(1).filter(mesmoLado).sort((a, b) => difAng(a.ang, A.ang) - difAng(b.ang, A.ang));
  const pertinho = [A, ...prontos.slice(1).filter(d => km(A.lat, A.lng, d.lat, d.lng) <= PERTO_KM)];
  let max = MAX_N[globalThis._nivel ?? 0] ?? 3; /* 13/12 cenario */
  let rota = pertinho.length >= 4 ? pertinho.slice(0, 6) : [A, ...vizinhos].slice(0, max);
  // vale esperar o 3o? pedido do mesmo lado na cozinha ha 16+ min, cozinha nao cheia, e ainda dentro dos 4 min
  // historico: mediana 15 min de cozinha -> com 11+ min ja passados, falta ~4 min; com 7+ min, falta ~8 min
  const cozinha = d => (agora - d.criado) / 60e3;
  const quase = preparo.filter(d => mesmoLado(d) && cozinha(d) >= 11).sort((a, b) => cozinha(b) - cozinha(a));
  const parceiro = preparo.filter(d => mesmoLado(d) && cozinha(d) >= 7).sort((a, b) => cozinha(b) - cozinha(a));
  // folga: pedido com menos de 35 min de vida (o limite do TrackEat e o da cozinha, 20 min, nao o do cliente)
  const folgaA = 35 - (agora - A.criado) / 60e3 - A.dist * 2 - (predio(A) ? 2 : 0);
  if (paradas(rota) < 3 && quase.length && preparo.length < 16 && esperaA < ESPERA_MAX && folgaA > 0 && livres < 2) // 08/12 18h32 Fabio: com motoboy parado nao segura pronto
    return { resumo, espera: `espero o #${quase[0].ped} (${quase[0].bairro}, cozinha ha ${Math.round((agora - quase[0].criado) / 60e3)} min) para juntar com ${rota.map(d => '#' + d.ped).join('+')}` };
  if (rota.length === 1 && !(livres > 0 && prontos.length >= 3) && esperaA < 5 * 60e3 && (folgaA > 0 || parceiro.length) && (parceiro.length || esperaA < 3 * 60e3)) // 08/12 19h16 Fabio "monta rapido": espera parceiro no max 5 min
    return { resumo, espera: `#${A.ped} (${A.bairro}) sozinho: espero ${parceiro.length ? 'o #' + parceiro[0].ped + ' (' + parceiro[0].bairro + ', cozinha ha ' + Math.round(cozinha(parceiro[0])) + ' min)' : 'parceiro'}` };
  // (0) 22/11 Fabio: "pode mandar os dois com o mesmo entregador". Rota que O ROBO montou, ainda toda na loja (pronto p/ retirada),
  // com menos de 3 e do mesmo lado: o pedido novo entra junto (seleciona tudo de novo e confirma = grupo novo, mesmo motoboy da fila).
  if (paradas(rota) < 3) { const grupos = {}; for (const d of ds) if (d.grupo && meusGrupos.has(String(d.grupo))) (grupos[d.grupo] ||= []).push(d);
    for (const g of Object.values(grupos)) { if (JUNTAR_DESLIGADO || g.some(d => d.st !== 14) || g.length + rota.length > 3) continue;
      if (g.some(d => mesmoLado(d) || (km(A.lat, A.lng, d.lat, d.lng) <= 2.5 && (Math.min(A.dist, d.dist) < 1 || difAng(d.ang, A.ang) <= 70)))) {
        rota = [...rota, ...g]; rota.sort((a, b) => a.dist - b.dist);
        return { resumo, montar: rota, por: `junto #${A.ped} (${A.bairro}) na rota ${g[0].grupo} que ainda nao saiu (${g.map(d => '#' + d.ped).join('+')})` }; } } }
  // 22/11 19h35 Fabio: "NO MINIMO 3, nem que tenha que esperar um pedido ficar pronto". Sem excecao de prazo.
  // Pronto ha 10+ min e ainda sem 3 do mesmo lado: completa com os prontos mais perto do mais antigo (mesmo de outro lado).
  // Menos de 3 so se nao existir 3 prontos na loja e o mais antigo ja estiver pronto ha 30 min (fim de noite).
  if (paradas(rota) < 3) {
    if (esperaA >= (livres >= 2 ? 6 : 10) * 60e3 /* 12/12 19h20: com 2+ motoboys parados nao segura pronto mais de 6 min */ || (livres > 0 && prontos.length >= 3)) {
      // completa com os prontos mais perto, todos a no maximo 3 km entre si (porteiro). Se o mais antigo nao fecha 3, tenta outro como ancora.
      const cabe = (g, d) => g.every(x => km(x.lat, x.lng, d.lat, d.lng) <= 3 && fatiaOk(x, d));
      const monta = an => { const g = [an]; for (const d of prontos.filter(x => x !== an).sort((a, b) => km(an.lat, an.lng, a.lat, a.lng) - km(an.lat, an.lng, b.lat, b.lng))) if (paradas(g) < ALVO && cabe(g, d)) g.push(d); return g; };
      let g = monta(A); if (g.length < 3) for (const B of prontos) { const gb = monta(B); if (paradas(gb) >= 3) { g = gb; break; } }
      if (paradas(g) >= 3) rota = g;
      // 22/11 19h43 Fabio: "tem pedido pronto e motoboy esperando". Motoboy livre e nao existe 3 perto entre si: sai o melhor grupo possivel.
      else if (livres > 0) { let best = g; for (const B of prontos) { const gb = monta(B); if (gb.length > best.length) best = gb; } { const qp = preparo.filter(p => best.some(x => km(x.lat, x.lng, p.lat, p.lng) <= 1.5) && cozinha(p) >= 6).sort((p, q) => cozinha(q) - cozinha(p))[0];
          // 22/11 19h46 Fabio ("esses tem que sair juntos"): pedido quase pronto a poucas quadras entra na rota; espera ele (ate 20 min pronto).
          if (qp && best.length < 3 && esperaA < 20 * 60e3 && livres < 2) return { resumo, espera: `${best.map(d => '#' + d.ped).join('+')} espero o #${qp.ped} (${qp.bairro}, cozinha ha ${Math.round(cozinha(qp))} min, pertinho)` }; }
        rota = best; globalThis._soltar = true; } }
    { const faltam = (() => { const idade = (agora - Date.parse(A._c)) / 60e3; return (isFinite(idade) ? 52 - idade /* 12/12 15h55 Fabio: 3 e preferencia, dupla so com pedido ~32 min */ : 99) - (predio(A) ? 2 : 0); })() /* 12/12: prazo do cliente ~45 min desde o pedido */;
      // 02/12 Alejo: perto (menos de 3 km) tem que estar em rota com 20 min; longe com 25 min
      if (paradas(rota) < 3 && faltam < (A.dist >= 3 ? ((globalThis._regua && globalThis._regua.max >= 4) ? 30 : 25) : 20)) { /* 08/12 Alejo/Fabio: longe 25 min em rota de 3, 30 em rota de 4-5 */ if (rota.length >= 2) { const t3 = prontos.filter(d => !rota.includes(d) && rota.every(x => km(x.lat, x.lng, d.lat, d.lng) <= 3.5)).sort((p, q) => km(A.lat, A.lng, p.lat, p.lng) - km(A.lat, A.lng, q.lat, q.lng))[0]; if (t3) rota.push(t3); /* 20h01: completa o 3o */ globalThis._soltar = true; globalThis._prazo = Math.round(faltam); }
        else { // 08/12 18h33 Fabio "tem pedido pronto": o atrasado sozinho fica com a equipe, mas os OUTROS prontos seguem saindo
          const outros = prontos.filter(x => x !== A); let bg = [];
          // 08/12 18h38 Fabio: "se aparecer outro do lado, voce monta... 100% da sua rota": o atrasado vai com o pronto mais perto (ate 3 km)
          const perto = outros.filter(d => km(A.lat, A.lng, d.lat, d.lng) <= 3 && fatiaOk(A, d)) /* 21h07: #3978 Reboucas + #3984 Batel = lados diferentes; so o mesmo lado */.sort((p, q) => km(A.lat, A.lng, p.lat, p.lng) - km(A.lat, A.lng, q.lat, q.lng)), par = perto[0];
          // 08/12 20h00 Fabio "tinha 3 pertinho": leva os 2 mais perto (rota de 3) quando existem; so sai de 2 se nao houver 3o
          if (par) { rota = [A, ...perto.slice(0, 2)]; if (rota.length === 2) { const t3b = outros.filter(d => !rota.includes(d) && rota.every(x => km(x.lat, x.lng, d.lat, d.lng) <= 3.5)).sort((p, q) => km(A.lat, A.lng, p.lat, p.lng) - km(A.lat, A.lng, q.lat, q.lng))[0]; if (t3b) rota.push(t3b); /* 12/12 17h15 Fabio: completa a dupla com o pronto mais perto */ } globalThis._soltar = true; globalThis._dupla = rota.length === 2; globalThis._prazo = Math.round(faltam); } else
          for (const B of outros) { const g = [B]; for (const d of outros) if (d !== B && g.length < 3 && g.every(x => km(x.lat, x.lng, d.lat, d.lng) <= 3 && fatiaOk(x, d))) g.push(d); if (g.length > bg.length) bg = g; }
          if (par) {} else if (bg.length >= 2 && livres >= 2) { rota = bg; globalThis._soltar = true; if (bg.length === 2) globalThis._dupla = true; }
          else return { resumo, espera: `#${A.ped} com prazo apertado (${Math.round(faltam)} min para entregar) e sozinho: equipe decide` }; } } }
    // 08/12 17h25 Fabio: "qdo sao poucos motoboys da pra mandar 2 ... o importante e gastar o minimo possivel de garantido".
    // Movimento fraco (menos de 6 na cozinha) e 2+ motoboys parados na fila: sai rota de 2 da mesma direcao, para dividir as entregas.
    if (/* 15/12 Fabio: rota de 2 so quando bem tranquilo */ (((h => h >= 600 && h < 680)(new Date().getHours() * 60 + new Date().getMinutes())) /* 17/12 Fabio: 10h-11h20 de 2 a vontade */ || (prontos.length <= 2 && preparo.length < 6)) /* 16/12 Fabio: 2 so com loja vazia (carga enganava com muitos motoboys) */ && livres >= 2 && esperaA >= 6 * 60e3 && paradas(rota) === 2 && fatiaOk(rota[0], rota[1]) && km(rota[0].lat, rota[0].lng, rota[1].lat, rota[1].lng) <= 3 && (km(rota[0].lat, rota[0].lng, rota[1].lat, rota[1].lng) <= 1.5 || difAng(rota[0].ang, rota[1].ang) <= 75) /* 23/12 */) { globalThis._soltar = true; globalThis._dupla = true; globalThis._tranq = true; log('TRANQUILO: rota de 2 liberada (prontos ' + prontos.length + ', cozinha ' + preparo.length + ', livres ' + livres + ')'); }
    if ((paradas(rota) < 3 || (paradas(rota) < ALVO && esperaA < 6 * 60e3 && livres < 2)) && !globalThis._soltar && esperaA < 30 * 60e3)
      return { resumo, espera: `minimo 3: ${rota.map(d => '#' + d.ped).join('+')} esperando completar (pronto ha ${Math.round(esperaA / 60e3)} min)` };
    if (paradas(rota) < 3 && !globalThis._soltar) { for (const d of rota) (globalThis._larga ||= new Set()).add(String(d.ped)); /* 23/12 */ return { resumo, espera: `${rota.map(d => '#' + d.ped).join('+')} sem 3o ha 30+ min: equipe decide, sigo com os outros prontos` }; }
  }
  { const _ok = (x, y) => km(x.lat, x.lng, y.lat, y.lng) <= 1.5 || difAng(rumo(L[0], L[1], x.lat, x.lng), rumo(L[0], L[1], y.lat, y.lng)) <= 90; const _k = []; for (const d of rota) if (_k.every(x => _ok(x, d))) _k.push(d); rota = _k; } /* 24/12 lado90 */
  if (paradas(rota) < 3 && !(paradas(rota) === 2 && globalThis._tranq)) return { resumo, espera: `${rota.map(d => '#' + d.ped).join('+')} sem 3o do mesmo lado: equipe decide (robo so monta 3+, ou 2 na hora tranquila)` }; /* 23/12 */
  // 27/11: a regua manda no tamanho (antes, o "todos a 500 m" e o "pouco motoboy" ainda deixavam passar 4+ no almoco)
  { const _out = []; for (const d of rota) { if (paradas([..._out, d]) > globalThis._regua.max) continue; _out.push(d); } rota = _out; } /* 23/12 corta por paradas */
  if (fila1Ocupado) return { resumo, espera: `1o da fila ja tem rota na mao: espero ele sair para lancar ${rota.map(d => '#' + d.ped).join('+')}` };
  // 23/11 12h01 Fabio: "quando tiver bem pertinho, pode aumentar para 4" (ate 800 m de uma parada e mesmo lado)
  while (paradas(rota) >= 3 && rota.length < globalThis._regua.max && globalThis._regua.dist4) { const n0 = rota.length; const q = prontos.filter(d => !rota.includes(d) && rota.some(x => km(x.lat, x.lng, d.lat, d.lng) <= globalThis._regua.dist4) && rota.every(x => fatiaOk(x, d))).sort((p, r) => Math.min(...rota.map(x => km(x.lat, x.lng, p.lat, p.lng))) - Math.min(...rota.map(x => km(x.lat, x.lng, r.lat, r.lng))))[0]; if (q) rota.push(q); else break; }
  rota = melhorOrdem(L, rota);
  const _rg = globalThis._regua; const prazo = globalThis._prazo; globalThis._prazo = null;
  return { resumo, montar: rota, prazo, regua: _rg, por: `tempo ${_rg.tempo} (${_rg.abertos} abertos/${_rg.ativos} motoboys = ${_rg.carga}) | regua ${_rg.turno} ${_rg.dia}, proximo da fila ${_rg.nome} (${_rg.grupo}, max ${_rg.max})${prazo != null ? ', PRAZO ' + prazo + ' min' : ''} | ${rota.length} pedido(s) para ${A.bairro}${pertinho.length >= 4 ? ' (todos a 500 m)' : ''}; mais antigo pronto ha ${Math.round(esperaA / 60e3)} min` };
}

// PORTEIRO: confere a rota antes de qualquer clique (22/11, pedido do Fabio "para que isso nunca falhe")
const feitas = [];
// TESTE REAL 08/12 (Fabio aprovou 06/12, adiou p/ terca 07/12): so 15h00-16h30, so rota de 3 prontos, max 5 rotas; fora disso apaga LIGADO.txt
const TESTE_ARQ = DIR + 'TESTE-12-12.txt';
function testeFeitas() { try { return fs.readFileSync(TESTE_ARQ, 'utf8').split('\n').filter(Boolean).length; } catch (e) { return 0; } }
function testeFim() { if (!fs.existsSync(DIR + 'LIGADO.txt') && !fs.existsSync(DIR + 'LIGADO-noite.txt')) return; const n = new Date(), hm = n.getHours() * 60 + n.getMinutes();
  // 08/12 17h22 Fabio "quero que vc assuma agora": sem teto de 5, ligado ate 23h30 de hoje (depois volta a so olhar)
  const fora = !(hm >= 600 || hm < 140) /* 13/12 21h58 Fabio: ligado todo dia 10h-2h20 */, cheio = false;
  if (fora) { if (fs.existsSync(DIR + 'LIGADO.txt')) { try { fs.renameSync(DIR + 'LIGADO.txt', DIR + 'LIGADO-noite.txt'); log('fora do horario 10h-2h20: so olhando ate as 10h'); } catch (e) {} } } else if (fs.existsSync(DIR + 'LIGADO-noite.txt')) { try { fs.renameSync(DIR + 'LIGADO-noite.txt', DIR + 'LIGADO.txt'); log('10h: robo voltou a montar (todo dia, ordem Fabio 13/12)'); } catch (e) {} } }
setInterval(testeFim, 30000); testeFim();
function porteiro(r) {
  testeFim(); { const L = globalThis._L || [0, 0]; for (const x of r.montar || []) for (const y of r.montar || []) if (km(x.lat, x.lng, y.lat, y.lng) > 1.5 && difAng(rumo(L[0], L[1], x.lat, x.lng), rumo(L[0], L[1], y.lat, y.lng)) > 90) return `#${x.ped} e #${y.ped} em lados diferentes (24/12: nunca misturar direcao)`; }
  if (fs.existsSync(DIR + 'LIGADO.txt') && (globalThis._esperando || 0) > 0) return 'ja tem rota do robo esperando motoboy (12/12: nao dar 2 rotas ao mesmo)';
  if (fs.existsSync(DIR + 'LIGADO.txt') && ((paradas(r.montar) < 3 && !(paradas(r.montar) === 2 && globalThis._tranq) /* 15/12 Fabio: 2 so bem tranquilo */) || paradas(r.montar) > 6)) return 'paradas ' + paradas(r.montar) + ' (12/12 19h22 Fabio: hoje so rota de 3, 4 ou 5; esqueca as de 2)';
  const dupla = paradas(r.montar) === 2 && (globalThis._dupla || globalThis._soltar || r.prazo != null); // 08/12 19h15 Fabio "100% da rota": 2 que o robo decidiu soltar tambem passa // 08/12 17h25 Fabio: rota de 2 com motoboys parados
  if (fs.existsSync(DIR + 'LIGADO.txt') && !((paradas(r.montar) >= 3 || dupla) && r.montar.every(d => (d.st === 14 || (r.adiantada && d.st === 1)) && !d.grupo))) return 'so rota de 3 pedidos prontos (ou 2 com motoboys parados)';
  const R = r.montar; if (!(R.length === 2 && (r.prazo || dupla)) && (R.length < 3 || R.length > Math.max(4, (globalThis._regua && globalThis._regua.max) || 4))) return 'tamanho ' + R.length + ' (Fabio 23/11 12h02: so 3 ou 4; espero completar)';
  if (new Set(R.map(d => d.ped)).size !== R.length) return 'pedido repetido';
  for (const a of R) for (const b of R) if (km(a.lat, a.lng, b.lat, b.lng) > 3) return `#${a.ped} e #${b.ped} a mais de 3 km`;
  if (R.some(d => !(d.lat && d.lng))) return 'pedido sem endereco no mapa';
  const h = Date.now() - 3600e3; while (feitas.length && feitas[0] < h) feitas.shift();
  if (feitas.length >= 30) return '30 rotas na ultima hora';
  return null;
}
const roda = args => new Promise(res => { const p = spawn('node', args, { cwd: DIR }); let out = ''; p.stdout.on('data', d => out += d); p.on('close', () => res(out.trim().split('\n').pop().slice(0, 250))); });
async function refaz(x) { ocupado = true; try { log('REFAZ grupo ' + x.grupo + ' (#' + x.peds.join(' + #') + ', ' + (x.para ? 'motoboy ' + x.para : 'sem motoboy') + ') + #' + x.novo);
  for (const p of [...x.peds, ...(x.depois || [])]) log('  tirar #' + p + ': ' + await roda(['tirar-do-grupo.mjs', String(p), '--confirmo']));
  for (const q of [...x.peds, ...(x.depois || []), x.novo]) globalThis._pedRef.add(String(q)); /* 16/12: nunca 2x */
  const _novos = [...x.peds.map(String), String(x.novo), ...(x.depois || []).map(String)], _orig = [...x.peds, ...(x.depois || [])].map(String), _pp = x.para ? ['--para=' + x.para] : [];
  let fim = ''; for (let t = 0; t < 4; t++) { await new Promise(r => setTimeout(r, 8000)); /* 16/12: TrackEat leva ~10 s para soltar */ fim = await roda(['montar-rota.mjs', ..._novos, '--confirmo', '--liberado-pico', ..._pp]); log('  tentativa ' + (t + 1) + ': ' + fim); if (!/nao achei na lista/.test(fim)) break; }
  if (!/"montou":true/.test(fim)) { log('  REFAZ falhou: volto a rota original'); for (let t = 0; t < 3; t++) { fim = await roda(['montar-rota.mjs', ..._orig, '--confirmo', '--liberado-pico', ..._pp]); log('  original ' + (t + 1) + ': ' + fim); if (/"montou":true/.test(fim)) break; if (/nao achei o motoboy/.test(fim)) _pp.length = 0; await new Promise(r => setTimeout(r, 6000)); } }
  log('  resultado: ' + fim); guardaGrupos(fim);
  fs.appendFileSync(TESTE_ARQ, new Date().toLocaleTimeString('pt-BR') + ' REFAZ ' + [...x.peds, x.novo].join('+') + '\n'); banco('rota', null, { refaz: x, saida: fim });
 } catch (e) { log('refaz falhou: ' + e.message); } ultAcao = Date.now(); ocupado = false; }
async function executa(r) {
  try { const o = await ordemRuas(globalThis._L, r.montar); if (o) { r.montar = o.rota; r.por += ` | pelas ruas ${o.km.toFixed(1)} km (loja ate a ultima entrega)`; } } catch (e) { log('mapa de ruas falhou, fico na linha reta: ' + e.message); }
  /* 12/12 20h31 Fabio: mesmo endereco = mesmo motoboy */ { const _irmaos = (globalThis._ds || []).filter(d => !d.grupo && (d.st === 1 || d.st === 14) && d.lat && !r.montar.some(x => x.ped === d.ped) && r.montar.some(x => km(x.lat, x.lng, d.lat, d.lng) <= 0.04)); if (_irmaos.length) { r.montar.push(..._irmaos); r.por += ' | junto mesmo endereco: ' + _irmaos.map(d => '#' + d.ped).join(' '); } } /* 12/12 19h24 Fabio: ordem = mais perto da loja primeiro, depois o mais perto do anterior; pedido muito atrasado (40+ min) vai primeiro */ { const rest = [...r.montar], seq = []; let cur = null; const late = rest.filter(d => d.criado && (Date.now() - d.criado) / 60e3 >= 40).sort((a, b) => a.criado - b.criado)[0]; if (late) { seq.push(late); rest.splice(rest.indexOf(late), 1); cur = late; } while (rest.length) { rest.sort((a, b) => cur ? km(cur.lat, cur.lng, a.lat, a.lng) - km(cur.lat, cur.lng, b.lat, b.lng) : a.dist - b.dist); cur = rest.shift(); seq.push(cur); } r.montar = seq; r.por += ' | ordem: mais perto primeiro' + (late ? ' (atrasado #' + late.ped + ' na frente)' : ''); }
  let barrou = porteiro(r); if (barrou) barrou += ' [#' + (r.montar || []).map(d => d.ped + '/st' + d.st + (d.grupo ? '/g' + d.grupo : '')).join(' #') + ']'; if (barrou) { if (barrou !== globalThis._ultBarrou) { log('PORTEIRO barrou: ' + barrou); banco('barrou', null, { motivo: barrou }); } globalThis._ultBarrou = barrou; return; }
  ocupado = true; const peds = r.montar.map(d => d.ped); if (fs.existsSync(DIR + 'LIGADO.txt')) { feitas.push(Date.now()); fs.appendFileSync(TESTE_ARQ, new Date().toLocaleTimeString('pt-BR') + ' ' + peds.join('+') + '\n'); }
  const ligado = fs.existsSync(DIR + 'LIGADO.txt');
  log((ligado ? 'MONTANDO ' : 'FARIA (so olhando) ') + peds.map(p => '#' + p).join(' + ') + ' | ' + r.por + ' | ' + r.montar.map(d => d.bairro).join(', '));
  globalThis._faria = { em: Date.now(), peds: peds.map(String), regua: r.regua }; banco('rota', null, { faria: { pedidos: peds, regua: r.regua, por: r.por } });
  if (!ligado) { ultAcao = Date.now(); ocupado = false; return; }
  await new Promise(res => { const p = spawn('node', ['montar-rota.mjs', ...peds, '--confirmo', '--liberado-pico', ...(r.montar.some(d => d.st === 1) ? ['--aceita-pendente=' + r.montar.filter(d => d.st === 1).map(d => d.ped).join(',')] : [])], { cwd: DIR }); /* 12/12 19h41: rota adiantada aceita pedido da cozinha */
    let out = ''; p.stdout.on('data', d => out += d); p.on('close', code => { const fim = out.trim().split('\n').pop().slice(0, 300); log('resultado: ' + fim); guardaGrupos(fim); for (const x of peds) pedsDoRobo.add(String(x));
      const ok = /grupo/i.test(fim) && !/falh|erro|nao achei|nÃ£o achei/i.test(fim);
      banco('rota', null, { pedidos: peds, por: r.por, bairros: r.montar.map(d => d.bairro), ok, saida: fim, codigo: code });
      if (!ok) { globalThis._falhas = (globalThis._falhas || 0) + 1; if (globalThis._falhas >= 2) { globalThis._falhas = 0; globalThis._pausaAte = Date.now() + 60e3; log('2 falhas seguidas: pausa de 1 min e volto sozinho');
        banco('alerta', '2 rotas seguidas falharam (ultima: ' + peds.map(x => '#' + x).join('+') + '). Pausei 1 minuto e voltei sozinho.'); } } else globalThis._falhas = 0;
      res(); }); });
  ultAcao = Date.now(); ocupado = false;
}

let ws, id = 0; const pend = {}, reqs = new Set();
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pend[i]) { delete pend[i]; r(null); } }, 8000); });
async function liga() { /* 23/12 liga unica */ if (globalThis._ligando) return; globalThis._ligando = true; try { await liga0(); } finally { globalThis._ligando = false; } }
async function liga0() { if (ws) { try { ws.onclose = null; ws.onmessage = null; ws.close(); } catch (e) {} }
  const abas = await (await fetch('http://127.0.0.1:9334/json')).json();
  const aba = abas.find(a => a.type === 'page' && a.url.includes('sgoas.nvi.com.br/UI'));
  if (!aba) { log('sem aba do TrackEat'); return; }
  ws = new WebSocket(aba.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  ws.onclose = () => { log('perdi a aba; religo em 15 s'); setTimeout(() => liga().catch(e => log('religar falhou: ' + e.message)), 15000); }; /* 23/12 religa */
  ws.onmessage = async e => { const m = JSON.parse(e.data);
    if (m.id && pend[m.id]) { pend[m.id](m.result); delete pend[m.id]; return; }
    if (m.method === 'Network.responseReceived' && /GetDashboardMapData/i.test(m.params.response.url)) { if (reqs.size > 50) reqs.clear(); reqs.add(m.params.requestId); }
    if (m.method === 'Network.loadingFinished' && reqs.has(m.params.requestId)) { reqs.delete(m.params.requestId); ultMapa = Date.now();
      if (fs.existsSync(DIR + 'DESLIGADO.txt')) { log('DESLIGADO.txt: parei'); process.exit(0); }
      if (ocupado || Date.now() - ultAcao < 20000) return;
      const b = await cmd('Network.getResponseBody', { requestId: m.params.requestId }); if (!b || !b.body) return;
      let j; try { j = JSON.parse(b.base64Encoded ? Buffer.from(b.body, 'base64').toString('utf8') : b.body); } catch (x) { return; }
      const r = decide(j); if (!r) return;
      ultDados = { resumo: r.resumo, na_loja_gps: globalThis._naLoja, proximo_volta_min: globalThis._volta }; const linha = r.resumo + (r.espera ? ' | ' + r.espera : '');
      if (linha !== ultResumo && !r.montar) { log(linha); ultResumo = linha; }
      if (r.refazer && !ocupado) { refaz(r.refazer); return; }
      if (r.montar && Date.now() > (globalThis._pausaAte || 0)) executa(r);
    } };
  await cmd('Network.enable', { maxTotalBufferSize: 8000000, maxResourceBufferSize: 3000000 });
  log('robo de rotas escutando o mapa (' + (fs.existsSync(DIR + 'LIGADO.txt') ? 'LIGADO: monta' : 'so olhando') + ')');
}
// 26/11 (Claude, whatsapp-trabalho-turno-521, pedido do Fabio): GUARDA DO LOGIN.
// - Se o mapa da Agua Verde sumir: se a tela pede login e o Chrome preencheu a senha salva, clica ENTRAR (no max 3 tentativas, 1 a cada 10 min);
//   se entrou mas sem loja escolhida, escolhe "Agua Verde" no campo Loja (so filtro de tela).
// - Aviso no WhatsApp: UMA vez quando cai (15 min sem mapa) e UMA vez quando volta. Nada de repetir de 2 em 2 h.
// - Estado guardado em aviso-login.json (religar o robo nao repete aviso).
const _AV = DIR + 'aviso-login.json', _ini0 = Date.now();
let _st = (() => { try { return JSON.parse(fs.readFileSync(_AV, 'utf8')); } catch (e) { return { fora: false, desde: 0 }; } })();
const _salva = () => { try { fs.writeFileSync(_AV, JSON.stringify(_st)); } catch (e) {} };
let _tentouEntrar = 0, _falhasEntrar = 0, _tentouLoja = 0;
async function _naAba(fn) {
  const abas = await (await fetch('http://127.0.0.1:9334/json')).json();
  const aba = abas.find(x => x.type === 'page' && /sgoas/.test(x.url)); if (!aba) return null;
  const w = new WebSocket(aba.webSocketDebuggerUrl);
  await new Promise((r, j) => { w.onopen = r; w.onerror = j; setTimeout(j, 5000); });
  let n = 0; const pd = {};
  w.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pd[m.id]) { pd[m.id](m.result); delete pd[m.id]; } };
  const c = (method, params = {}) => new Promise(r => { const i = ++n; pd[i] = r; w.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pd[i]) { delete pd[i]; r(null); } }, 8000); });
  const ev = async x => (await c('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }))?.result?.value;
  try { return await fn(c, ev, aba.url); } finally { try { w.close(); } catch (e) {} }
}
setInterval(async () => { try {
  const agora = Date.now(), viu = globalThis._viuLoja || 0;
  if (agora - viu < 5 * 60e3) {
    _falhasEntrar = 0;
    if (_st.fora) { const min = Math.round((agora - _st.desde) / 60e3); _st = { fora: false, desde: 0 }; _salva(); log('TrackEat voltou: avisei o Fabio');
      banco('alerta', 'O TrackEat do note do Japa voltou: o robo de rotas esta vendo o mapa da Agua Verde de novo (ficou ' + min + ' min sem ver).'); }
    return;
  }
  const info = await _naAba(async (c, ev, url) => {
    const s = await ev(`(() => { const vis = e => e && e.offsetParent !== null;
      const senha = [...document.querySelectorAll('input[type=password]')].find(vis);
      const btn = [...document.querySelectorAll('button,input[type=submit]')].filter(vis).find(b => /entrar|login|acessar/i.test(b.innerText || b.value || ''));
      const auto = !!document.querySelector('input:-webkit-autofill') || !!(senha && senha.value);
      const r = btn ? btn.getBoundingClientRect() : null;
      return { login: !!senha, auto, bx: r ? r.left + r.width / 2 : 0, by: r ? r.top + r.height / 2 : 0,
               semLoja: /Selecione uma loja/i.test(document.body.innerText) }; })()`);
    if (!s) return null;
    if (s.login && s.auto && s.bx && ((_falhasEntrar < 3 && agora - _tentouEntrar > 10 * 60e3) || agora - _tentouEntrar > 60 * 60e3)) {
      _tentouEntrar = agora; _falhasEntrar++;
      // 28/11 (Claude): o Chrome so entrega a senha salva com a aba visivel e depois de um clique de verdade nos campos.
      // Sem isso o ENTRAR ia vazio (falhou 3x em 27/11, aba escondida atras do painel de saude).
      await c('Page.bringToFront'); await new Promise(r => setTimeout(r, 1500));
      for (const sel of ['input[name=login]', 'input[type=password]']) {
        const p = await ev(`(() => { const e = document.querySelector('${sel}'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        if (p) { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await new Promise(r => setTimeout(r, 600)); }
      }
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c('Input.dispatchMouseEvent', { type, x: s.bx, y: s.by, button: 'left', clickCount: 1 });
      log('TrackEat pedia login: cliquei ENTRAR com a senha salva do Chrome (tentativa ' + _falhasEntrar + ')'); s.acao = 'entrar';
    } else if (!s.login && s.semLoja && agora - _tentouLoja > 2 * 60e3) {
      _tentouLoja = agora;
      const r = await ev(`(async () => { const sem = x => x.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase();
        const root = [...document.querySelectorAll('.MuiAutocomplete-root')][1]; if (!root) return 'sem campo Loja';
        if (!document.querySelector('[role=option]')) { (root.querySelector('.MuiAutocomplete-popupIndicator') || root.querySelector('input')).click(); root.querySelector('input').focus(); await new Promise(r => setTimeout(r, 1200)); }
        const o = [...document.querySelectorAll('[role=option]')].find(o => sem(o.innerText).includes('agua verde'));
        if (!o) return 'sem a opcao Agua Verde'; o.click(); return 'ok'; })()`);
      log('TrackEat sem loja escolhida: escolhi Agua Verde (' + r + ')'); s.acao = 'loja';
    }
    return s;
  });
  if (!_st.fora && agora - Math.max(viu, _ini0) > 15 * 60e3) {
    _st = { fora: true, desde: viu || _ini0 }; _salva();
    const porque = !info ? 'a aba do TrackEat sumiu do Chrome do note' : info.login ? (info.auto && _falhasEntrar < 3 ? 'o TrackEat pediu login; ja tentei entrar sozinho com a senha salva' : 'o TrackEat pediu login e o Chrome nao preencheu a senha sozinho') : info.semLoja ? 'entrou, mas sem loja escolhida; ja tentei escolher Agua Verde' : 'o mapa parou de chegar';
    log('TrackEat fora: avisei o Fabio (' + porque + ')');
    banco('alerta', 'O robo de rotas parou de ver o mapa do TrackEat no note do Japa: ' + porque + '. Se nao voltar sozinho, precisa entrar pelo Chrome Remote (NOTEDOJAPA). Aviso so de novo quando voltar.');
  }
} catch (e) {} }, 60000);
setInterval(() => { if (Date.now() - ultMapa > 120000) { log('2 min sem mapa; religo'); ultMapa = Date.now(); try { if (ws && ws.readyState === 1) ws.close(); else liga().catch(e => log('religar falhou: ' + e.message)); } catch (e) {} } }, 30000);
banco('ligado', null, { ligado: fs.existsSync(DIR + 'LIGADO.txt'), pid: process.pid });
liga();


function melhorOrdem(L, R) {
  if (R.length < 2) return R;
  let best = null, bestD = Infinity;
  const perm = (feito, resto) => {
    if (!resto.length) { let d = 0, a = { lat: L[0], lng: L[1] }; for (const x of feito) { d += km(a.lat, a.lng, x.lat, x.lng); a = x; } if (d < bestD) { bestD = d; best = feito; } return; }
    for (let i = 0; i < resto.length; i++) perm([...feito, resto[i]], [...resto.slice(0, i), ...resto.slice(i + 1)]);
  };
  perm([], R); return best;
}

// 23/11: distancia pelas ruas com o mapa de Curitiba (GraphHopper no note do Japa). Se falhar, devolve null e fica a ordem em linha reta.
const _ruaCache = new Map();
async function rua(a, b) {
  const k = [a.lat, a.lng, b.lat, b.lng].map(x => (+x).toFixed(5)).join(',');
  if (_ruaCache.has(k)) return _ruaCache.get(k);
  const u = 'http://127.0.0.1:8989/route?profile=moto&calc_points=false&point=' + a.lat + ',' + a.lng + '&point=' + b.lat + ',' + b.lng;
  const j = await (await fetch(u, { signal: AbortSignal.timeout(3000) })).json();
  const m = j && j.paths && j.paths[0] ? j.paths[0].distance / 1000 : null;
  if (m == null) throw new Error('sem caminho ' + k);
  if (_ruaCache.size > 5000) _ruaCache.clear(); _ruaCache.set(k, m); return m;
}
async function ordemRuas(L, R) {
  if (!L || !R || R.length < 2 || R.length > 6) return null;
  const pts = [{ lat: L[0], lng: L[1] }, ...R], n = pts.length, D = [...Array(n)].map(() => Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 1; j < n; j++) if (i !== j) D[i][j] = await rua(pts[i], pts[j]);
  let best = null, bestD = Infinity;
  const perm = (feito, resto, d) => { if (d >= bestD) return; if (!resto.length) { bestD = d; best = feito; return; }
    for (let i = 0; i < resto.length; i++) perm([...feito, resto[i]], [...resto.slice(0, i), ...resto.slice(i + 1)], d + D[feito.length ? feito[feito.length - 1] : 0][resto[i]]); };
  perm([], [...Array(n - 1).keys()].map(x => x + 1), 0);
  return { rota: best.map(i => pts[i]), km: bestD };
}

// 25/11: grupos do motoboy (relatorio aprovado pelo Fabio) e predio
const _rm = (() => { try { return JSON.parse(fs.readFileSync(DIR + 'regua-motoboys.json', 'utf8')); } catch (e) { return {}; } })(); /* 23/12: nomes fora do codigo */ const BONS = _rm.bons || [];
const PIORES = _rm.piores || [];
function predio(d) { return /centro|batel/i.test(d.bairro || '') && /\b(ap|apto|apt|apartamento|bloco|bl|edif|ed|sala|andar|torre)\b\.?\s*\d*/i.test(d.compl || ''); }
// 25/11: compara o que o robo faria com o que a equipe montou (log + banco, sem aviso no WhatsApp)
const _vistos = new Set();
function compara(ds, agora) {
  const grupos = {}; for (const d of ds) if (d.grupo) (grupos[d.grupo] ||= []).push(String(d.ped));
  if (!_vistos.size) { for (const g of Object.keys(grupos)) _vistos.add(g); return; }
  for (const [g, peds] of Object.entries(grupos)) { if (_vistos.has(g)) continue; _vistos.add(g);
    const f = globalThis._faria && agora - globalThis._faria.em < 30 * 60e3 ? globalThis._faria : null;
    const iguais = f ? peds.filter(x => f.peds.includes(x)).length : 0;
    const txt = 'EQUIPE montou ' + g + ': ' + peds.map(x => '#' + x).join('+') + ' (' + peds.length + ')' + (f ? ' | robo faria ' + f.peds.map(x => '#' + x).join('+') + ' (' + f.peds.length + '), ' + iguais + ' em comum' : ' | robo nao tinha sugestao');
    log('COMPARA ' + txt); banco('rota', null, { compara: { grupo: g, equipe: peds, robo: f ? f.peds : null, em_comum: iguais, regua: globalThis._regua || null } }); }
  if (_vistos.size > 3000) _vistos.clear();
}
