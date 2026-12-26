# Coleção de cartas

Aplicativo web para celular e computador: estoque da coleção, busca no catálogo, identificação por foto valor estimado conforme o estado da carta e comparador de trocas. Não usa API paga.

| O quê | De onde vem |
|---|---|
| Cartas, imagens e preços em euro e dólar | [TCGdex](https://tcgdex.dev), gratuita e sem chave |
| Câmbio | Banco Central do Brasil, séries 1 (dólar) e 21619 (euro) |
| Estoque e login | Supabase, plano gratuito |
| Leitura da foto | Tesseract.js, dentro do próprio aparelho; a foto não é enviada |

## Publicar

### 1. Banco de dados (Supabase)
1. Crie uma conta em https://supabase.com e um projeto novo. Escolha a região de São Paulo.
2. Em **SQL Editor**, cole e rode o conteúdo de `supabase/schema.sql` e, depois, o de `supabase/etapa3.sql`.
3. Em **Authentication**, nas opções de login, desative a criação de contas por novos usuários.
4. Em **Authentication > Users**, crie um login para cada pessoa, com e-mail e senha.
5. De volta ao **SQL Editor**, rode `supabase/members.sql`. O resultado lista quem foi liberado: confira.
6. Nas configurações do projeto, em **API Keys**, copie o endereço do projeto e a chave **publishable** para `config.js`. Nunca use a chave **secret** nem a **service_role**.

### 2. Site (GitHub Pages)
1. Crie um repositório no GitHub e envie estes arquivos. No plano gratuito, o GitHub Pages exige repositório público. O código fica visível, mas o estoque não: ele está no Supabase, protegido por login.
2. Em **Settings > Pages**, publique a partir da branch `main`, pasta raiz.
3. Abra o endereço no celular e use **Adicionar à tela inicial**.

Não coloque e-mails, senhas nem listas de cartas no repositório.

## Rodar no computador
Na pasta do projeto: `python -m http.server 8000`, e abra http://localhost:8000. Com `config.js` vazio, o aplicativo abre em modo de teste e grava só no navegador.

## Como o valor é calculado
- Cada carta é avaliada em dois mercados, Europa (Cardmarket) e EUA (TCGplayer), convertidos pelo câmbio do Banco Central e reduzidos conforme o estado.
- Os mercados nunca são misturados: a troca compara Europa com Europa e EUA com EUA. Se só um deles tem preço, ele vale nos dois, com aviso.
- O preço no Brasil, quando digitado, substitui os dois.
- Na troca, as sugestões do estoque são cartas com diferença de até 25% nos dois mercados: primeiro as marcadas para troca, depois as repetidas e, por último, as de cópia única. As combinações somam duas ou três cartas, com diferença de até 10%, e só usam sobras ou cartas marcadas.
- Uma vez por dia de uso, o valor total e o preço de cada carta são gravados, com o câmbio usado.

## Listas
A aba Listas mostra o percentual de cada coleção iniciada e gera as listas de faltantes e de repetidas, por coleção, para enviar no WhatsApp, copiar ou baixar como planilha. As listas não incluem valores nem observações. O percentual conta cartas diferentes, em qualquer idioma ou acabamento.

As promocionais dos produtos de 30 anos têm numeração própria (MEP 094 a 110) e aparecem como uma coleção à parte.

## Autorização dos pais
Se alguma carta da troca, de qualquer lado, valer mais de R$ 50, a tela avisa que a troca só pode ser feita com a autorização dos pais e pede essa confirmação ao concluir. Vale o maior preço conhecido da carta, já com o desconto pelo estado; carta sem preço também gera o aviso. É um alerta, não um bloqueio por senha. O limite fica em `PARENT_LIMIT`, no arquivo `value.js`.

## Limites
- O preço internacional não separa idioma nem estado. O desconto por estado é uma estimativa e fica em `value.js`.
- O preço no Brasil é digitado, porque não há fonte oficial gratuita. Quando existe, vale no lugar da estimativa.
- O Supabase gratuito pausa o projeto após uma semana sem uso. Para reativar, entre no painel do Supabase.
- Na foto, cartas japonesas são reconhecidas só por número e imagem. Escolher a coleção antes de fotografar melhora o acerto.
