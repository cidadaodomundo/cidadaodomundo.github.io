// Ajudante CDP para a aba do TrackEat (porta 9336). So mexe na aba do TrackEat.
export async function abre(PORTA = 9336) {
  const abas = await (await fetch(`http://127.0.0.1:${PORTA}/json`)).json();
  const aba = abas.find(a => a.type === 'page' && a.url.includes('sgoas.nvi.com.br/UI'));
  if (!aba) throw new Error('sem aba TrackEat');
  const ws = new WebSocket(aba.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pend = {};
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend[m.id]) { pend[m.id](m); delete pend[m.id]; } };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
  const esp = ms => new Promise(r => setTimeout(r, ms));
  // clique de mouse de verdade no centro do elemento achado pelo seletor JS (expressao que devolve o elemento)
  const clica = async (exprEl) => {
    const c = await ev(`(() => { const el = ${exprEl}; if (!el) return null; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return JSON.stringify({x: r.x + r.width/2, y: r.y + r.height/2}); })()`);
    if (!c) return false;
    const { x, y } = JSON.parse(c);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    return true;
  };
  const digita = async (t) => { for (const ch of t) await cmd('Input.dispatchKeyEvent', { type: 'char', text: ch }); };
  const tecla = async (key, code, kc) => { await cmd('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: kc }); await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: kc }); };
  return { ws, cmd, ev, esp, clica, digita, tecla, fecha: () => ws.close() };
}
export const porTexto = (re, sel = 'button,[role=button],[role=option],[role=switch],label,li') =>
  `[...document.querySelectorAll(${JSON.stringify(sel)})].find(el => { const r = el.getBoundingClientRect(); return r.width>0 && r.height>0 && ${re}.test((el.innerText||el.getAttribute('aria-label')||'').trim()); })`;
