---
name: acerola-quality
description: Qualidade de código TypeScript do Acerola Crew — sem switch, sem index.ts, arquivo <nome>.<tipo>.ts, limites de tamanho e complexidade, documentação em inglês, teste de regressão antes de refatorar. Use ao criar, mudar ou refatorar qualquer arquivo .ts do cliente ou do servidor, e ao decidir como um arquivo se chama ou como dividir uma função grande.
---

# Qualidade de código (TypeScript)

Imposto por código: `node scripts/quality/check-quality.mjs` (hook do Claude a cada edição, `pre-commit` do lefthook e CI).
As pastas vigiadas ficam em `acerola.config.json` → `quality.scan`. É uma catraca: pasta entra na lista quando segue as
regras e dali não volta atrás; o código antigo é convertido aos poucos. Exceção só com `quality-allow: <motivo>` na linha
(ou na de cima), com motivo de verdade.

## Regras

- **Sem `switch`.** Para cada valor de uma união fechada, uma tabela `Record<União, função>`; o compilador reprova o caso que
  faltar. Cadeia de `if` sobre o mesmo valor também vira tabela.
- **Sem `index.ts`.** O módulo tem o nome do que ele é.
- **Sufixo de tipo**, como nos outros projetos Acerola: `<nome>.<tipo>.ts`, tipo `component` (peça que se desenha ou monta),
  `module` (uma funcionalidade com a sua lógica e a sua porta de entrada), `util` (função pura), `data` (tabela, constante,
  sprite), `type` (só tipo), `config`, `service`. Não se inventa sufixo novo: se nenhum serve, o arquivo está fazendo coisa demais.
  `*.test.ts` e `*.d.ts` seguem como são.
- **Pasta no lugar de prefixo.** Três ou mais módulos com o mesmo prefixo na mesma pasta (`source-hooks`, `source-scan`, `source-tree`) viram uma
  pasta com o nome do prefixo (`source/hooks.module.ts`, `source/scan.util.ts`, `source/tree.module.ts`), sem repetir o prefixo no nome
  do arquivo e sem `index.ts` (a fachada leva um nome que diz o que é: `source/source.module.ts`). Organize por **contexto / área de atuação**,
  como o `cmd/ domain/ data/ infra/` dos projetos Rust, e não por tipo de arquivo. Teste e golden ficam ao lado do módulo. Prefixo que é só
  numeração (`part-1`, `part-2`) não conta. O guarda reprova (`prefix-folder`); `quality.prefixMinModules` e `quality.prefixExempt` ajustam.
- **Limites**: arquivo até 300 linhas; função até 40 linhas, 4 parâmetros, complexidade 10 e 3 níveis de aninhamento.
  Passou: extraia função com nome, agrupe parâmetros num objeto com nome, troque `if` por tabela.
- **Nomes que dizem o que são.** Nada de `dc`, `ub`, `sr`, `ip`. Coordenadas e contadores curtos (`x`, `y`, `w`, `h`, `i`…) valem.
- **Tudo que é exportado tem `/** */`**: o que é e para que serve, numa frase.
- Sem `any`, sem `@ts-ignore`. Comentários e identificadores em inglês.
- **Formato**: Prettier (`.prettierrc.json`), `npm run format` e `npm run format:check` no app.

## Refatorar sem quebrar

1. Antes de mexer, uma rede de regressão que prenda o comportamento de hoje (no renderizador de personagens:
   `render.golden.test.ts`, um hash de cada um dos 16 mil sprites; só se regrava com `UPDATE_GOLDEN=1` quando a mudança de arte é de
   propósito).
2. Um passo por vez (extrair, renomear, trocar `switch` por tabela), com a rede verde a cada passo e um commit por passo.
3. Depois de verde, testes pequenos para as regras que moram em cada módulo (tabela completa, casos de borda).
