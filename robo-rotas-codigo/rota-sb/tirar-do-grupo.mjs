// Tira um pedido do grupo (botao "Remover pedido do grupo" do cartao). node tirar-do-grupo.mjs 9074 [--confirmo]
// Sem --confirmo: so abre e mostra o dialogo, depois fecha (Escape).
import { abre } from './cdp.mjs';
const t = await abre(); const P = process.argv[2], OK = process.argv.includes('--confirmo');
const BTN = `(() => { const x = [...document.querySelectorAll('p')].find(p => p.innerText.trim() === '#${P}'); if (!x) return null;
 let c = x; for (let i=0;i<8&&c;i++) { c = c.parentElement; if (c && /Cliente:/.test(c.innerText) && (c.innerText.match(/#\\d{4,6}/g)||[]).length===1) break; }
 return c ? c.querySelector('button[aria-label="Remover pedido do grupo"]') : null; })()`;
if (!await t.clica(BTN)) { console.log(JSON.stringify({ ok: false, erro: 'sem botao no cartao #' + P })); process.exit(1); }
await t.esp(900);
const dlg = await t.ev(`JSON.stringify([...document.querySelectorAll('[role=dialog],[role=alertdialog]')].filter(d=>d.getBoundingClientRect().width>0).map(d => ({ texto: d.innerText.replace(/\\s+/g,' ').slice(0,300), botoes: [...d.querySelectorAll('button')].map(b=>b.innerText.trim()).filter(Boolean) })))`);
console.log('dialogo: ' + dlg);
const ds = JSON.parse(dlg);
if (!OK || !ds.length) { if (ds.length) await t.tecla('Escape', 'Escape', 27); console.log(JSON.stringify({ ok: !OK, ensaio: !OK, dialogos: ds.length })); process.exit(0); }
const conf = `[...document.querySelectorAll('[role=dialog] button,[role=alertdialog] button')].filter(b => b.getBoundingClientRect().width>0 && /^(sim|confirmar|remover|ok)/i.test(b.innerText.trim())).pop()`;
const foi = await t.clica(conf); await t.esp(1500);
console.log(JSON.stringify({ ok: foi, confirmou: foi })); process.exit(0);
