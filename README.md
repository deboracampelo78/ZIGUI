# Zigui

PWA de **micro-respiro e reset de contexto** (45s a 120s) para trocas entre tarefas ou momentos de sobrecarga.

**Use sem login primeiro; entre com Google para sincronizar ou acessar recursos Pro.**

- **Tela inicial:** "Como você está agora?" com 22 situações (botões em pílula, sem precisar rolar) em 4 grupos (Acalmar · Corpo · Sentimentos · Foco & mente), contador "ZIGUIs hoje" e botão "Surpreenda-me".
- **Pulso Visual (≈60s):** cada situação tem o **seu** Pulso exclusivo (canvas 2D, em `frontend/src/pulse/draw/`), um ritmo de respiração com frases próprias, uma paleta de cores para escolher (lembrada no aparelho) e, quando faz sentido, um recado de cuidado no final. Tudo configurado em `frontend/src/zigui.ts`:

  | Grupo | Situação → Pulso |
  |---|---|
  | Acalmar | Mente acelerada → Fio · Ansiedade → Maré · Pânico → Âncora · Irritação → Brasa · Sobrecarga → Constelação · Preciso respirar → Bolha |
  | Corpo | Cansaço → Nascer do sol · Descansar a vista → Horizonte · Quero dormir → Noite · Dor de cabeça → Buraco negro (na névoa) · Fome → Gotas |
  | Sentimentos | Desânimo → Flor · Me animar → Fogos · Preciso de coragem → Montanha · Saudades → Lanternas · Preciso de carinho → Abraço · Gratidão → Vaga-lumes |
  | Foco & mente | Mudança de tarefa → Neon · Preciso de foco → Foco · Quero ideias → Caleidoscópio · Preciso decidir → Clareza · Quero meditar → Mandala sagrada |

  **Para criar uma situação nova:** desenhe o Pulso em `pulse/draw/`, registre em `pulse/visuals.ts`, adicione em `STATES` (`zigui.ts`) e o valor em `ZiguiState` (backend `app/core/domain.py` + uma migration que chama `sync_schema`).
- **PRO (em breve):** "Mapa de Padrões" — clicar leva ao login ou ao upgrade.

| Parte | Pasta | Tecnologia |
|---|---|---|
| Telas (PWA — instalável no celular e no computador) | [frontend/](frontend/) | React + Vite + vite-plugin-pwa |
| Servidor (API) | [backend/](backend/) | Python, FastAPI |
| Banco de dados | — | MongoDB (local ou MongoDB Atlas) |
| Login | — | Opcional, com conta Google |

Decisões sobre o banco de dados: [docs/database.md](docs/database.md).

---

## 1. Criar o login com Google (uma única vez)

1. Acesse <https://console.cloud.google.com/> e crie um projeto (ex.: "Zigui").
2. Menu **APIs e serviços → Tela de consentimento OAuth**: escolha "Externo", preencha o nome do app (Zigui) e o e-mail de suporte.
3. Menu **APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth**:
   - Tipo de aplicativo: **Aplicativo da Web**
   - **Origens JavaScript autorizadas:** `http://localhost:5173` (e, depois, o endereço oficial do site, ex.: `https://app.zigui.com.br`)
4. Copie o **ID do cliente** (termina em `.apps.googleusercontent.com`). Ele é usado em dois lugares:
   - `backend/.env` → `GOOGLE_CLIENT_ID=...`
   - `frontend/.env` → `VITE_GOOGLE_CLIENT_ID=...`

> O ID do cliente não é secreto. Já o `JWT_SECRET` do backend **é** secreto e nunca deve ser compartilhado.

## 2. Banco de dados

Use **uma** das opções:

- **MongoDB Atlas (nuvem, recomendado):** crie um cluster gratuito em <https://www.mongodb.com/atlas>, crie um usuário de banco e copie a "connection string" para `MONGODB_URI` no `backend/.env`.
- **Local com Docker:** `cd backend && docker compose up -d`.

## 3. Rodar no computador

Em um terminal (servidor):

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
copy .env.example .env          # edite: MONGODB_URI, GOOGLE_CLIENT_ID, JWT_SECRET
python -m migrations up         # prepara o banco (só na primeira vez e após atualizações)
uvicorn app.main:app --reload
```

Em outro terminal (telas):

```bash
cd frontend
npm install
copy .env.example .env          # edite: VITE_GOOGLE_CLIENT_ID
npm run dev
```

Abra <http://localhost:5173>.

### Como testar

1. Abra <http://localhost:5173> **sem entrar**. Toque em "Mente acelerada" e deixe o Pulso Visual terminar (ou toque em Encerrar depois de 5s). Escolha um check-in. Na volta, o contador "ZIGUIs hoje" aumenta.
2. Toque em ✦ Surpreenda-me: abre uma situação sorteada. No Pulso, troque a cor nas bolinhas de baixo.
3. Toque em **Entrar** (topo) e entre com Google. O contador continua igual: os ZIGUIs feitos sem login foram para a sua conta.
4. Toque no cartão **Mapa de Padrões**: sem login, pede para entrar; logado no Free, mostra o aviso do Pro.
5. Testes automáticos do servidor: `cd backend` e `pytest` (precisa de um MongoDB de testes em `TEST_MONGODB_URI`).

**Onde ficam os dados:** sem login, no próprio aparelho (`localStorage`, funciona offline). Com login, primeiro no aparelho e depois enviados para a collection `zigui_sessions` (`POST /api/v1/zigui/sessions/sync`). Cada sessão tem um id gerado no aparelho, então reenviar não duplica. Para tornar alguém Pro (por enquanto manualmente): no MongoDB, `users` → `plan: "pro"`.

## 4. Instalar como aplicativo (PWA)

Com o Zigui publicado em um endereço **https**:
- **Android (Chrome):** menu ⋮ → "Instalar app".
- **iPhone (Safari):** botão Compartilhar → "Adicionar à Tela de Início".
- **Computador (Chrome/Edge):** ícone de instalação na barra de endereço.

## 5. Publicação (resumo)

O PWA (`frontend/dist`, gerado por `npm run build`) e a API devem ficar no **mesmo domínio**, com `/api` direcionado para o backend (ex.: `https://app.zigui.com.br` e `https://app.zigui.com.br/api`). Isso é necessário para o cookie de login funcionar. Em produção, use `SESSION_COOKIE_SECURE=true` e adicione o domínio nas "Origens JavaScript autorizadas" do Google.
