# Robô de rotas (TrackEat) — código

Robô que monta rotas no TrackEat para Água Verde (`rota-trackeat`), São Braz (`rota-sb`) e Ahú (`rota-ahu`). Roda no note da loja.

Regras em vigor (24/12/2026):
- Rota começa com 3 pedidos e cresce para 4, 5 ou 6 conforme o movimento.
- Nunca mistura direção: pedidos a mais de 1,5 km entre si só entram juntos se o ângulo a partir da loja for de até 75° (o porteiro barra acima de 90°).
- Mesmo endereço = mesma parada e mesmo motoboy.
- Pronto perto de uma rota que ainda não saiu entra nela, com o mesmo motoboy.
- Rota de 2 só das 10h às 11h20 ou com a loja vazia.

`simulador/` testa as regras: `grava-mapa.mjs` grava o mapa (só leitura) e `simula.mjs` repete os mapas reais e milhares de casos sorteados contra as regras.

Não estão aqui de propósito: mapas gravados (têm endereço de cliente), a régua com nomes de motoboys (`regua-motoboys.json`) e qualquer chave secreta.
