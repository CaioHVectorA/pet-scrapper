import { GoogleGenAI, Type } from "@google/genai";
import { getGeminiApiKey, readSystemBio } from "../config.ts";
import type {
  GuardrailEvaluation,
  JobRecord,
  MatchedProfile,
  Stage1Result,
  Stage2Result,
} from "../types.ts";

const VALID_PROFILES = new Set<MatchedProfile>([
  "fullstack",
  "ai_automation",
  "iot_hardware",
  "cad_3d",
  "multi_squad",
  "none",
]);

const FALLBACK_MODEL = "gemini-3.5-flash-lite";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY não configurada");
  }
  return new GoogleGenAI({ apiKey });
}

async function generateJsonWithFallback<T>(params: {
  model: string;
  contents: string;
  systemInstruction: string;
  temperature: number;
  responseSchema: Record<string, unknown>;
}): Promise<T> {
  const ai = getClient();
  const candidates =
    params.model && params.model !== FALLBACK_MODEL
      ? [params.model, FALLBACK_MODEL]
      : [FALLBACK_MODEL];

  let lastError: unknown;

  for (const candidate of candidates) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await ai.models.generateContent({
          model: candidate,
          contents: params.contents,
          config: {
            systemInstruction: params.systemInstruction,
            temperature: params.temperature,
            responseMimeType: "application/json",
            responseSchema: params.responseSchema as never,
            abortSignal: AbortSignal.timeout(12_000),
          },
        });
        return JSON.parse(res.text || "{}") as T;
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const is429 = msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED");
        const isFallbackable =
          msg.includes("503") ||
          msg.includes("UNAVAILABLE") ||
          msg.includes("404") ||
          msg.includes("400") ||
          msg.includes("AbortError") ||
          msg.includes("timed out");

        if (isFallbackable && candidate !== FALLBACK_MODEL) {
          break; // Immediately fall back to gemini-3.5-flash-lite
        }
        if ((is429 || isFallbackable) && attempt < 2) {
          await sleep(1500 * attempt);
          continue;
        }
        break;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function buildJobContextBlock(job: JobRecord, evalResult: GuardrailEvaluation): string {
  return JSON.stringify(
    {
      platform: job.platform,
      title: job.title,
      category: job.category,
      level: job.level,
      tags: job.tags,
      budgetText: job.budget_text,
      ageMinutes: evalResult.ageMinutes,
      proposalsCount: job.proposals_count,
      interestedCount: job.interested_count,
      isExclusive: job.is_exclusive,
      clientRating: job.client_rating,
      clientReviews: job.client_reviews,
      deterministicSignals: {
        matchedHint: evalResult.matchedHint,
        detectedKeywords: evalResult.detectedKeywords,
        isObscureProprietary: evalResult.isObscureProprietary,
        competitionBand: evalResult.competitionBand,
        extractedBudgetBRL: evalResult.extractedBudgetBRL,
      },
      description: job.description.slice(0, 8000),
    },
    null,
    2,
  );
}

export async function runStage1WithGemini(
  job: JobRecord,
  evalResult: GuardrailEvaluation,
  model: string,
): Promise<Stage1Result> {
  const bio = readSystemBio();

  const systemInstruction = `Você é o Analista de Triagem Técnica e Compliance do coletivo descrito abaixo.
${bio}

SUA TAREFA NO ESTÁGIO 1:
Analisar a vaga recebida, decidir se devemos DESCARTAR (discard: true) ou APROVAR (discard: false) e atribuir subnotas precisas para nosso algoritmo de ranqueamento Sniper.

REGRAS CRÍTICAS PARA discard = true (TOLERÂNCIA ZERO):
1. Qualquer pedido que exija emissão de ART, RRT, TRT, laudos normativos (PGR, PCMSO, LTCAT, PPRA, NR-10, SPDA), aprovação em concessionária de energia (Enel, Light, Cemig etc.), assinatura de engenheiro registrado no CREA, projeto elétrico predial/industrial executivo, ou equivalente internacional (PE Stamp, licensed professional engineer sign-off, building permit drawings).
2. Qualquer pedido de trabalho acadêmico, TCC, prova, monografia, homework/assignment ou artigo universitário para terceiros.
3. Cheats/hacks de jogos, aimbot, wallhack, mod menu, bypass de anti-cheat ou invasão/phishing.
4. **3D fora do nosso escopo:** Animação 3D, motion graphics, VFX, rigging, escultura/personagens 3D, game art / jogos 3D (Unity/Unreal/Godot), ArchViz/maquetes arquitetônicas, render artístico/publicitário, OU engenharia mecânica pesada (análise estrutural FEA/ANSYS/CFD, usinagem CNC industrial, engrenagens/transmissões mecânicas complexas, hidráulica/pneumática pesada, fuselagens).
5. Vagas fora das nossas 4 frentes técnicas (ex.: edição de vídeo social media, tráfego pago/anúncios, redação pura, contabilidade, direito, arquitetura pura).
6. **SOMENTE PORTUGUÊS (PT-BR):** Qualquer vaga cujo título ou descrição esteja escrita em inglês, espanhol ou outro idioma diferente do Português (PT-BR) DEVE receber discard = true imediatamente (matchedProfile = "none").

CRITÉRIOS DE PONTUAÇÃO (fitScore, roiScore e estimatedBudgetBRL):
- **Engenharia Elétrica, Hardware/IoT, PCB e Multi-Squad (PRIORIDADE MÁXIMA: fitScore 0.85–1.00):** Projetos de ESP32, Arduino, sensores, PCB, protótipos físicos e sistemas integrados hardware+software trazem grande ganho de experiência e motivação ao time.
- **Software, Apps, SaaS, Bots e IA genéricos "vibecodáveis" (fitScore 0.75–0.92):** Mesmo que complexos, aplicações web/mobile, dashboards, APIs, scrapers e agentes de IA gerais são muito convenientes (vibeCodable: true).
- **Modelagem 3D APENAS para Impressão 3D & Gabinetes de Engenharia ("cad_3d", MENOR PRIORIDADE: fitScore 0.55–0.72):** Aceitar SOMENTE modelagem CAD funcional (Fusion 360/AutoCAD) voltada a impressão 3D (STL/STEP/3MF), cases de eletrônica ou suportes simples. Pontuar abaixo de Eng/Dev por termos menor expertise dedicada.
- **PENALIZAÇÃO FORTE (fitScore <= 0.35, isNicheProprietary: true):** Integrações muito específicas com ERPs/sistemas fechados obscuros (SAP ABAP, TOTVS/Protheus, legado Delphi/Cobol, sistemas proprietários sem API pública) ou sites genéricos WordPress/Elementor.
- **roiScore (0.0–1.0):** Avalie retorno financeiro vs esforço considerando aceleração por vibecoding e valor estratégico.
- **estimatedBudgetBRL (inteiro em Reais):** Se houver orçamento explícito, converta para BRL (ex.: 1 USD ≈ 5.8 BRL). Se estiver "Aberto", estime o valor justo realista de mercado em BRL para este projeto (ex.: 450, 1200, 3500) ou 0 se for impossível estimar.

PERFIS VÁLIDOS para matchedProfile:
- "fullstack": Web, mobile, APIs, SaaS, bancos de dados, scripts web.
- "ai_automation": LLMs, Gemini/OpenAI, RAG, chatbots WhatsApp/Discord/Telegram, scrapers, automação de processos/dados.
- "iot_hardware": ESP32, Arduino, sensores, LoRa/MQTT/BLE, firmware, PCB/esquemáticos para prototipagem.
- "cad_3d": Exclusivamente modelagem 3D para impressão 3D (STL/STEP/3MF), gabinetes/cases de engenharia e suportes funcionais simples.
- "multi_squad": Combina 2+ frentes (ex.: Hardware IoT + Case Impressão 3D + App/IA).
- "none": Quando discard = true.

Escreva "reason" em português claro e conciso (1 frase).`;

  const parsed = await generateJsonWithFallback<Partial<Stage1Result>>({
    model,
    contents: `Avalie esta oportunidade de freelance:\n${buildJobContextBlock(job, evalResult)}`,
    systemInstruction,
    temperature: 0.15,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        discard: { type: Type.BOOLEAN },
        reason: { type: Type.STRING },
        matchedProfile: {
          type: Type.STRING,
          enum: [
            "fullstack",
            "ai_automation",
            "iot_hardware",
            "cad_3d",
            "multi_squad",
            "none",
          ],
        },
        confidence: { type: Type.NUMBER },
        fitScore: { type: Type.NUMBER },
        roiScore: { type: Type.NUMBER },
        estimatedBudgetBRL: { type: Type.INTEGER },
        vibeCodable: { type: Type.BOOLEAN },
        isNicheProprietary: { type: Type.BOOLEAN },
      },
      required: [
        "discard",
        "reason",
        "matchedProfile",
        "confidence",
        "fitScore",
        "roiScore",
        "estimatedBudgetBRL",
        "vibeCodable",
        "isNicheProprietary",
      ],
    },
  });

  const matchedProfile = VALID_PROFILES.has(parsed.matchedProfile as MatchedProfile)
    ? (parsed.matchedProfile as MatchedProfile)
    : "none";

  const clamp = (n: unknown, def: number) =>
    Math.max(0, Math.min(1, Number(n ?? def) || 0));

  const rawEst = Number(parsed.estimatedBudgetBRL ?? 0);

  return {
    discard: Boolean(parsed.discard),
    reason: String(parsed.reason || "Sem justificativa informada."),
    matchedProfile: parsed.discard ? "none" : matchedProfile,
    confidence: clamp(parsed.confidence, 0),
    fitScore: parsed.discard ? 0 : clamp(parsed.fitScore, Number(parsed.confidence ?? 0.5)),
    roiScore: parsed.discard ? 0 : clamp(parsed.roiScore, 0.6),
    estimatedBudgetBRL: !parsed.discard && Number.isFinite(rawEst) && rawEst > 0 ? Math.round(rawEst) : null,
    vibeCodable: Boolean(parsed.vibeCodable),
    isNicheProprietary: Boolean(parsed.isNicheProprietary),
  };
}

export async function runStage2WithGemini(
  job: JobRecord,
  evalResult: GuardrailEvaluation,
  stage1: Stage1Result,
  model: string,
): Promise<Stage2Result> {
  const bio = readSystemBio();

  const systemInstruction = `Você é o Copywriter Sniper e Arquiteto de Soluções do coletivo abaixo.
${bio}

SUA TAREFA NO ESTÁGIO 2:
Escrever uma proposta comercial técnica irresistível (Sniper) pronta para ser colada no campo de orçamento do cliente.

REGRAS ESTRITAS DA PROPOSTA (proposalText):
1. SOMENTE PORTUGUÊS (PT-BR): Escreva "proposalText", "technicalHook" e "clarifyingQuestions" EXCLUSIVAMENTE em Português Brasileiro (PT-BR), mesmo que a vaga contenha termos técnicos em inglês (API, ESP32, React, STL etc.).
2. ZERO INVENÇÃO DE ESCOPO (CRÍTICO): Cite SOMENTE tecnologias, sensores, módulos e entregáveis que estejam EXPLICITAMENTE escritos no título ou na descrição da vaga. NUNCA deduza, presuma ou acrescente componentes implícitos (por exemplo: não escreva "célula de carga", "gabinete 3D", "dashboard" ou "LoRa" se o cliente não citou isso no texto).
3. CONCISÃO MÁXIMA (55 a 95 palavras, no máximo 3 frases curtas + assinatura): Texto corrido limpo, humano e direto, sem prolixidade, sem Markdown (# ou **) e sem abrir com "Olá, tudo bem?" ou elogios genéricos.
4. ESTRUTURA OBRIGATÓRIA DE "proposalText":
   - Frase 1: Comece exatamente com "Nós, da equipe do PET Elétrica UFF, ..." explicando de forma objetiva como vamos estruturar o projeto com o que foi pedido.
   - Frase 2: Destaque em 1 frase curta que nosso grupo envolve 6 pesquisadores e desenvolvedores atuando em paralelo nas frentes reais da vaga para acelerar o projeto e a entrega.
   - Frase 3 + Assinatura fixa: Feche de forma natural convidando para conversar (ex.: "Gostaria de conversar mais para alinhar questões do projeto.") e termine EXATAMENTE com: "Atenciosamente, Caio Henrique Oliveira Batista, líder da organização."
5. SEM INTERROGATÓRIO NO TEXTO DA PROPOSTA: Não coloque perguntas técnicas na proposta enviada ("proposalText"). Coloque 1 ou 2 dúvidas rápidas APENAS no array "clarifyingQuestions" para uso interno depois no chat.
6. NUNCA prometa ART, RRT, assinatura CREA, PE Stamp ou laudo normativo.
7. Estime "estimatedMinBRL" e "estimatedMaxBRL" como o preço justo de mercado em BRL para este escopo (nosso sistema calculará automaticamente o ajuste competitivo conforme a concorrência da vaga) e "estimatedDays" realista.

EXEMPLO DE REFERÊNCIA (SIGA ESTE TOM E TAMANHO):
"Nós, da equipe do PET Elétrica UFF, estruturaremos este protótipo IoT para monitoramento de botijões de gás integrando o ESP32, módulos LoRa para comunicação de longo alcance e o conversor HX711 para leitura precisa, garantindo estabilidade e baixo consumo energético. Como nosso grupo envolve 6 pesquisadores e desenvolvedores atuando em paralelo, conseguimos acelerar o projeto elétrico, construção do circuito e firmware dedicado. Gostaria de conversar mais para alinhar questões do projeto. Atenciosamente, Caio Henrique Oliveira Batista, líder da organização."`;

  const parsed = await generateJsonWithFallback<Partial<Stage2Result>>({
    model,
    contents: `Perfil classificado no Estágio 1: ${stage1.matchedProfile} (confiança ${stage1.confidence}, motivo: ${stage1.reason}).\n\nDados completos da vaga:\n${buildJobContextBlock(job, evalResult)}`,
    systemInstruction,
    temperature: 0.45,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        proposalText: { type: Type.STRING },
        estimatedMinBRL: { type: Type.INTEGER },
        estimatedMaxBRL: { type: Type.INTEGER },
        estimatedDays: { type: Type.INTEGER },
        suggestedSquad: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        technicalHook: { type: Type.STRING },
        clarifyingQuestions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: [
        "proposalText",
        "estimatedMinBRL",
        "estimatedMaxBRL",
        "estimatedDays",
        "suggestedSquad",
        "technicalHook",
        "clarifyingQuestions",
      ],
    },
  });

  const minBRL = Math.max(100, Math.round(Number(parsed.estimatedMinBRL || 500)));
  const maxBRL = Math.max(minBRL, Math.round(Number(parsed.estimatedMaxBRL || minBRL + 300)));

  return {
    proposalText: String(parsed.proposalText || "").trim(),
    estimatedMinBRL: minBRL,
    estimatedMaxBRL: maxBRL,
    estimatedDays: Math.max(1, Math.round(Number(parsed.estimatedDays || 5))),
    suggestedSquad: Array.isArray(parsed.suggestedSquad)
      ? parsed.suggestedSquad.map(String).slice(0, 4)
      : ["Squad PET Elétrica UFF"],
    technicalHook: String(parsed.technicalHook || stage1.reason).trim(),
    clarifyingQuestions: Array.isArray(parsed.clarifyingQuestions)
      ? parsed.clarifyingQuestions.map(String).slice(0, 3)
      : [],
  };
}
