import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  type TextChannel,
} from "discord.js";
import { DISCORD_BOT_TOKEN, DISCORD_CHANNEL_ID } from "../config.ts";
import type { AppDatabase } from "../db/index.ts";
import { eventBus } from "../events.ts";
import type { JobRecord } from "../types.ts";

const PROFILE_LABELS: Record<string, string> = {
  fullstack: "Full-Stack & Mobile",
  ai_automation: "IA & Automação",
  iot_hardware: "Hardware, Embarcados & IoT",
  cad_3d: "Modelagem 3D & CAD",
  multi_squad: "Multi-Squad",
  none: "Geral",
};

const PLATFORM_LABELS: Record<string, string> = {
  "99freelas": "99Freelas",
  freelancer: "Freelancer.com",
  workana: "Workana",
  upwork: "Upwork",
};

function buildJobEmbed(job: JobRecord): EmbedBuilder {
  const isLocked = job.status === "locked_by_user";
  const isDiscarded = job.status === "discarded";

  const color = isDiscarded ? 0xef4444 : isLocked ? 0xf59e0b : 0x10b981;
  const platformLabel = PLATFORM_LABELS[job.platform] || job.platform;
  const profileLabel = PROFILE_LABELS[job.matched_profile] || job.matched_profile;
  const pricing = job.score_breakdown?.pricing;
  const budgetRange = pricing
    ? `Lance R$ ${pricing.recommendedBidBRL} (faixa R$ ${pricing.competitiveMinBRL}–${pricing.competitiveMaxBRL} • ${pricing.estimatedDays}d • Mercado ~R$ ${pricing.fairMarketBRL}, -${pricing.discountPct}%)`
    : job.estimated_min_brl && job.estimated_max_brl
      ? `R$ ${job.estimated_min_brl} – R$ ${job.estimated_max_brl} (${job.estimated_days || "?"}d)`
      : job.budget_text || "Aberto";

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`[${platformLabel}] ${job.title}`.slice(0, 250))
    .setURL(job.bid_url || job.url)
    .setDescription(
      [
        `**Diagnóstico:** ${job.technical_hook || "Match técnico validado"}`,
        "",
        `**Resumo da Vaga:**`,
        job.description.slice(0, 500) + (job.description.length > 500 ? "..." : ""),
        "",
        `**Proposta Sniper:**`,
        job.proposal_text
          ? `\`\`\`\n${job.proposal_text.slice(0, 900)}\n\`\`\``
          : "_Proposta em branco (sob demanda) — gere no painel quando houver interesse._",
      ]
        .join("\n")
        .slice(0, 4000),
    )
    .addFields(
      {
        name: "Score Sniper",
        value: `**${Math.round(job.rank_score)}/100** (Fit ${Math.round(job.fit_score * 100)}% • Disp ${Math.round(job.competition_score * 100)}% • Rec ${Math.round(job.recency_score * 100)}% • Paga ${Math.round(job.pay_score * 100)}%)`,
        inline: false,
      },
      { name: "Perfil", value: profileLabel, inline: true },
      {
        name: "Confiança",
        value: `${Math.round(job.confidence * 100)}%`,
        inline: true,
      },
      { name: "Estimativa", value: budgetRange, inline: true },
      {
        name: "Concorrência",
        value: `${job.proposals_count} prop. / ${job.interested_count} inter.${job.is_exclusive ? " (Exclusivo)" : ""}`,
        inline: true,
      },
      {
        name: "Status",
        value: isLocked
          ? `Assumida por ${job.locked_by || "Membro"}`
          : isDiscarded
            ? "Descartada"
            : "Disponível para envio",
        inline: true,
      },
    )
    .setFooter({ text: `ID #${job.id} • ${job.ai_mode === "gemini" ? "Gemini Flash" : "Triagem Local"}` })
    .setTimestamp(new Date(job.published_at_ms));

  return embed;
}

function buildActionRow(job: JobRecord): ActionRowBuilder<ButtonBuilder> {
  const disabled = job.status === "locked_by_user" || job.status === "discarded" || job.status === "sent";

  const claimBtn = new ButtonBuilder()
    .setCustomId(`claim:${job.id}`)
    .setLabel(
      job.status === "locked_by_user"
        ? `Assumida (${job.locked_by || "Membro"})`.slice(0, 80)
        : "Assumir & Copiar",
    )
    .setStyle(ButtonStyle.Success)
    .setDisabled(disabled);

  const discardBtn = new ButtonBuilder()
    .setCustomId(`discard:${job.id}`)
    .setLabel("Descartar")
    .setStyle(ButtonStyle.Danger)
    .setDisabled(disabled);

  const openBtn = new ButtonBuilder()
    .setLabel("Abrir Vaga")
    .setStyle(ButtonStyle.Link)
    .setURL(job.bid_url || job.url);

  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    claimBtn,
    discardBtn,
    openBtn,
  );
}

export class DiscordHubBot {
  private client: Client | null = null;
  private ready = false;
  private lastError: string | null = null;

  constructor(private db: AppDatabase) {}

  getStatus() {
    return {
      configured: Boolean(DISCORD_BOT_TOKEN && DISCORD_CHANNEL_ID),
      connected: this.ready,
      lastError: this.lastError,
    };
  }

  async start(): Promise<void> {
    if (!DISCORD_BOT_TOKEN || !DISCORD_CHANNEL_ID) {
      return;
    }

    const client = new Client({
      intents: [GatewayIntentBits.Guilds],
    });

    client.once(Events.ClientReady, () => {
      this.ready = true;
      this.lastError = null;
      console.log(`[Discord] Conectado como ${client.user?.tag}`);
    });

    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.isButton()) return;
      const [action, rawId] = interaction.customId.split(":");
      const jobId = Number(rawId);
      if (!jobId || (action !== "claim" && action !== "discard")) return;

      const userName =
        interaction.member && "displayName" in interaction.member
          ? String(interaction.member.displayName)
          : interaction.user.globalName || interaction.user.username;

      if (action === "claim") {
        const result = this.db.claimJob(jobId, userName);
        if (!result.ok || !result.job) {
          await interaction.reply({
            content: result.reason || "Não foi possível assumir esta vaga.",
            ephemeral: true,
          });
          return;
        }

        eventBus.emit("job_updated", result.job);
        eventBus.emit("stats_updated", this.db.getStats());

        await interaction.update({
          embeds: [buildJobEmbed(result.job)],
          components: [buildActionRow(result.job)],
        });

        await interaction.followUp({
          ephemeral: true,
          content: [
            `Vaga **#${result.job.id}** travada para **${userName}**.`,
            `Link direto: ${result.job.bid_url || result.job.url}`,
            "",
            "**Proposta pronta para copiar:**",
            "```",
            result.job.proposal_text || "(Sem proposta gerada)",
            "```",
          ].join("\n"),
        });
      } else if (action === "discard") {
        const updated = this.db.updateJobStatus(jobId, "discarded", {
          discardReason: `Descartada no Discord por ${userName}`,
          discardSource: "manual",
        });

        if (!updated) {
          await interaction.reply({
            content: "Vaga não encontrada.",
            ephemeral: true,
          });
          return;
        }

        eventBus.emit("job_updated", updated);
        eventBus.emit("stats_updated", this.db.getStats());

        await interaction.update({
          embeds: [buildJobEmbed(updated)],
          components: [buildActionRow(updated)],
        });
      }
    });

    try {
      this.client = client;
      await client.login(DISCORD_BOT_TOKEN);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.ready = false;
      console.warn(`[Discord] Falha ao iniciar bot: ${this.lastError}`);
    }
  }

  async publishApprovedJob(job: JobRecord): Promise<void> {
    if (!this.client || !this.ready || !DISCORD_CHANNEL_ID) return;

    try {
      const channel = await this.client.channels.fetch(DISCORD_CHANNEL_ID);
      if (!channel || !channel.isTextBased()) return;

      const textChannel = channel as TextChannel;
      const sent = await textChannel.send({
        embeds: [buildJobEmbed(job)],
        components: [buildActionRow(job)],
      });
      this.db.setDiscordMessageId(job.id, sent.id);
    } catch (err) {
      console.warn("[Discord] Erro ao publicar vaga:", err);
    }
  }

  async syncJobMessage(job: JobRecord): Promise<void> {
    if (
      !this.client ||
      !this.ready ||
      !DISCORD_CHANNEL_ID ||
      !job.discord_message_id
    ) {
      return;
    }

    try {
      const channel = await this.client.channels.fetch(DISCORD_CHANNEL_ID);
      if (!channel || !channel.isTextBased()) return;
      const textChannel = channel as TextChannel;
      const msg = await textChannel.messages.fetch(job.discord_message_id);
      await msg.edit({
        embeds: [buildJobEmbed(job)],
        components: [buildActionRow(job)],
      });
    } catch {
      // Ignore deleted message or missing permissions
    }
  }

  async stop(): Promise<void> {
    if (this.client) {
      await this.client.destroy();
      this.client = null;
      this.ready = false;
    }
  }
}
