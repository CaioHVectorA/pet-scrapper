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
4. Vagas fora das nossas 4 frentes técnicas (ex.: edição de vídeo social media, tráfego pago/anúncios, redação pura, contabilidade, direito, arquitetura pura sem modelagem 3D/produto).

CRITÉRIOS DE PONTUAÇÃO (fitScore e roiScore de 0.0 a 1.0):
- **Engenharia, Hardware/IoT, PCB e Modelagem 3D/CAD (PRIORIDADE MÁXIMA: fitScore 0.85–1.00):** Projetos de ESP32, Arduino, sensores, PCB, protótipos físicos, automação embarcada e CAD/impressão 3D trazem grande ganho de experiência técnica e motivação ao time.
- **Software, Apps, SaaS, Bots e IA genéricos "vibecodáveis" (fitScore 0.72–0.92):** Mesmo que complexos, aplicações web/mobile, dashboards, APIs, scrapers e agentes de IA gerais são muito bem-vindos (vibeCodable: true).
- **PENALIZAÇÃO FORTE (fitScore <= 0.35, isNicheProprietary: true):** Integrações muito específicas com ERPs/sistemas fechados obscuros (SAP ABAP, TOTVS/Protheus, legado Delphi/Cobol, sistemas proprietários sem API pública) ou sites genéricos WordPress/Elementor.
- **roiScore (0.0–1.0):** Avalie retorno financeiro vs esforço considerando aceleração por vibecoding e valor estratégico para o portfólio do coletivo.

PERFIS VÁLIDOS para matchedProfile:
- "fullstack": Web, mobile, APIs, SaaS, bancos de dados, scripts web.
- "ai_automation": LLMs, Gemini/OpenAI, RAG, chatbots WhatsApp/Discord/Telegram, scrapers, automação de processos/dados.
- "iot_hardware": ESP32, Arduino, sensores, LoRa/MQTT/BLE, firmware, PCB/esquemáticos para prototipagem.
- "cad_3d": Modelagem 3D (Fusion 360, SolidWorks, AutoCAD 2D/3D, Blender), cases/gabinetes técnicos, peças mecânicas, impressão 3D (STL/STEP) e renderização técnica.
- "multi_squad": Combina 2+ frentes (ex.: Hardware IoT + Case 3D + App/IA).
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

  return {
    discard: Boolean(parsed.discard),
    reason: String(parsed.reason || "Sem justificativa informada."),
    matchedProfile: parsed.discard ? "none" : matchedProfile,
    confidence: clamp(parsed.confidence, 0),
    fitScore: parsed.discard ? 0 : clamp(parsed.fitScore, Number(parsed.confidence ?? 0.5)),
    roiScore: parsed.discard ? 0 : clamp(parsed.roiScore, 0.6),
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
1. IDIOMA AUTOMÁTICO: Escreva "proposalText" e "clarifyingQuestions" no MESMO idioma da vaga (Português BR se a vaga estiver em português; Inglês técnico fluente se a vaga estiver em inglês, mantendo a voz em 1ª pessoa do plural: "We, the PET Elétrica UFF engineering R&D team...").
2. SEMPRE escrever em 1ª pessoa do plural ("Nós, da equipe do PET Elétrica UFF..." / "We, the PET Elétrica UFF team..."). NUNCA usar singular ("eu", "meu", "posso", "I", "my").
3. PROIBIDO abrir com "Olá, tudo bem?", "Hi there", "Me chamo..." ou elogios genéricos. Vá DIRETO ao diagnóstico técnico da solução nas 2 primeiras linhas, mostrando exatamente que entendemos a dor e qual arquitetura/ferramenta resolve.
4. Destaque em 1 frase natural como nossa equipe multidisciplinar de 6 pessoas trabalha em paralelo (ex.: software + IA, ou hardware + modelagem 3D + app) para entregar mais rápido com rigor técnico da Engenharia Elétrica UFF.
5. Tamanho ideal: 95 a 165 palavras, texto corrido limpo (sem títulos Markdown # ou **excessivos** que ficam feios na caixa de texto simples das plataformas).
6. Termine com 1 ou 2 perguntas técnicas cirúrgicas que estimulem o cliente a responder no chat.
7. NUNCA prometa ART, RRT, assinatura CREA, PE Stamp ou laudo normativo.
8. Estime orçamento justo de mercado em BRL (convertendo mentalmente se a vaga estiver em USD/EUR) e prazo realista em dias.`;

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
