# Operação PET Elétrica UFF no Mercado de Freelancing

Registro consolidado da estratégia comercial, regras de plataforma, decisões da reunião de equipe (**14/12/2026**) e próximos passos logísticos.

---

## 1. Modelo Operacional Acordado

A iniciativa funciona como frente prática de P&D e geração de receita/portfólio para membros interessados do PET Elétrica UFF:

- **Adesão voluntária por projeto (*opt-in*):** Ninguém é obrigado a entrar em todas as demandas. Cada projeto abre espaço para **2 a 3 pessoas** com disponibilidade real durante o prazo combinado (tipicamente 2 a 4 semanas).
- **Independência da coordenação:** A coordenação (Sass) está sobrecarregada e **não** atuará como suporte técnico de resgate. Qualquer escopo assumido precisa caber na capacidade autônoma do squad.
- **Janela de teste (férias):** As férias acadêmicas foram definidas como a melhor janela para rodar o piloto sem choque com provas e disciplinas.
- **Divisão financeira (referência em discussão):** Modelo base sugerido de **80% para o squad executor** (dividido entre quem trabalhou) e **20% para o caixa do PET**, descontando o custo da assinatura mensal da plataforma quando aplicável. Valores finais são fechados antes de iniciar o primeiro contrato pago.

---

## 2. Plataformas: 99Freelas vs. Workana

| Critério | 99Freelas | Workana |
| :--- | :--- | :--- |
| **Perfil das vagas** | 100% PT-BR; mais demandas de **eletrônica/IoT/PCB** e automações rápidas | Projetos **B2B maiores e mais bem pagos** (SaaS, integrações, sistemas completos) |
| **Barreira (Paywall)** | Plano gratuito obriga esperar **~24h** para enviar proposta (quando libera, já há 100+ propostas) | Planos pagos (ex.: *Beginner*) destravam envio rápido e mais conexões |
| **Velocidade / Dinâmica** | Semelhante a processo seletivo sem RH: **chegar primeiro importa muito**; clientes costumam responder rápido | Concorrência mais profissional (80–100+ propostas em web), processo mais estruturado |
| **Conta de Equipe / PJ** | Conta sempre vinculada a **Pessoa Física (CPF)**; uso de CNPJ/MEI é opcional para emissão de NF ao cliente | Conta pessoal/individual vinculada ao responsável; proíbe terceirização opaca ou repasse fora das regras |

### Regras Críticas das Plataformas
1. **Titularidade:** Não existe conta nativa de "organização/agência" para prestadores no 99Freelas nem no Workana. Um representante do grupo é o titular legal da conta (CPF, saques e responsabilidade).
2. **Transparência na proposta:** Apresentar-se na bio/proposta como *integrante/líder de equipe de Engenharia Elétrica da UFF (PET)* funciona bem para gerar autoridade, mantendo o titular como ponto focal responsável.
3. **Proibido burlar pagamento/contato antes da contratação:** Não enviar telefone, e-mail ou links externos antes do aceite formal na plataforma.

---

## 3. Estratégia de Nichos (Prós, Contras e Foco)

### A) Software, Automações e Integrações (Foco Principal do Piloto)
- **Por que priorizar:** Risco físico zero (não queima componente nem envolve segurança elétrica em campo), entrega acelerada com **IA agêntica** (Claude Code / agentes operando diretamente nos arquivos e testes) e ciclos curtos (5 a 15 dias).
- **Como fugir da concorrência predatória:** **Não disputar landing pages ou sites institucionais genéricos** (onde há 100+ propostas jogando preço a R$ 150). Atacar nichos técnicos onde menos gente entrega com qualidade:
  - Bots e atendimentos automatizados (**WhatsApp + APIs + IA/RAG**);
  - Automação de fluxos e raspagem (**Playwright, webhooks, Notion/CRM**);
  - Web apps com regra de negócio, dashboards e software ligado à engenharia/IoT.

### B) Instalações Elétricas / Projetos em CAD (Oportunidade Descoberta na Reunião)
- **Contexto:** Membros do grupo têm afinidade recente com a disciplina de Instalações Elétricas, minicurso de CAD e **dois integrantes possuem Técnico em Eletrotécnica / CRT** (habilitação que permite assinar projetos de baixa tensão dentro dos limites legais, caso o CRT esteja ativo).
- **Vantagem:** Nicho muito menos saturado que desenvolvimento web e alinhado à graduação.
- **Cuidado:** Filtrar vagas de engenharia civil/arquitetura que fogem ao escopo elétrico.

### C) Hardware, PCB e Impressão 3D (Entrada Cuidadosa)
- **Hardware / PCB:** Pouca concorrência (4–21 propostas), mas alto risco no 1º ciclo — o grupo ainda não tem histórico consolidado fabricando PCBs comerciais/industriais e há risco de queimar componentes ou esbarrar em normas (ANATEL / áreas classificadas). Só aceitar projetos simples de bancada/layout KiCad se houver squad experiente dedicado.
- **Impressão 3D:** Demandas puras de engenharia são raras (maioria é peça artística/cosplay), mas projetos multidisciplinares podem aproveitar a impressora 3D do laboratório quando o orçamento cobrir material, horas de máquina e frete.

### D) Dados / Excel / Power BI (Fora do Foco)
- Mercado saturado, margens baixas e pouco interesse prático do grupo.

---

## 4. Ata Resumida — Reunião PET (14/12/2026)

- **GasNow (balança IoT de GLP):** Descartado por unanimidade após análise do vídeo do v0 e dos riscos normativos/civis com gás inflamável e falta de histórico em PCB industrial.
- **Consenso de partida:** Começar devagar nas férias com **1 mês de plano básico** (Workana *Beginner* ou 99Freelas) focado em **Software/Automação**, mantendo **Instalações Elétricas** no radar.
- **Disponibilidade:**
  - Membros interessados em aprender e atuar nas férias com apoio de IA;
  - João sinalizou indisponibilidade imediata por estar focado em busca de estágio;
  - Coordenação (Sass) sem disponibilidade para suporte técnico direto.

---

## 5. Checklist de Próximos Passos

- [ ] **Encerrar GasNow:** Enviar resposta elegante ao Álvaro encerrando a negociação deste escopo (deixando porta aberta para futuras demandas de software/automação).
- [ ] **Alinhamento curto no grupo (48h):** Pedir que cada interessado selecione 1–2 vagas reais no Workana/99Freelas que toparia executar nas férias.
- [ ] **Escolher plataforma do teste:** Decidir entre **Workana Beginner** ou **99Freelas (1 mês)** e definir se a assinatura sai do caixa do PET ou rateio.
- [ ] **Ajustar o `pet-scrapper`:** Atualizar filtros/categorias para incluir **Instalações Elétricas** e corrigir a limpeza de vagas fechadas/expiradas.
- [ ] **Fechar o 1º projeto piloto:** Priorizar escopo curto, baixo risco e entrega exemplar para gerar **recorrência** e **indicação** (melhor canal fora das plataformas).

---

## 6. Templates Prontos

### Mensagem de Follow-up para o Grupo do PET
> Pessoal, valeu demais pela conversa! Resumindo o que alinhamos:
> 1. **GasNow:** descartado pelo risco de norma/segurança com GLP e complexidade de produto industrial.
> 2. **Foco do piloto (férias):** começar por um projeto simples de **Software/App ou Automação** (e deixar **Instalações Elétricas** no radar pro pessoal com experiência/CRT).
> 3. **Teste de plataforma:** testar **1 mês** de plano básico (Workana Beginner ou 99Freelas) para validar o funil.
>
> Para não esfriar: quem quiser entrar no teste piloto dessas férias, olha o Workana/99Freelas até amanhã à noite e manda aqui 1 ou 2 vagas que toparia fazer — aí fechamos qual plataforma assinar e começamos!

### Mensagem de Recusa Elegante (Ex.: GasNow)
> Olá, Álvaro! Tudo bem? Fiz a reunião com a equipe do PET aqui da UFF e analisamos com cuidado o vídeo e os requisitos do projeto. Por envolver operação em escala sob botijões de gás (P13/P45), segurança elétrica em ambiente com GLP e preparação para lote industrial, decidimos com responsabilidade que esse escopo vai além do que um grupo acadêmico deve assumir como produto final. Agradeço muito pela conversa e pela confiança — sucesso demais com a GasNow, e se um dia tiverem demandas de software/automação ou P&D de bancada, seguimos à disposição!
