/**
 * Envio de mensagens pela Meta Cloud API oficial do WhatsApp.
 *
 * Segredos só por variável de ambiente na Vercel (nunca no código/log):
 * - WHATSAPP_ACCESS_TOKEN      token de acesso da Meta
 * - WHATSAPP_PHONE_NUMBER_ID   id do número na WABA (não é o telefone)
 * - WHATSAPP_GRAPH_VERSION     opcional, ex.: "v21.0"
 *
 * Sem token/id configurados, o envio é ignorado com log seguro: o site e
 * os pedidos continuam funcionando e nenhuma mensagem é disparada.
 * Este módulo só responde dentro da janela de atendimento aberta pelo
 * cliente; não envia template nem marketing nesta fase.
 */

export function whatsappConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

/** Telefone mascarado para log: nunca logar o número completo. */
export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.length <= 4) return "***";
  return `${d.slice(0, 4)}***${d.slice(-2)}`;
}

/**
 * Detalhe seguro do erro da Graph API para diagnóstico nos logs.
 * Extrai só código/mensagem/subcode/fbtrace_id do JSON de erro da Meta,
 * truncado e sem token, telefone completo ou payload da conversa.
 */
async function graphErrorDetail(res: Response): Promise<string> {
  try {
    const parsed: unknown = JSON.parse(await res.text());
    const error = (parsed as { error?: Record<string, unknown> } | null)?.error;
    if (!error || typeof error !== "object") return "";
    const parts: string[] = [];
    if (typeof error.code === "number" || typeof error.code === "string") {
      parts.push(`code=${String(error.code).slice(0, 20)}`);
    }
    if (
      typeof error.error_subcode === "number" ||
      typeof error.error_subcode === "string"
    ) {
      parts.push(`subcode=${String(error.error_subcode).slice(0, 20)}`);
    }
    if (typeof error.message === "string" && error.message) {
      const safeMessage = error.message
        .replace(/\d{8,}/g, "***")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300);
      if (safeMessage) parts.push(`message="${safeMessage}"`);
    }
    if (typeof error.fbtrace_id === "string" && error.fbtrace_id) {
      parts.push(`fbtrace_id=${error.fbtrace_id.slice(0, 64)}`);
    }
    return parts.length ? ` (${parts.join(", ")})` : "";
  } catch {
    return "";
  }
}

export async function sendWhatsAppText(to: string, body: string): Promise<boolean> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) {
    console.warn(
      `WhatsApp não configurado (token/id ausentes); resposta não enviada para ${maskPhone(to)}.`,
    );
    return false;
  }

  const version = process.env.WHATSAPP_GRAPH_VERSION || "v21.0";
  try {
    const res = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: to.replace(/\D/g, ""),
          type: "text",
          text: { preview_url: true, body },
        }),
      },
    );
    if (!res.ok) {
      // Só o detalhe seguro do erro (código/mensagem/subcode/fbtrace_id);
      // nunca corpo inteiro, token, telefone completo ou payload.
      const detail = await graphErrorDetail(res);
      console.error(
        `WhatsApp send falhou: HTTP ${res.status} para ${maskPhone(to)}${detail}`,
      );
      return false;
    }
    return true;
  } catch (err) {
    console.error(
      `WhatsApp send erro de rede para ${maskPhone(to)}:`,
      err instanceof Error ? err.message : "erro desconhecido",
    );
    return false;
  }
}
