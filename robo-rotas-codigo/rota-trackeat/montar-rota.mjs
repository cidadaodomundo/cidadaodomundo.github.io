// Robo que monta 1 rota no TrackEat clicando na tela, como uma pessoa (Agua Verde). 20/11/2026.
// Uso:  node montar-rota.mjs 8441 8443 8446            -> ENSAIO: marca tudo, NAO confirma, cancela no fim
//       node montar-rota.mjs 8441 8443 8446 --confirmo -> monta de verdade ("Distribuir para o primeiro da fila")
// Travas: 1 a 5 pedidos; todos "Pronto para Retirada" e "Sem agrupamento"; bloqueado 11h-14h30 e 18h-23h30;
// se qualquer coisa nao bater, aperta CANCELAR e sai sem mandar nada.
import { abre, porTexto } from './cdp.mjs';
const args = process.argv.slice(2);
const PEND = ((process.argv.find(a => a.startsWith('--aceita-pendente=')) || '').slice(18)).split(',').filter(Boolean); // 12/12 19h22 Fabio: pedido pronto de verdade que o TrackEat mostra Pendente
const CONFIRMA = args.includes('--confirmo');
const peds = args.filter(a => /^\d{3,6}$/.test(a));
const sai = (m, c = 1) => { console.log(JSON.stringify(m)); process.exit(c); };
if (peds.length < 1 || peds.length > 5) sai({ ok: false, erro: 'mande de 1 a 5 numeros de pedido' });
const agora = new Date(Date.now() - 3 * 3600e3); const min = agora.getUTCHours() * 60 + agora.getUTCMinutes();
if (CONFIRMA && !args.includes('--liberado-pico') && ((min >= 660 && min < 870) || (min >= 1080 && min < 1410))) sai({ ok: false, erro: 'pico: montar bloqueado' });

const t = await abre();
const cancela = async () => { await t.clica(porTexto('/^LIMPAR SELE/i', 'button')); await t.esp(700); await t.clica(porTexto('/^CANCELAR$/i', 'button')); await t.esp(1000); await t.ev(`document.querySelectorAll('[data-robo]').forEach(e=>e.removeAttribute('data-robo'))`); };
try {
  await t.cmd('Page.bringToFront');
  // loja precisa ser Agua Verde
  const loja = await t.ev(`[...document.querySelectorAll('[role=combobox] input')].map(i=>i.value).join(' / ')`);
  if (!/gua Verde/.test(loja)) sai({ ok: false, erro: 'loja da tela nao e Agua Verde', loja });
  // atualiza a lista antes
  await t.clica(porTexto('/^ATUALIZAR$/i', 'button')); await t.esp(2500);
  // liga o modo manual (se ja estiver ligado por alguem, nao mexe)
  if (await t.ev(`document.body.innerText.includes('Agrupamento manual ativo')`)) sai({ ok: false, erro: 'modo manual ja estava ligado na tela (alguem usando?)' });
  await t.clica(porTexto('/Agrupamento manual inativo/i', 'button')); await t.esp(1500);
  if (!(await t.ev(`/Pedidos? Selecionados?/i.test(document.body.innerText)`))) { await cancela(); sai({ ok: false, erro: 'nao consegui ligar o modo manual' }); }
  // marca cada pedido, conferindo o cartao
  /* 17/12: no pico a lista se redesenha e o clique se perde: ate 3 tentativas, limpando so a selecao */
  let sel = 0;
  for (let tent = 0; tent < 3; tent++) {
    if (tent) { await t.clica(porTexto('/^LIMPAR SELE/i', 'button')); await t.esp(1500); await t.ev(`document.querySelectorAll('[data-robo]').forEach(e=>e.removeAttribute('data-robo'))`); }
    for (const p of peds) {
      const st = await t.ev(`(() => { const ps = [...document.querySelectorAll('p')].filter(x => x.innerText.trim() === '#${p}'); for (const x of ps) { let c = x; for (let i=0;i<6&&c;i++) { c = c.parentElement; if (c && (c.innerText.match(/#\\d{4,6}/g)||[]).length === 1 && /Cliente:/.test(c.innerText)) { const ok = (/Pronto para Retirada/.test(c.innerText) || ${PEND.includes(String(p))}) && (/Sem agrupamento/.test(c.innerText) || /Sem entregador/.test(c.innerText)); if (ok) c.setAttribute('data-robo','p${p}'); return ok ? 'ok' : 'nao esta pronto/sem rota: ' + c.innerText.replace(/\\s+/g,' ').slice(0,90); } } } return 'nao achei na lista'; })()`);
      if (st !== 'ok') { await cancela(); sai({ ok: false, pedido: p, erro: st }); }
      await t.ev(`(document.querySelector('[data-robo=p${p}]')||{scrollIntoView(){}}).scrollIntoView({block:'center'})`); await t.esp(300); await t.clica(`document.querySelector('[data-robo=p${p}]')`); await t.esp(900);
    }
    sel = await t.ev(`(document.body.innerText.match(/(\\d+) Pedidos? Selecionados?/i)||[0,0])[1]`);
      await t.esp(800); sel = await t.ev(`(document.body.innerText.match(/(\\d+) Pedidos? Selecionados?/i)||[0,0])[1]`);
    if (Number(sel) === peds.length) break; console.error('tentativa ' + (tent + 1) + ': marcados ' + sel);
    try { /* 17/12 Fabio: provar a causa - foto da tela + onde estava cada cartao */ const fsx = await import('fs'); const dir = 'C:/CDM/rota-trackeat/falhas/'; fsx.mkdirSync(dir, { recursive: true }); const nome = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 19).replace(/[T:]/g, '-') + '-' + peds.join('+') + '-t' + (tent + 1); const im = await t.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 60 }); if (im.result && im.result.data) fsx.writeFileSync(dir + nome + '.jpg', Buffer.from(im.result.data, 'base64')); const info = await t.ev(`JSON.stringify({marcados: ${JSON.stringify(String(sel))}, tela: [innerWidth, innerHeight], cartoes: ${JSON.stringify(peds)}.map(p => { const e = document.querySelector('[data-robo=p' + p + ']'); if (!e) return p + ': sumiu da lista'; const r = e.getBoundingClientRect(); return p + ': x' + Math.round(r.x) + ' y' + Math.round(r.y) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height); }), alerta: [...document.querySelectorAll('.MuiAlert-message,[role=alert]')].map(e => e.innerText.trim()).join(' | ').slice(0, 200)})`); fsx.writeFileSync(dir + nome + '.txt', info); console.error('foto: ' + nome); } catch (e) { console.error('foto falhou ' + e.message); }
  }
  if (Number(sel) !== peds.length) { await cancela(); sai({ ok: false, erro: 'selecao nao bateu', marcados: sel, pedidos: peds.length }); }
  // escolhe "Distribuir para o primeiro da fila" (entregador 0 no TrackEat)
  const PARA = (process.argv.find(a => a.startsWith('--para=')) || '').slice(7);
  if (PARA) { // 22/11 Fabio: "a proxima rota tem que ser pro Rian" -> escolhe o motoboy pelo nome na lista do painel
    const lista = await t.ev(`[...document.querySelectorAll('div,button,li')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&e.children.length<4&&/^${PARA}/i.test((e.innerText||'').trim());}).map(e=>e.tagName+':'+e.innerText.trim().replace(/\\s+/g,' ').slice(0,60)).slice(0,8).join(' | ')`);
    console.log(JSON.stringify({ opcoes_motoboy: lista }));
    if (!(await t.clica(`[...document.querySelectorAll('div,button,li')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&e.children.length<4&&/^${PARA}/i.test((e.innerText||'').trim());}).pop()`))) { await cancela(); sai({ ok: false, erro: 'nao achei o motoboy ' + PARA }); }
  } else
  if (!(await t.clica(porTexto('/^Distribuir para o primeiro da fila$/i', 'button')))) { await cancela(); sai({ ok: false, erro: 'sem botao Distribuir para o primeiro da fila' }); }
  let conf = '';
  for (let i = 0; i < 8 && !conf; i++) { await t.esp(700); conf = await t.ev(`[...document.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0;}).map(b=>b.innerText.trim()).filter(x=>/confirm/i.test(x)).join(' | ')`); }
  if (!conf) { const viu = await t.ev(`[...document.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0;}).map(b=>b.innerText.trim()).filter(Boolean).join(' | ').slice(0,600)`); const alerta = await t.ev(`([...document.querySelectorAll('.MuiAlert-message,[role=alert],[role=dialog]')].map(e=>e.innerText.trim()).join(' | ')).slice(0,400) || '-'`); await cancela(); sai({ ok: false, erro: 'confirmar nao apareceu', botoes: viu, alerta }); }
  if (!CONFIRMA) { await cancela(); sai({ ok: true, ensaio: true, pedidos: peds, botao_confirmar: conf || 'nao apareceu', aviso: 'ENSAIO: nada enviado, modo cancelado' }, 0); }
  const BOT = `[...document.querySelectorAll('[role=dialog] button')].filter(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0&&/^Confirmar agrupamento$/i.test(b.innerText.trim());}).pop()`;
  if (!(await t.clica(BOT))) { await cancela(); sai({ ok: false, erro: 'sem botao de confirmar no dialogo', viu: conf }); }
  let msg = '-';
  for (let i = 0; i < 10; i++) { await t.esp(600); const m = await t.ev(`([...document.querySelectorAll('.MuiAlert-message,[role=alert],.MuiSnackbar-root,.Toastify__toast')].map(e=>e.innerText.trim()).filter(Boolean).join(' | ')) || ''`); if (m) { msg = m; break; } }
  const aberto = await t.ev(`!!(${BOT})`);
  const selDepois = await t.ev(`(document.body.innerText.match(/(\\d+) Pedidos? Selecionados?/i)||[0,'nenhum'])[1]`);
  console.log(JSON.stringify({ depois_do_confirmar: { aviso: msg, dialogo_ainda_aberto: aberto, selecionados: selDepois } }));
  await t.clica(porTexto('/^ATUALIZAR$/i', 'button')); await t.esp(2500);
  const grupos = await t.ev(`JSON.stringify(${JSON.stringify(peds)}.map(p => { const x = [...document.querySelectorAll('p')].find(e => e.innerText.trim() === '#' + p); let c = x; for (let i=0;i<6&&c;i++) { c = c.parentElement; if (c && (c.innerText.match(/#\\d{4,6}/g)||[]).length === 1 && /Cliente:/.test(c.innerText)) return p + ': ' + ((c.innerText.match(/(Grupo|Group|Agrupamento)[^\\n]*/i)||['?'])[0]) + ' / ' + ((c.innerText.match(/Entregador:[^\\n]*/)||['?'])[0]); } return p + ': nao achei'; }))`);
  await t.ev(`document.querySelectorAll('[data-robo]').forEach(e=>e.removeAttribute('data-robo'))`);
  sai({ ok: true, montou: true, pedidos: peds, aviso_trackeat: msg, depois: JSON.parse(grupos) }, 0);
} catch (e) { try { await cancela(); } catch (_) {} sai({ ok: false, erro: String(e?.message || e) }); }


