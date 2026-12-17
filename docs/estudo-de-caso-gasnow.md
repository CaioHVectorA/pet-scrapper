# Estudo de Caso: GasNow (Balança IoT para Botijão de Gás)

Documentação do primeiro lead prospectado via `pet-scrapper` (99Freelas) em **02/12/2026**, incluindo levantamento de cliente, análise técnica do protótipo v0, avaliação regulatória e motivo do descarte.

---

## 1. Resumo do Lead e Contexto Comercial

- **Vaga de origem:** *Engenheiro eletrônico para protótipo IoT com ESP32 LoRa e HX711* (`99freelas.com.br`, publicada em 01/12/2026).
- **Proposta inicial enviada:** R$ 262,50 / 8 dias (enviada como chute exploratório em anúncio de orçamento aberto apenas para abrir conversa).
- **Empresa:** **GasNow Inteligência Digital Ltda** (`gasnow.com.br`) — CNPJ `64.486.034/0001-10` (aberta em 14/01/2026, sede em São Paulo/SP).
- **Fundador:** **Álvaro da Silva Lima Filho** (executivo sênior do RJ, ex-sócio-administrador da **SolarMarket**, SaaS B2B para integradores de energia solar).
- **Maturidade do negócio:**
  - SaaS de gestão para revendas de GLP já em produção em cliente real (Consigaz Zona Sul/SP);
  - Patente depositada no INPI (`BR 10 2026 001856-2`);
  - Programa de fidelização (*Gás Sempre*, ofertado a R$ 9,90/mês com balança IoT) marcado no site como *"Em breve"* — o hardware era o gargalo atual;
  - Histórico no 99Freelas indica que já havia contratado um protótipo anterior (jan–abr/2026) com o mesmo título e abriu em paralelo um projeto de Modelagem 3D/CAD para a carcaça da balança.

---

## 2. Diagnóstico Técnico do Protótipo v0

A partir do vídeo oficial no YouTube (`LAQUE5QuZHc`) e do vídeo do protótipo atual enviado pelo cliente após a reunião de **07/12/2026**:

- **Estrutura mecânica:** Plataforma comercial compacta em tubos de metalon pintado com tampa metálica xadrez removível (sem travamento), 4 pés reguláveis e **célula de carga *single-point* central**.
- **Eletrônica atual:** Placa devboard **LilyGO TTGO T-SIM7000G** (ESP32-WROVER + modem celular/GNSS SIM7000G) + **1× célula 18650** + **1× pack auxiliar azul** + sensor **DHT22/AM2302**.
- **Problemas observados na montagem v0:**
  - **Zero encapsulamento (IP00):** placa, baterias de lítio e sensores presos diretamente no chassi de aço pintado com **abraçadeiras plásticas e fita isolante**;
  - Fiação exposta e pontas desencapadas sob a plataforma;
  - Risco de curto-circuito contra a carcaça metálica e consumo elevado típico de devboards.

### Requisitos Levantados na Call (Evolução v0 → v1)
1. **Autonomia de ~1 ano** com bateria recarregável + circuito de recarga e alerta de bateria fraca (exige PCB *low-power*, *deep sleep*, LDO de baixo *quiescent*, corte por MOSFET da ponte de Wheatstone/HX711 e do modem).
2. **Conectividade (LoRa vs. NB-IoT / SIM7000G):** Reduzir custo recorrente de chip M2M usando LoRa em estabelecimentos com múltiplos botijões (um gateway local atende vários P45).
3. **Dois projetos mecânicos:** **P13** (~26–29 kg cheio) e **P45** (~80–87 kg cheio, exigindo célula de 100–200 kg, compensação térmica e mitigação de *creep* estático de longo prazo).
4. **Lote piloto:** Preparação para fabricar/importar **20 a 100 unidades** (PCBA na China + montagem final).

---

## 3. Avaliação Regulatória e de Segurança (GLP)

O gás liquefeito de petróleo (**GLP**) é **mais denso que o ar**: em caso de vazamento, o gás desce e se acumula rente ao piso — exatamente onde a balança fica instalada.

| Norma / Órgão | Aplicabilidade | Impacto no Projeto |
| :--- | :--- | :--- |
| **INMETRO — Metrologia Legal** (`Portaria nº 157/2022`) | **Dispensado** para monitoramento interno / telemetria | Não exige aprovação de modelo se não for usada para transação comercial/venda por peso. Se usada para contestar peso na entrega comercial, entra em zona cinzenta. |
| **ANATEL — Telecom / RF** | **Obrigatório** para comercialização | Todo transmissor RF (ESP32, LoRa, SIM7000G) vendido/distribuído precisa de homologação. Usar módulos pré-homologados reduz custo, mas o registro final é do fabricante (GasNow). |
| **Atmosferas Explosivas (`INMETRO Ex` / Portaria 115/2022 / `ABNT NBR IEC 60079` / `NBR 13523` / `NBR 15514`)** | **Crítico** em Centrais de GLP e comércios (P45) | Centrais de GLP exigem equipamentos certificados **Ex** (ex.: segurança intrínseca `Ex i` ou encapsulamento `Ex m` / `Ex d` por OCP acreditado). Equipamento eletrônico comum ou bateria exposta sob botijão gera **risco severo de ignição e responsabilidade civil/criminal**. |

---

## 4. Decisão Final e Lições Aprendidas

- **Decisão (14/12/2026):** **Projeto descartado.**
- **Motivos:**
  1. Ausência de experiência consolidada do grupo em desenvolvimento de PCB industrial para lote piloto (20–100 un.);
  2. Escopo inclui mecânica para P13/P45 e logística de produção fora do domínio do grupo;
  3. Alto risco de segurança e responsabilidade civil/normativa por operar eletrônica com bateria de lítio diretamente sob botijões de GLP em restaurantes e condomínios;
  4. Indisponibilidade da coordenação para acompanhar tecnicamente um desenvolvimento crítico de hardware.
- **Lições para futuras triagens no `pet-scrapper`:**
  - Propostas simples em anúncios abertos funcionam para abrir conversa com decisores reais;
  - Nunca assumir responsabilidade por produto final em **áreas classificadas / gases inflamáveis / certificação compulsória**;
  - Separar claramente **P&D de bancada** de **produto industrializado**.
