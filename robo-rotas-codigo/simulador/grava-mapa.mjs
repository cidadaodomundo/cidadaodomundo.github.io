// 23/12 SO LEITURA: grava o mapa (GetDashboardMapData) das 3 lojas a cada ~30 s para o simulador. Nao clica em nada.
// uso: node grava-mapa.mjs  (para sozinho as 02:30)
import fs from 'fs'; import zlib from 'zlib';
const LOJAS = { 9334: 'av', 9335: 'sb', 9336: 'ahu' }, OUT = 'C:\\CDM\\sim\\mapas\\';
fs.mkdirSync(OUT, { recursive: true });
const ult = {};
async function liga(porta) {
  try {
    const abas = await (await fetch(`http://127.0.0.1:${porta}/json`)).json();
    const aba = abas.find(a => a.type === 'page' && a.url.includes('sgoas.nvi.com.br/UI'));
    if (!aba) throw new Error('sem aba');
    const ws = new WebSocket(aba.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0; const pend = {}, reqs = new Set();
    const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pend[i]) { delete pend[i]; r(null); } }, 8000); });
    ws.onclose = () => setTimeout(() => liga(porta), 20000);
    ws.onmessage = async e => { const m = JSON.parse(e.data);
      if (m.id && pend[m.id]) { pend[m.id](m.result); delete pend[m.id]; return; }
      if (m.method === 'Network.responseReceived' && /GetDashboardMapData/i.test(m.params.response.url)) reqs.add(m.params.requestId);
      if (m.method === 'Network.loadingFinished' && reqs.has(m.params.requestId)) { reqs.delete(m.params.requestId);
        if (Date.now() - (ult[porta] || 0) < 28000) return; ult[porta] = Date.now();
        const b = await cmd('Network.getResponseBody', { requestId: m.params.requestId }); if (!b || !b.body) return;
        const txt = b.base64Encoded ? Buffer.from(b.body, 'base64').toString('utf8') : b.body;
        fs.writeFileSync(OUT + LOJAS[porta] + '-' + Date.now() + '.json.gz', zlib.gzipSync(txt));
      } };
    await cmd('Network.enable', {});
    console.log(new Date().toISOString(), porta, 'gravando');
  } catch (e) { console.log(porta, 'erro', e.message); setTimeout(() => liga(porta), 30000); }
}
for (const p of Object.keys(LOJAS)) liga(+p);
setInterval(() => { const h = new Date().getHours(), mi = new Date().getMinutes(); if (h === 2 && mi >= 30) process.exit(0); }, 60000);
