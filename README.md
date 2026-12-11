# Ação Games

Sistema da locadora de videogame Ação Games: controle das 16 TVs (PS5/PS4), consumo, clientes e, nas próximas fases, caixa, estoque, financeiro e app Android offline.

Domínio: **acaogames.jlsistemas.net.br**

## Estrutura

```
packages/core   Regras de cobrança e alertas (TypeScript puro, com testes). Usado pela API e pelo app.
apps/api        Servidor: Fastify + Drizzle + PostgreSQL + Socket.IO. Em produção também serve o site.
apps/web        Site: React + Vite + Tailwind.
```

## Regras de cobrança (packages/core/src/billing.ts)

- **Blocos de 30 min, sempre arredondando para cima.** Cada hora cheia usa o **preço da hora**. O resto até 30 min usa o **preço de 30 min**, e acima de 30 min vira mais uma hora.
  - 14:23 → 14:43 (20 min) = 30 min
  - 15:12 → 16:25 (73 min) = 1 hora + 30 min
- **Tolerância:** o gestor define um máximo (ex.: 5 min). Se o tempo passar de um bloco por até esse valor, o atendente **pode** aceitar não cobrar o bloco seguinte. Fica registrado no log.
- **Tempo definido:** alerta 2 min antes, alerta no fim e, a cada 15 min de extra, um alerta com **som diferente**. O extra só é cobrado se o atendente marcar "cobrar extra" no fechamento.
- **Pago agora / a receber:** na abertura (e ao aumentar o tempo) o atendente escolhe. O que foi pago antes é descontado no fechamento.
- **Adicionais:** valor fixo, ou por hora. No modo por hora, o resto até 30 min cobra a hora cheia por padrão, com a opção de cobrar proporcional (metade).
- **Cliente:** é opcional. Sem cliente fica "indefinido", com um apelido só para identificar, e sem histórico. Cliente marcado como criança exige nome, telefone e endereço do responsável legal.
- **Conta do cliente:** saldo positivo = crédito (haver), negativo = deve. A forma de pagamento "Conta do cliente" pendura o valor na conta.

Valores em dinheiro são guardados em **centavos** (inteiros).

## Desenvolvimento

```bash
npm install
npm run dev:api   # http://localhost:3333 (sem DATABASE_URL usa Postgres embutido em apps/api/.pglite)
npm run dev:web   # http://localhost:5173 (encaminha /api para a API)
npm test          # testes das regras de cobrança
```

Primeiro acesso: usuário `admin`, senha `admin123` (em desenvolvimento) ou o valor de `ADMIN_PASSWORD`.

Ao mudar o schema (`apps/api/src/db/schema.ts`): `npm run db:generate -w @acao/api`. As migrações rodam sozinhas ao iniciar.

## Deploy (Railway)

1. Novo projeto → **Deploy from GitHub repo** → este repositório (usa o `Dockerfile`).
2. Adicionar um banco **PostgreSQL** no mesmo projeto.
3. Variáveis do serviço:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `JWT_SECRET` = frase longa aleatória
   - `ADMIN_PASSWORD` = senha do primeiro gestor
4. Settings → Networking → **Custom Domain**: `acaogames.jlsistemas.net.br`, e criar no DNS o **CNAME** que o Railway indicar.

## Fases

- [x] **0. Base:** monorepo, banco, login, deploy
- [x] **1. Operação:** painel das TVs, sessões, cobrança, alertas, consumo, adicionais, fechamento, clientes, histórico
- [x] **2. Clientes e caixa:** pagamento de dívidas, extrato, abertura/fechamento de caixa, venda avulsa
- [x] **3. Estoque:** entradas por compra, fornecedores, inventário, custo médio
- [x] **4. Financeiro:** contas a pagar/receber, fluxo de caixa, resultado mensal
- [x] **5. App Android:** Capacitor, modo offline com sincronização, notificações nativas, atualização pelo site
- [x] **6. Métricas:** dashboard e relatórios

## App Android

O app é o mesmo site embutido num APK (Capacitor), falando com a API em `acaogames.jlsistemas.net.br`.

- **Offline:** painel, produtos, adicionais, jogos e clientes ficam guardados no aparelho. Liberar TV, lançar consumo/adicional,
  aumentar tempo, pagamentos, fechar conta e venda balcão funcionam sem internet: entram numa fila, o painel já mostra o
  resultado e, quando a conexão volta, tudo é enviado em ordem (com o horário real de cada operação) e apagado do aparelho.
  Se o servidor recusar algo (ex.: a TV foi fechada em outro aparelho), aparece uma faixa vermelha com a lista para conferir.
- **Alertas:** agendados no próprio Android (tocam com o app em segundo plano); o tempo extra usa o canal "Tempo extra" com sirene.
- **Atualização:** a cada push que mexe nas telas, o GitHub Actions (`.github/workflows/android.yml`) monta o APK e publica
  como release `app-v<número>`. O app consulta `/api/app/version` e mostra "Nova versão… toque para baixar".
  O link para instalar pela primeira vez é `https://acaogames.jlsistemas.net.br/app/download` (também no menu do site).

### Chave de assinatura (uma vez)

O APK precisa ser assinado sempre com a mesma chave, senão o Android não instala a atualização por cima.
A chave fica **fora do repositório**, em `Documents/acao-games-chave-android/` (faça backup dessa pasta).
Para o GitHub Actions usar a chave, cadastre os dois segredos:

```bash
cd ~/Documents/acao-games-chave-android
base64 -w0 acaogames.jks | gh secret set ANDROID_KEYSTORE_B64 -R thastro-git/acao-games
sed -n 's/^Senha: //p' LEIA-ME.txt | tr -d '\n' | gh secret set ANDROID_KEYSTORE_PASSWORD -R thastro-git/acao-games
gh workflow run android.yml -R thastro-git/acao-games
```

### Build local (opcional)

Precisa do Android Studio/SDK: `npm run build:mobile -w apps/web` e depois `npx cap open android` em `apps/web`.
