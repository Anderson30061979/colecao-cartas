# Coleção de cartas

Aplicativo web para celular e computador: estoque da coleção, busca no catálogo, identificação por foto, valor estimado conforme o estado da carta e comparador de trocas e trocas possíveis entre amigos. Não usa API paga.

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
3. Em **Authentication > Users**, crie só o seu login, com e-mail e senha.
4. De volta ao **SQL Editor**, rode `supabase/members.sql`, `supabase/amigos.sql`, `supabase/cadastro.sql`, `supabase/apelido.sql` e `supabase/repetidas.sql`, nesta ordem. O resultado de `amigos.sql` mostra o seu e-mail como administrador: confira. Cada arquivo roda uma única vez.
5. Em **Authentication > Sign In / Providers**, ligue **Allow new users to sign up** e, no provedor **Email**, desligue **Confirm email**. O e-mail embutido do Supabase só entrega para a equipe do projeto, então a confirmação travaria o cadastro. Quem protege os dados é a aprovação.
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

## Consulta e idioma
- Na aba Coleção, a busca aceita nome, número, "132/128" e idioma, como "articuno inglês", e responde quantas cópias há em cada idioma.
- Português e inglês usam a mesma numeração e ficam na mesma carta, com quantidade separada por idioma. Ao abrir a carta, cada idioma tem o seu − e +, e "1 para inglês" passa uma cópia gravada no idioma errado.
- As cartas japonesas têm coleções e números próprios. Nos 30 anos, a coleção japonesa (M6a) vai até 103 e a ocidental até 128: a 132/128 é a 107/103 no Japão. O arquivo `japan30.js` liga as duas numerações.
- Na foto, o aplicativo lê o texto da carta e avisa se ele parecer estar em outro idioma.

## Listas
A aba Listas mostra o percentual de cada coleção iniciada e gera as listas de faltantes e de repetidas, por coleção, para enviar no WhatsApp, copiar ou baixar como planilha. Uma carta é repetida quando há mais de uma cópia no mesmo idioma: uma em português e uma em inglês não são repetidas. As listas não incluem valores nem observações. O percentual conta cartas diferentes, em qualquer idioma ou acabamento.

As promocionais dos produtos de 30 anos têm numeração própria (MEP 094 a 110) e aparecem como uma coleção à parte. As japonesas são outras cartas, com o número seguido de M-P: 101 a 127 (iniciais) e 131 e 132 (Pikachu ex). Também formam uma coleção à parte, que aparece na lista em qualquer idioma e abre no catálogo japonês. A lista fica em `japan30.js`; o catálogo gratuito não tem imagem delas.

## Amigos
- **Convidar:** na aba **Aprovar**, que só o administrador vê, envie o link. O responsável cria a própria senha e o pedido aparece na mesma aba quando você abre o aplicativo. Não há aviso automático.
- **Aprovar:** confirme com a pessoa que o pedido é dela, porque o e-mail não é verificado. "Aprovar" cria um estoque próprio e vazio. "É da minha casa" serve para um segundo login da família, que pode alterar as mesmas cartas. Sem aprovação, a conta não vê nem grava nada.
- **Senha esquecida:** não há recuperação por e-mail. No **SQL Editor**, troque os dois textos e rode: `update auth.users set encrypted_password = extensions.crypt('SENHA-NOVA', extensions.gen_salt('bf')) where email = 'E-MAIL';`. Depois, a pessoa troca a senha na aba Amigos.
- **Bloquear:** na mesma tela. A pessoa perde o acesso na hora, some para os amigos, e o estoque dela é mantido.
- **O que um amigo vê do outro:** o apelido, a cidade e o estado (se informados), as repetidas (com idioma, acabamento e estado) e quais das próprias repetidas faltam para o outro. Não vê valor da coleção, preços digitados, observações nem e-mail. Quem administra o projeto no Supabase consegue ver todos os dados por lá.
- **Apelido:** no primeiro acesso, a criança escolhe figura, Pokémon, qualidade e número. O banco só aceita as opções da lista, não repete apelido e não deixa mudar depois. As listas ficam em `nick_options`, no `apelido.sql`. Quem ainda não escolheu não aparece para os amigos.
- **Cidade:** é opcional, vem da lista do IBGE e pode ser mudada na aba Amigos. Não há campo para bairro, escola ou endereço. Os amigos aparecem do mais perto para o mais longe, pela distância em linha reta entre os centros das cidades. O arquivo `cidades.json` foi gerado do pacote [municipios-brasil](https://github.com/gusnips/municipios-brasil), licença MIT, com dados do IBGE.
- **Trocas possíveis:** pares de cartas que completam uma coleção já começada de cada lado, com diferença de até 25% nos dois mercados pelo preço internacional. Cada pessoa registra a troca no próprio aplicativo: concluir em um não altera o estoque do outro.

Se os amigos forem crianças, combine o acesso com os responsáveis e use o e-mail deles.

## Autorização dos pais
Se alguma carta da troca, de qualquer lado, valer mais de R$ 50, a tela avisa que a troca só pode ser feita com a autorização dos pais e pede essa confirmação ao concluir. Vale o maior preço conhecido da carta, já com o desconto pelo estado; carta sem preço também gera o aviso. É um alerta, não um bloqueio por senha. O limite fica em `PARENT_LIMIT`, no arquivo `value.js`.

## Limites
- O preço internacional não separa idioma nem estado. O desconto por estado é uma estimativa e fica em `value.js`.
- O preço no Brasil é digitado, porque não há fonte oficial gratuita. Quando existe, vale no lugar da estimativa.
- O Supabase gratuito pausa o projeto após uma semana sem uso. Para reativar, entre no painel do Supabase.
- Na foto, cartas japonesas são reconhecidas só por número e imagem. Escolher a coleção antes de fotografar melhora o acerto.
