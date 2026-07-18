# Apontamento de Horas — HubSpot UI Extension

Sistema de apontamento de horas de desenvolvimento em Projetos e Serviços de clientes,
construído inteiramente dentro do HubSpot (Developer Projects framework — sem Vercel, sem
backend externo). Substitui o Custom Object "Horas" antigo, que não escalava (sem rollup
nativo, sujeito a limite de linha por tier).

Portal de desenvolvimento: **48264283** (`LuanDesenvolvimento`, conta `DEVELOPER_TEST`).

## Contexto e regra de ouro

A empresa presta serviços de desenvolvimento sob duas modalidades, ambas objetos **nativos**
do HubSpot (não Custom Objects):

- **Projeto** (object type `0-970`) — trabalho maior, com pipeline/fases próprias.
- **Serviço** (object type `0-162`) — demandas pontuais tipo "Ajuste na API".

Cada um pode ter várias **Demandas** (Task nativa, `0-27`), e cada Demanda pode ter várias
**Sessões** de trabalho (Subtask nativa do HubSpot — feature beta, só vai 1 nível de
profundidade: Task → Subtask, não dá pra aninhar mais).

```
Projeto (0-970) ou Serviço (0-162)
      │  associação nativa
      ▼
Task "Demanda" (0-27)
      │  subtask nativa (beta, 1 nível)
      ▼
Subtask "Sessão de trabalho" (também um registro 0-27, com parentTaskId)
```

**Regra de ouro do sistema**: toda hora só existe no sistema se entrar como uma Subtask
criada pelo card "Apontamento de Horas" (esta UI Extension). Não existe outra via de entrada
oficial de dados — o card é o único ponto de escrita pretendido.

> ⚠️ Isso é uma intenção de produto, não uma trava técnica. Nada impede alguém de editar
> `hora_inicio`/`hora_fim` direto na Task via UI nativa do HubSpot, batendo a validação.
> Para fechar essa lacuna, configure permissão de campo (Configurações → Propriedades →
> restringir quem pode editar `hora_inicio`, `hora_fim`, `minutos_gastos`, `hs_task_body`).

## Modelo de dados

### Task (`0-27`) — Demanda e Sessão usam o mesmo objeto

| Propriedade | Tipo | Papel |
|---|---|---|
| `hs_task_subject` | nativa | Nome da Demanda ou da Sessão |
| `hs_task_body` | nativa (html) | Descrição da sessão (usada só nas Subtasks) |
| `categoria_tarefa` | enumeration | Existe no schema (`apontamento_de_horas` / `tarefa_geral`), mas **não é mais usada como filtro** no card (ver "Decisões tomadas durante o uso real") |
| `horas_orcadas` | number | Orçamento de horas da Demanda |
| `hora_inicio` | datetime | Início da sessão (só Subtask) |
| `hora_fim` | datetime | Fim da sessão (só Subtask) |
| `minutos_gastos` | **calculation** | `(hora_fim - hora_inicio) / 60000` — só Subtask |
| `minutos_totais` | **rollup** (Sum) | Soma de `minutos_gastos` das Subtasks associadas — só Demanda |
| `horas_totais` | **calculation** | `minutos_totais / 60` |
| `saldo_horas` | **calculation** | `horas_orcadas - horas_totais` (property nativa; a function recalcula esse valor no código também, ver nota abaixo) |

### Projeto (`0-970`)

| Propriedade | Tipo | Papel |
|---|---|---|
| `minutos_totais_consumidos` | **rollup** (Sum) | Soma de `minutos_totais` das Tasks associadas |
| `horas_totais_consumidas` | **calculation** | `minutos_totais_consumidos / 60` |

### Serviço (`0-162`)

| Propriedade | Tipo | Papel |
|---|---|---|
| `tipo_servico` | enumeration | Ajuste / Suporte / Consultoria |
| `minutos_totais_consumidos` | **rollup** (Sum) | Soma de `minutos_totais` das Tasks associadas |
| `horas_totais_consumidas` | **calculation** | `minutos_totais_consumidos / 60` |

### ⚠️ Rollups vazios retornam `null`, não `0`

Quando uma Demanda ainda não tem nenhuma Subtask, `minutos_totais` fica **vazio** (não
zero), e isso propaga como vazio por `horas_totais` e `saldo_horas` (calculations não tratam
`null` como `0`). A function `get-project-hours.js` normaliza isso: trata `horas_totais`
ausente como `0`, e **recalcula `saldo_horas` no código** (`horasOrcadas - horasTotais`) em
vez de confiar direto na propriedade `saldo_horas`, que também herdaria o vazio.

### Propriedade órfã

A propriedade `horas` (protótipo antigo, em `0-27`) não pôde ser apagada — está "em uso por
um requisito de objeto" (`OBJECT_REQUIREMENT`) que não é visível/editável via API. Não afeta
nada funcionalmente, só ficou como lixo cosmético no schema.

## Associações (IDs verificados neste portal)

Association type IDs não são universais — foram obtidos via
`GET /crm/v4/associations/{from}/{to}/labels` neste portal especificamente. Se replicar em
outro portal, **reverifique esses números antes de reusar o código**.

| De → Para | `associationCategory` | `associationTypeId` | Observação |
|---|---|---|---|
| Projeto (`0-970`) → Task (`0-27`) | `HUBSPOT_DEFINED` | `1246` | |
| Serviço (`0-162`) → Task (`0-27`) | `HUBSPOT_DEFINED` | `852` | |
| Task pai → Subtask (leitura) | `HUBSPOT_DEFINED` | `1312` | "Links parent task to sub task" |
| Subtask → Task pai (escrita, na criação) | `HUBSPOT_DEFINED` | `1313` | "Links sub task to parent task" |
| Serviço (`0-162`) → Company | `HUBSPOT_DEFINED` | `792` | Confirmado existir; não usado ainda no código |
| Projeto (`0-970`) → Company | `HUBSPOT_DEFINED` | `1236` (padrão) / `1299` (Primary) | Confirmado existir; não usado ainda no código |

### ⚠️ Pegadinha: a API de leitura e a de escrita usam nomes de campo diferentes

- **Leitura** (`GET /crm/v4/objects/{type}/{id}/associations/{toType}`) retorna
  `associationTypes: [{ category, typeId }]`.
- **Escrita** (`PUT`/`POST` de associação, ou `associations` no create) espera
  `{ associationCategory, associationTypeId }`.

Mesmo conceito, chaves com nomes diferentes. Já caiu nessa pegadinha uma vez (filtro
silenciosamente não batia nada porque comparava `t.associationTypeId` que não existe na
resposta de leitura — o campo certo é `t.typeId`).

### ⚠️ Pegadinha: associação de Subtask só pode ser criada junto com o registro

`PUT /crm/v4/objects/{subtaskId}/associations/tasks/{parentId}` **depois** de a Subtask já
existir falha com `"Sub-task to task associations can only be created on sub-task creation"`.
A associação tem que vir dentro do `associations` do próprio `POST /crm/v3/objects/tasks` que
cria a Subtask (é assim que `create-subtask.js` faz).

## Arquitetura técnica

```
lancamentohoras/
  hsproject.json                    # platformVersion 2026.03
  src/app/
    app-hsmeta.json                 # app "lancamentohoras-App", auth static, escopos mínimos
    cards/
      hours-card-hsmeta.json        # card "card_hours", location crm.record.tab
      HoursCard.tsx                 # React/TSX, único componente de UI
      package.json / tsconfig.json / eslint.config.js
    functions/
      get-project-hours-hsmeta.json + get-project-hours.js   # GET (leitura)
      create-subtask-hsmeta.json    + create-subtask.js       # criar sessão
      delete-subtask-hsmeta.json    + delete-subtask.js       # excluir sessão
      package.json                  # dependência: axios
```

### Por que UI Extension e não o recurso nativo de Subtasks

O painel nativo de Subtasks do HubSpot não resolve a experiência de uso real:

1. Não lista as sessões em tabela — precisa abrir subtask por subtask pra ver o horário.
2. O `DateInput` nativo (usado nas propriedades `hora_inicio`/`hora_fim`) não tem seletor de
   hora, só data.
3. A regra "sessão só pode ser das 08:00 às 18:00, terminando depois do início" precisa ser
   bloqueada **na entrada**, e rollup/calculation só calculam o que já foi salvo.

### Escopos do app (`app-hsmeta.json`)

```
oauth, crm.objects.projects.read, crm.objects.projects.write,
crm.objects.services.read, crm.objects.services.write
```

**Task não tem escopo próprio reconhecido** — `crm.objects.tasks.read`/`.write` retornam erro
`"scope could not be recognized"` ao fazer deploy. Acesso a Tasks funciona sem declarar
escopo específico para elas.

O token de runtime das functions vem automaticamente via `process.env.PRIVATE_APP_ACCESS_TOKEN`
— é injetado pelo HubSpot porque o app usa `"auth": { "type": "static" }`. Não precisa (e não
tem) `hs secret add` manual para esse token.

### `hours-card-hsmeta.json`: `objectTypes` usa nome, não ID numérico

O builder do HubSpot exige `objectTypes: ["PROJECT", "SERVICE"]` (nomes em maiúsculo) nesse
arquivo de configuração — usar `"0-970"`/`"0-162"` aqui quebra o build
(`"The object name 0-970 is invalid"`). Já **dentro do código** (context da extensão,
parâmetros da function), o formato usado é o ID numérico `0-970`/`0-162`. Os dois formatos
coexistem em lugares diferentes do mesmo sistema — não é inconsistência nossa, é assim que o
HubSpot funciona.

### Bundling de serverless function não resolve `require('./arquivo-irmao')`

Cada `app-function` é empacotado isoladamente a partir do seu `entrypoint` declarado no
`-hsmeta.json`. Um `require('./hubspot-api')` para um arquivo helper vizinho falha em produção
com `Cannot find module './hubspot-api'` (funciona local, quebra no deploy). Por isso as 3
functions têm código duplicado (cliente axios, IDs de associação) em vez de um helper
compartilhado — é intencional, não descuido.

## Fluxo de dados

### Leitura (`get-project-hours.js`)

1. Recebe `{ objectTypeId, objectId }` do Projeto/Serviço atual (via `context.crm` do card).
2. Busca as Tasks associadas (`GET /crm/v4/objects/{objectTypeId}/{objectId}/associations/tasks`,
   filtrando pelo `associationTypeId` correto pra Projeto ou Serviço).
3. Batch-read das propriedades dessas Tasks (`POST /crm/v3/objects/tasks/batch/read`).
4. **Mostra todas** as Tasks associadas — não filtra mais por `categoria_tarefa` (ver decisão
   abaixo).
5. Para cada Task, em paralelo (`Promise.all`), busca as Subtasks associadas e seus dados.
   Erro ao buscar as Subtasks de uma Task não derruba as outras — fica isolado em
   `subtasksError` naquele item específico.
6. Retorna `{ success: true, tasks: [{ id, name, horasOrcadas, horasTotais, saldoHoras,
   subtasks: [...], subtasksError }] }`.
7. O total do topo do card (`horas_totais_consumidas`) **não** passa por essa function — vem
   direto do hook nativo `useCrmProperties` no card, lendo a propriedade rollup do próprio
   registro.

### Criação de sessão (`create-subtask.js`)

1. Recebe `{ parentTaskId, name, date: {year, month, date}, startTime: {hours, minutes},
   endTime: {hours, minutes}, description }`.
2. Valida no servidor (segunda camada — o client já bloqueia o botão, mas a function é o
   portão real de escrita):
   - `endTime` > `startTime`.
   - `startTime.hours >= 8`.
   - `endTime` ≤ 18:00.
3. Monta o timestamp combinando data + hora com offset fixo `-03:00` (fuso único da empresa,
   Brasil não tem horário de verão desde 2019 — não há lógica de timezone dinâmica).
4. Cria a Task com `hs_task_subject` (nome digitado ou "Sessão DD/MM/AAAA" como fallback),
   `hora_inicio`, `hora_fim`, `hs_task_body` (descrição), `categoria_tarefa`, **e a associação
   de subtask já embutida no mesmo POST** (ver pegadinha acima).
5. Retorna a sessão criada (incluindo `minutos_gastos`, já calculado pelo HubSpot no mesmo
   request).

### Exclusão de sessão (`delete-subtask.js`)

`DELETE /crm/v3/objects/tasks/{subtaskId}`. Sem soft-delete, sem histórico — é definitivo.

## Regras de negócio (validação)

Aplicadas em **duas camadas** (client, para UX imediata; server, como portão real):

1. `hora_fim` tem que ser depois de `hora_inicio`.
2. `hora_inicio` não pode ser antes das **08:00**.
3. `hora_fim` não pode passar das **18:00**.
4. O card usa **um único seletor de data** para a sessão inteira (não tem data separada pra
   início e fim) — isso por construção já impede sessão atravessar meia-noite/virar o dia
   seguinte, sem precisar de uma checagem "mesmo dia calendário" à parte.
5. Botão de confirmar fica desabilitado enquanto a chamada está em andamento (evita duplo
   clique criando sessão duplicada).

Os limites 08:00–18:00 foram uma decisão explícita para simplificar timezone: em vez de tratar
fuso horário de verdade, a empresa fixou uma janela de horário comercial única.

## Decisões tomadas durante o uso real (não estavam no desenho original)

- **Card mostra TODAS as Tasks associadas ao Projeto/Serviço**, não só as com
  `categoria_tarefa = "Apontamento de Horas"`. A propriedade `categoria_tarefa` continua
  existindo no schema, só não é mais usada como filtro no `get-project-hours.js`.
- **Campo "Nome da sessão"** foi adicionado ao modal de criação (não estava no desenho
  original) — vira `hs_task_subject` da Subtask e aparece como primeira coluna da tabela.
- **Janela 08:00–18:00** (em vez de só limite de 18:00) — decisão para simplificar timezone.

## Limitações conhecidas / decisões conscientes

- **Volume esperado é baixo** (poucas dezenas de Demandas/Sessões por Projeto — confirmado:
  ~24 chamados/dia, 6 devs). Por isso a leitura busca tudo de uma vez ao abrir o card
  (paralelizado com `Promise.all`), sem paginação nem "buscar sob demanda ao expandir". Não
  vale a pena paginar nesse volume — só reconsiderar se a operação crescer para dezenas de
  devs ou centenas de Projetos ativos simultâneos.
- **Rollup properties não são criáveis via API pública do HubSpot** — só pela UI
  (Configurações → Propriedades → Criar propriedade → tipo Rollup). As 3 propriedades rollup
  deste projeto (`minutos_totais` em Task, `minutos_totais_consumidos` em Projeto e Serviço)
  foram criadas manualmente na UI; todo o resto (~10 propriedades simples e calculations) foi
  criado via API.
- **Apps com serverless functions exigem HubSpot Enterprise para instalar em produção**
  (contas de desenvolvimento/teste funcionam sem isso). Confirmado que o portal de produção da
  empresa é Sales Enterprise — não é bloqueador.
- **Validação de horário só é garantida passando pela function** — editar as propriedades
  direto na Task via UI nativa do HubSpot não é bloqueado pelo HubSpot em si. Mitigação:
  configurar permissão de campo restringindo quem pode editar `hora_inicio`/`hora_fim`/
  `minutos_gastos`/`hs_task_body` (pendente de configuração pelo usuário).
- **Timer em tempo real (start/stop) está fora de escopo** — essa versão é só formulário
  manual de início/fim.
- **Sem migração de dados do Custom Object "Horas"** antigo.
- **Sem consolidação mensal de consumo por Empresa** — discutido mas não implementado ainda
  (ver "Próximos passos").

## Próximos passos discutidos (não implementados)

- **Consumo mensal por Serviço, refletindo em Empresa**: o cliente contrata um pacote de horas
  mensal (ex: 400h/mês) e vai abrindo múltiplos Serviços ("chamados") ao longo do mês: é
  preciso agregar isso na Empresa para o relatório de fechamento do mês. Decisão em aberto:
  como uma propriedade (`minutos_consumidos_mes_atual`) não reseta sozinha à virada do mês —
  só atualiza quando algo escreve nela —, a proposta é usar um **HubSpot Workflow** (gatilho
  agendado/recorrente + ação de Custom Code) para recalcular esse valor periodicamente, em vez
  de embutir essa lógica nas serverless functions do card (que só devem cuidar de
  criar/listar/excluir sessões). Isso ainda não foi desenhado em detalhe nem implementado.
- **Relatórios nativos**: como Projeto/Serviço/Task são objetos padrão (não Custom Object), dá
  pra usar o Custom Report Builder do HubSpot direto, cruzando Task com Projeto/Serviço pela
  associação nativa. Atenção: um relatório do tipo "Tasks onde categoria = Apontamento" vai
  misturar linhas de Demanda (que têm `horas_totais`/`saldo_horas`) com linhas de sessão
  individual (que têm `minutos_gastos`/`hora_inicio`) — filtrar também por
  `hs_task_is_sub_task` pra separar os dois níveis.

## Configuração / deploy

```bash
cd lancamentohoras
hs project upload          # build + deploy no portal configurado (48264283 por padrão)
hs project dev             # desenvolvimento local com hot reload
```

Depois do primeiro upload, o card **precisa ser adicionado manualmente** à view de registro do
Projeto e do Serviço (HubSpot não faz isso sozinho): abrir um registro → **Personalizar** →
selecionar a aba → **+** → filtrar por **App** → escolher "Apontamento de Horas" → Salvar.
Precisa ser feito uma vez para Projeto e uma vez para Serviço (e de novo se algum time tiver
uma view customizada separada).

## Testes realizados

- ✅ Criação de propriedades simples via API, com validação de valor real gravado.
- ✅ Cálculo de `minutos_gastos` conferido com registro de teste (90 min para 13:00–14:30).
- ✅ Rollups (`minutos_totais`, `minutos_totais_consumidos` x2) criados na UI e validados via
  API depois de sessões reais.
- ✅ Fluxo completo no Projeto "Bloxs": listagem de Demandas, expansão, criação de sessão via
  modal, totais recalculando (Demanda e Projeto).
- ✅ Fluxo completo no Serviço "tests": mesmo comportamento confirmado.
- ⏳ Exclusão de sessão (lixeira + confirmação) — a testar pelo usuário.
- ⏳ Bloqueio de horário fora de 08:00–18:00 — a testar pelo usuário.
