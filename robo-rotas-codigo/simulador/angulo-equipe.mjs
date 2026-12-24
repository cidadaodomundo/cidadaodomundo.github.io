// so leitura: nas rotas do mapa gravado (equipe + robo), qual o maior angulo entre paradas que estejam a mais de 1,5 km uma da outra
import fs from 'fs'; import zlib from 'zlib';
const km = (a, b, c, d) => { const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r * Math.cos(a * r); return 6371 * Math.sqrt(x * x + y * y); };
const rumo = (a, b, c, d) => { const r = Math.PI / 180; return (Math.atan2((d - b) * Math.cos(a * r), c - a) / r + 360) % 360; };
const difAng = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const M = { av: 58, sb: 49, ahu: 38 }, vistos = new Map();
for (const f of fs.readdirSync('C:/CDM/sim/mapas')) { const loja = f.split('-')[0]; let j; try { j = JSON.parse(zlib.gunzipSync(fs.readFileSync('C:/CDM/sim/mapas/' + f))); } catch { continue; }
  const s = j.stores.find(x => x.idMerchant == M[loja]); if (!s) continue; const L = [s.storeLatitude, s.storeLongitude]; const g = {};
  for (const d of j.deliveries) if (d.idMerchant == M[loja] && d.idDeliveryGroup && d.deliveryAddressLatitude) (g[d.idDeliveryGroup] ||= new Map()).set(d.intOrderDisplayId, d);
  for (const [id, m] of Object.entries(g)) { const a = [...m.values()]; if (a.length < 2) continue; let mx = 0;
    for (const x of a) for (const y of a) if (km(x.deliveryAddressLatitude, x.deliveryAddressLongitude, y.deliveryAddressLatitude, y.deliveryAddressLongitude) > 1.5) mx = Math.max(mx, difAng(rumo(L[0], L[1], x.deliveryAddressLatitude, x.deliveryAddressLongitude), rumo(L[0], L[1], y.deliveryAddressLatitude, y.deliveryAddressLongitude)));
    vistos.set(loja + id, Math.max(vistos.get(loja + id) || 0, mx)); } }
const v = [...vistos.values()].sort((a, b) => a - b), q = p => Math.round(v[Math.floor(p * (v.length - 1))]);
console.log('rotas', v.length, '| ate 45:', v.filter(x => x <= 45).length, '| ate 60:', v.filter(x => x <= 60).length, '| ate 75:', v.filter(x => x <= 75).length, '| ate 90:', v.filter(x => x <= 90).length, '| mediana', q(.5), 'p90', q(.9), 'max', q(1));
