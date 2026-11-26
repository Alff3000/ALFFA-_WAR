# Alffa War · Multiplayer Online

Este projeto contém o **Alffa War completo** (todos os agentes, sprites, armas, habilidades e o mapa Posto de Segurança) e um **servidor online**. Com ele você e seus amigos jogam juntos, cada um no seu computador ou celular, usando só o navegador:

* não precisa instalar nada;
* não precisa criar conta;
* não precisa ter assinatura do Claude.

O **modo offline** continua funcionando, inclusive sem o servidor.

---

> **Esta é a versão "pasta única"**: todos os arquivos ficam juntos, sem subpastas, para você enviar ao GitHub direto pelo celular. Onde o tutorial abaixo fala em pastas (`public/`, `server/`, `src/`...), ignore: aqui está tudo na mesma pasta e funciona igual no Render. (Os arquivos de desenvolvimento, que só servem para recompilar o jogo, ficam no pacote completo `alffa-war-online.zip`.)

## Sumário

1. [O que vem neste pacote](#1-o-que-vem-neste-pacote)
2. [Como funciona (resumo)](#2-como-funciona-resumo)
   * [2b. Jogar sem servidor (experimental)](#2b-jogar-sem-servidor-modo-experimental-sem-render)
3. [Tutorial: publicar o jogo de graça na internet (passo a passo)](#3-tutorial-publicar-o-jogo-de-graça-na-internet)
   * [Parte A: criar a conta no GitHub](#parte-a--criar-a-conta-no-github)
   * [Parte B: enviar os arquivos para o GitHub](#parte-b--enviar-os-arquivos-para-o-github)
   * [Parte C: criar a conta no Render](#parte-c--criar-a-conta-no-render)
   * [Parte D: publicar o servidor no Render](#parte-d--publicar-o-servidor-no-render)
   * [Parte E: jogar com os amigos](#parte-e--jogar-com-os-amigos)
   * [Parte F: instalar o app (celular e computador)](#parte-f--instalar-o-app-celular-e-computador)
4. [Como atualizar o jogo depois](#4-como-atualizar-o-jogo-depois)
5. [Limites do plano gratuito do Render](#5-limites-do-plano-gratuito-do-render)
6. [Problemas comuns](#6-problemas-comuns)
7. [Testar no seu próprio computador (opcional)](#7-testar-no-seu-próprio-computador-opcional)
8. [Detalhes técnicos](#8-detalhes-técnicos)

---

## 1. O que vem neste pacote

| Arquivo / pasta | Para que serve |
|---|---|
| `server.js` | O servidor. Entrega o jogo no navegador e cuida das salas online. |
| `server/rooms.js` | Salas, lobby, seleção de agentes, partidas, sincronização e reconexão. |
| `server/sim-loader.js` | Roda a simulação do jogo dentro do servidor, isolada por sala. |
| `server/sim.js` | A simulação do jogo (gerada automaticamente a partir de `src/`). |
| `public/index.html` | O jogo completo que abre no navegador (gerado automaticamente). |
| `public/manifest.webmanifest`, `public/sw.js`, `public/icons/` | Deixam o jogo **instalável como app** (ícone na tela inicial, tela cheia, abre sem internet no modo offline). |
| `assets/pwa/` | Originais do manifesto, do service worker e dos ícones (o `tools/build.js` copia para `public/`). |
| `src/` | Código-fonte do jogo, separado em módulos. |
| `assets/sprites/` | Sprites dos agentes e dos equipamentos. |
| `shell.html` | Modelo da página do jogo (estilos e estrutura). |
| `tools/build.js` | Gera `public/index.html` e `server/sim.js` a partir de `src/` e `assets/`. |
| `package.json` / `package-lock.json` | Dizem ao Render quais bibliotecas instalar (só uma: `ws`, para WebSocket). |
| `render.yaml` | Configuração pronta do Render. |
| `.gitignore` | Arquivos que o GitHub deve ignorar. |
| `README.md` | Este guia. |

> Os arquivos `public/index.html` e `server/sim.js` **já vêm prontos**. Você não precisa rodar nada antes de publicar.

---

## 2. Como funciona (resumo)

* **Um link só.** O endereço do servidor abre o jogo, e o mesmo endereço conecta as salas online.
* **Menu.** Tem três caminhos:
  * **Jogar offline**: igual a antes, contra bots, sem servidor.
  * **Criar sala online**: gera um **código de 6 caracteres**. Você vira o anfitrião (👑).
  * **Entrar em sala online**: digite o código ou abra o link de convite (`seu-link/?sala=CODIGO`).
* **Lobby.** Comporta até 10 jogadores, em duas equipes de até 5.
  * Todo jogador pode: escolher o nome, ver quem está conectado (com ping), trocar de equipe e marcar **PRONTO**.
  * O anfitrião pode:
    * escolher mapa, modo e quantidade de rodadas;
    * escolher os bots (sem bots, equilibrar equipes ou completar 5v5) e a dificuldade deles;
    * escolher o lado inicial e o fogo amigo;
    * expulsar jogadores;
    * iniciar a partida mesmo com a sala incompleta.
* **Seleção de agentes.** Usa a mesma tela do offline.
  * Cada agente só pode ser escolhido por **um jogador por partida**, nas duas equipes. Quando alguém escolhe, o agente aparece como 🔒 para os outros na hora.
  * Quem não escolher em 75 segundos recebe um agente aleatório. Os bots escolhem depois dos humanos.
* **Partida.** O servidor roda o jogo de verdade, a 60 vezes por segundo, com o mesmo código do modo offline. Ele decide tudo:
  * dano, vida, munição e habilidades;
  * colisões, portas e destruição;
  * objetivos e rodadas;
  * os bots.

  Cada jogador envia só os comandos (teclas e mira) e recebe 20 atualizações por segundo, filtradas pelo que **ele** pode ver. Inimigos fora da visão não são enviados.
* **Rodadas.**
  * A próxima rodada começa sozinha depois de 7 segundos, com troca de lados.
  * No fim da partida aparece o placar geral, e o anfitrião devolve todo mundo ao **lobby**.
* **Queda de conexão.**
  * O jogo tenta reconectar sozinho. Recarregar a página também volta para a mesma sala.
  * A vaga fica guardada por 90 segundos.
  * Durante a partida, se o jogador não voltar em 20 segundos, um bot assume o agente dele até ele voltar.

---

## 2b. Jogar sem servidor (modo experimental, sem Render)

Se o jogo **não** foi aberto pelo link do seu servidor (por exemplo, pelo link do Claude ou pelo arquivo `public/index.html` aberto direto), os botões de sala online usam o **modo sem servidor**: o aparelho de quem cria a sala vira o servidor, e cada amigo se conecta direto nele.

**Quem cria a sala (anfitrião):**
1. Toque em **🌐 CRIAR SALA ONLINE** → escreva seu nome → **CRIAR SALA**.
2. Mande para os amigos **o mesmo link do jogo** que você abriu.
3. Quando um amigo te mandar um **código de pedido** (começa com `AW-P`), toque em **➕ CONVIDAR AMIGO** no lobby, cole a mensagem inteira e toque em **GERAR RESPOSTA**.
4. Mande o **código de resposta** (começa com `AW-R`) de volta pelo botão **WhatsApp** ou **📋 Copiar**. Repita para cada amigo.

**Cada amigo:**
1. Abra o link do jogo → **🔑 ENTRAR EM SALA ONLINE** → escreva o nome → **GERAR CÓDIGO DE PEDIDO**.
2. Mande o código para o anfitrião (botão **WhatsApp** ou **📋 Copiar**).
3. Cole o **código de resposta** que ele mandar e toque em **CONECTAR ▶**.

**Limites deste modo:**
- O anfitrião precisa ficar com o jogo **aberto e na tela** até o fim. Se ele sair, trocar de app ou a tela apagar, a sala para ou acaba para todos.
- Não há servidor de retransmissão (TURN). Em algumas redes (4G de certas operadoras, Wi-Fi de empresa ou escola) a conexão direta é bloqueada e o amigo não entra. Se falhar, tentem outra rede (o ideal é o anfitrião no Wi-Fi de casa) e gerem novos códigos.
- Se a conexão de um amigo cair, ele **não** volta sozinho: em até 1 minuto e meio ele toca em ENTRAR EM SALA de novo (a opção “Voltar para a minha vaga” vem marcada), troca novos códigos com o anfitrião e volta com o mesmo agente. Durante a partida, o anfitrião acha o botão **➕ RECONECTAR AMIGO** no menu (Esc / ☰).
- Um código de pedido serve para uma única conexão.
- A regra é a mesma do servidor: o aparelho do anfitrião valida tudo (dano, vida, munição, habilidades, objetivos) e cada jogador só recebe o que o seu agente pode ver.

## 3. Tutorial: publicar o jogo de graça na internet

Você vai usar dois sites gratuitos:

* **GitHub**: guarda os arquivos do jogo, como um "Google Drive para código".
* **Render**: liga o servidor e cria o link público do jogo.

Leva uns 20 minutos na primeira vez. Use um **computador** (pelo celular é bem mais difícil).

> **Antes de começar:** descompacte o arquivo `alffa-war-online.zip`. No Windows, clique com o botão direito no arquivo → **Extrair tudo…** → **Extrair**. Você vai ter uma pasta chamada `alffa-war-online` com os arquivos da tabela acima.

### Parte A · Criar a conta no GitHub

1. Acesse **https://github.com**.
2. Clique em **Sign up** (canto superior direito).
3. Digite seu e-mail, crie uma senha e um nome de usuário (por exemplo `seunome-games`). Clique em **Continue** em cada etapa.
4. Resolva a verificação ("puzzle") e confirme o código que chega no seu e-mail.
5. Se aparecerem perguntas sobre "como você vai usar o GitHub", clique em **Skip personalization** (ou responda qualquer coisa).

### Parte B · Enviar os arquivos para o GitHub

1. Já logado no GitHub, clique no **+** no canto superior direito → **New repository**.
2. Preencha:
   * **Repository name**: `alffa-war`
   * **Public** ou **Private**: os dois funcionam com o Render. **Private** esconde o código de outras pessoas.
   * Deixe **desmarcado** "Add a README file".
3. Clique em **Create repository**.
4. Na página seguinte, clique no link **"uploading an existing file"**. Fica no texto *"…or upload an existing file"*, no meio da página.
5. Abra a pasta `alffa-war-online` no seu computador e **selecione tudo dentro dela** (Ctrl+A no Windows, Cmd+A no Mac):
   * as pastas `server`, `public`, `src`, `assets` e `tools`;
   * os arquivos `server.js`, `package.json`, `package-lock.json`, `render.yaml`, `.gitignore`, `README.md` e `shell.html`.

   **Arraste tudo** para a área "Drag files here" da página do GitHub. Use o Chrome ou o Edge, que aceitam arrastar pastas.
   > O arquivo `.gitignore` começa com ponto e pode estar **oculto**. No Windows Explorer, ative **Exibir → Itens ocultos**. No Mac, aperte **Cmd+Shift+.** (ponto). Se ele ficar de fora, não tem problema: o jogo funciona igual.
6. Espere a barra de envio terminar. Confira se aparecem as pastas **server**, **public**, **src**, **assets** e **tools** na lista.
7. Desça a página e clique no botão verde **Commit changes**.
8. Pronto. Na página do repositório devem aparecer `server.js`, `package.json`, `render.yaml` e as pastas.

> **Conferência importante:** clique na pasta `public` e veja se existe `index.html` dentro dela. Clique na pasta `server` e veja se existem `rooms.js`, `sim-loader.js` e `sim.js`. Se alguma pasta veio vazia, repita o passo 4 arrastando só essa pasta.

### Parte C · Criar a conta no Render

1. Acesse **https://render.com** e clique em **Get Started** (ou **Sign Up**).
2. Escolha **GitHub** para entrar com a conta que você acabou de criar. Clique em **Authorize Render**.
3. Confirme o e-mail se o Render pedir.
4. Não é preciso cadastrar cartão para o plano **Free**.

### Parte D · Publicar o servidor no Render

1. No painel do Render (Dashboard), clique em **+ New** (canto superior direito) → **Web Service**.
2. Em **Source Code** / **Git Provider**, clique em **GitHub**.
   * Se o repositório `alffa-war` não aparecer, clique em **Configure account** / **Configure GitHub App**.
   * Escolha **All repositories** (ou selecione só o `alffa-war`) e clique em **Save** / **Install**. Volte ao Render.
3. Clique em **Connect** ao lado de `alffa-war`.
4. Preencha a configuração exatamente assim:

   | Campo | Valor |
   |---|---|
   | **Name** | `alffa-war`, ou outro nome. Ele vira parte do link (`https://NOME.onrender.com`). |
   | **Language** / **Runtime** | `Node` |
   | **Branch** | `main` |
   | **Region** | A mais perto de vocês. Para o Brasil, normalmente **Virginia (US East)** tem o menor ping. |
   | **Root Directory** | Deixe **vazio**. |
   | **Build Command** | `npm install` |
   | **Start Command** | `node server.js` |
   | **Instance Type** | **Free** |

5. Desça até **Advanced** (opcional, mas recomendado):
   * em **Health Check Path**, escreva `/healthz`;
   * em **Environment Variables**, clique em **Add Environment Variable** e escreva `NODE_VERSION` com o valor `20`.
6. Clique em **Deploy Web Service**.
7. Aparece uma tela de **Logs**. Espere 2 a 5 minutos até aparecer:
   ```
   Alffa War online em http://localhost:10000
   ```
   e o status mudar para **Live** (verde). O número da porta pode ser outro; o Render escolhe a porta sozinho e o servidor já usa ela.
8. No topo da página aparece o seu link, por exemplo **`https://alffa-war.onrender.com`**. **Esse é o link do jogo.**
9. Abra o link no navegador. O menu do Alffa War deve aparecer com os botões **JOGAR OFFLINE**, **CRIAR SALA ONLINE** e **ENTRAR EM SALA ONLINE**.

> **Alternativa usando o `render.yaml` (Blueprint):** em **+ New → Blueprint**, escolha o repositório `alffa-war` e clique em **Apply**. O Render lê o arquivo `render.yaml` e configura tudo sozinho.

### Parte E · Jogar com os amigos

1. Abra **o seu link** (ex.: `https://alffa-war.onrender.com`).
   * Se o servidor estava "dormindo", a primeira abertura pode levar até **1 minuto**. Veja a seção 5.
2. Clique em **🌐 CRIAR SALA ONLINE**, digite seu nome e clique em **CRIAR SALA**.
3. No lobby aparece o **código da sala** (ex.: `K7Q2ZP`). Para convidar:
   * **WhatsApp**: abre o WhatsApp com a mensagem e o link de convite prontos;
   * **📋 Copiar link**: copia o link `https://alffa-war.onrender.com/?sala=K7Q2ZP` para você colar onde quiser;
   * ou mande só o código: o amigo abre o seu link, clica em **ENTRAR EM SALA ONLINE** e digita o código.
4. Cada amigo:
   * digita o nome;
   * escolhe a equipe (**ENTRAR NA ALFA** / **ENTRAR NA ÔMEGA**);
   * clica em **MARCAR PRONTO**.
5. Você, o anfitrião (👑):
   * ajusta rodadas, bots, dificuldade, lado inicial e fogo amigo;
   * clica em **ESCOLHER AGENTES** quando todos estiverem prontos.
6. Cada um escolhe o agente e clica em **RESERVAR**. Agentes já escolhidos aparecem com 🔒 e o nome de quem pegou.
7. Você clica em **INICIAR PARTIDA**. Boa partida!
8. No fim da partida, clique em **VOLTAR AO LOBBY (todos)** para jogar de novo com a mesma sala.

> Funciona em computador (teclado e mouse) e em celular (controles de toque; use o celular **na horizontal**). Cada jogador pode usar uma internet diferente: Wi-Fi, 4G ou 5G.

### Parte F · Instalar o app (celular e computador)

O Alffa War é um **app instalável** (PWA): não precisa de loja nem de conta. Cada pessoa instala a partir do **seu link do Render**.

| Aparelho | Como instalar |
|---|---|
| **Android** (Chrome) | Abra o link e toque em **📲 INSTALAR O APP** no menu do jogo → **Instalar**. Se o botão não abrir a janela, toque no menu **⋮** do Chrome → **Instalar app** (ou **Adicionar à tela inicial**). |
| **iPhone / iPad** | Abra o link no **Safari** → botão **Compartilhar** (quadrado com seta ⬆︎) → **Adicionar à Tela de Início** → **Adicionar**. No iPhone só o Safari instala apps. |
| **Computador** (Chrome ou Edge) | Abra o link e clique em **📲 INSTALAR O APP**, ou no ícone de instalar ⊕ no fim da barra de endereço → **Instalar**. |

Como o app funciona depois de instalado:

* Aparece um ícone do **Alffa War** na tela inicial (ou no menu Iniciar).
* Ele abre em **tela cheia**, sem a barra do navegador, e no celular fica na horizontal.
* O **modo offline** funciona mesmo **sem internet**, porque o jogo fica guardado no aparelho.
* O **modo online** precisa de internet e usa as mesmas salas e códigos de quem joga pelo navegador.
* Quando você publicar uma versão nova no Render, o app se atualiza sozinho na próxima vez que for aberto com internet.

O botão 📲 só aparece quando o jogo é aberto pelo link do servidor, e some quando o app já está instalado.

> **Opcional · arquivo .apk para Android:**
> * O site gratuito **PWABuilder** (https://www.pwabuilder.com) gera um pacote Android a partir do seu link. Cole o link do Render, clique em **Start** e depois em **Package for stores → Android**.
> * Ele entrega um .zip com um **.apk** (para instalar direto no celular) e um **.aab** (para publicar na Google Play, que exige conta de desenvolvedor paga).
> * Para o app abrir sem a barra de endereço, o PWABuilder fornece um arquivo `assetlinks.json`. Coloque-o em `public/.well-known/assetlinks.json` e envie para o GitHub.
> * Para jogar com os amigos, a instalação pelo navegador (tabela acima) já basta.

---

## 4. Como atualizar o jogo depois

Quando você receber uma versão nova dos arquivos:

1. Abra o repositório `alffa-war` no GitHub.
2. Clique em **Add file → Upload files**.
3. Arraste os arquivos ou pastas novos. Os que tiverem o mesmo nome são substituídos.
4. Clique em **Commit changes**.
5. O Render percebe a mudança e **publica sozinho** em 2 a 5 minutos (opção *Auto-Deploy*). Acompanhe pela aba **Events** do serviço.

> Salas abertas durante uma atualização são encerradas. Os jogadores só precisam criar a sala de novo.

---

## 5. Limites do plano gratuito do Render

* **Servidor "dorme".** Depois de **15 minutos sem ninguém usando**, o Render desliga o servidor. Quando alguém abre o link de novo, ele religa sozinho, mas a página pode demorar **até ~1 minuto** para abrir.
  * Durante a partida e no lobby o jogo envia sinais constantes, então ele não dorme no meio do jogo.
  * Dica: abra o link uns 2 minutos antes de chamar os amigos.
* **750 horas grátis por mês** (somando todos os serviços grátis da sua conta). Para um único jogo, isso cobre o mês inteiro.
* **Reinícios.** O Render pode reiniciar o servidor grátis a qualquer momento. As salas ficam na memória, então um reinício encerra as salas abertas. Basta criar outra.
* **Processamento.** A máquina grátis é pequena.
  * Nos testes, uma sala lotada (10 jogadores, ou jogadores mais bots) usou cerca de 6% de um processador completo.
  * Isso deve rodar bem com 1 sala por vez. Com várias salas lotadas ao mesmo tempo, pode haver travadas.
  * Se acontecer, o plano **Starter** (pago) do Render resolve.
* **Tráfego.** Cada jogador recebe em média 10 a 16 KB por segundo, o que fica bem dentro do limite mensal grátis para partidas entre amigos.

---

## 6. Problemas comuns

| Sintoma | O que fazer |
|---|---|
| O link demora para abrir | O servidor estava dormindo. Espere até 1 minuto e recarregue. |
| Aparece "O modo online precisa do servidor do Alffa War" | Você abriu o jogo por outro lugar (arquivo local ou a versão de visualização). Abra pelo **link do Render**. |
| "Sala não encontrada" | Confira o código. Ou o servidor reiniciou e a sala acabou: crie uma nova. |
| "A partida já começou" | Só dá para entrar pelo lobby. Peça ao anfitrião para terminar a partida e voltar ao lobby. |
| Ping alto (número vermelho no canto) | Troque a **Region** do serviço no Render (Settings → Region exige criar outro serviço). Para o Brasil, *US East (Virginia)* costuma ser a melhor. Prefira Wi-Fi ao 4G. |
| No Render aparece **Build failed** | Abra **Logs** e confira se `package.json` está na raiz do repositório (não dentro de outra pasta) e se o **Root Directory** está vazio. |
| No Render aparece "Cannot find module './server/rooms'" | A pasta `server` não foi enviada. Repita o envio dela (Parte B, passo 5). |
| A tela fica "RECONECTANDO…" | A internet de alguém caiu. O jogo tenta voltar sozinho por cerca de 1 minuto. Recarregar a página também funciona. |

---

## 7. Testar no seu próprio computador (opcional)

Só se quiser testar antes de publicar:

1. Instale o **Node.js** (versão LTS) em https://nodejs.org.
2. Abra um terminal **dentro da pasta** `alffa-war-online`:
   * **Windows**: abra a pasta, clique na barra de endereço, digite `cmd` e aperte Enter.
   * **Mac**: abra o app **Terminal**, digite `cd ` (com espaço) e arraste a pasta para a janela.
3. Rode:
   ```
   npm install
   npm start
   ```
4. Abra **http://localhost:3000** em duas abas (ou em dois navegadores) e crie e entre na sala para testar.
5. Outros computadores na **mesma rede Wi-Fi** podem entrar pelo IP do seu computador, por exemplo `http://192.168.0.10:3000`. Para amigos em outras redes, use o Render.

---

## 8. Detalhes técnicos

### Arquitetura

* **Servidor autoritativo.**
  * Cada sala roda a simulação completa do jogo (o mesmo código do modo offline: mundo, agentes, armas, habilidades e bots) num **contexto isolado** do Node (`vm`). As salas não compartilham estado nem configurações.
  * Passo fixo de 60 Hz. Snapshots a 20 Hz.
* **Comunicação.** WebSocket nativo do navegador, no caminho `/ws`.
  * No servidor, foi usada a biblioteca `ws`, mais leve, no lugar do Socket.IO.
  * A reconexão, o ping e os "batimentos" de conexão foram implementados no próprio jogo.
* **O que vai pela rede.**
  * Do jogador para o servidor: só comandos compactos `[mx, my, mira x, mira y, elevação, botões, arma]`, numerados.
  * Do servidor para o jogador: diferenças (delta) dos agentes, entidades (projéteis, granadas, drones, torretas, minas, traps, emissores, fogo, gás, gelo…), mapa (portas, destruição, barricadas, gelo) e eventos (tiros, explosões, habilidades, sons).
  * Nenhuma imagem ou sprite é transmitido: tudo já está no `index.html`.
* **Campo de visão.** O servidor envia a cada jogador apenas:
  * os inimigos que **ele** está vendo (ou que estão marcados ou rastreados pela equipe dele);
  * os dispositivos inimigos que estão na linha de visão dele.

  Inimigos fora da visão chegam só como "oculto", sem posição.
* **Suavidade.**
  * Os outros agentes, drones e cobras aparecem com **interpolação** (100 ms).
  * Os projéteis são extrapolados.
  * O seu próprio movimento usa **predição com reconciliação**: andar e mirar respondem na hora.
  * Os tiros usam **compensação de latência**: o servidor "volta no tempo" até onde você via o alvo, até 250 ms.
* **Proteções.**
  * Os comandos são validados e limitados.
  * Há limite de mensagens por segundo e limite de tentativas de entrar em salas por IP.
  * Os nomes são sanitizados.
  * Só o anfitrião muda as configurações, inicia e expulsa.
  * O equipamento escolhido é validado contra as opções do agente.
  * Posição, vida e munição nunca são aceitas do cliente.

### Adicionar novos agentes, mapas, armas e equipamentos

A sincronização é **genérica**: qualquer campo novo do agente e qualquer novo tipo de dispositivo guardado nos arrays do `World` já vai pela rede sem mudar o protocolo.

Para incluir conteúdo novo:

1. Edite os arquivos em `src/` e coloque os sprites em `assets/sprites/`.
2. Rode `node tools/build.js`. Ele gera `public/index.html` e `server/sim.js`.
3. Envie os arquivos alterados para o GitHub. O Render publica sozinho.

Se um novo dispositivo usar um array novo no `World`, adicione o nome dele em `NET.ENTITY_ARRAYS`, no arquivo `src/19_net_common.js`.
