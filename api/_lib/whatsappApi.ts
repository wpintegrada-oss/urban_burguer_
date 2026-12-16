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

/** Só os 4 últimos dígitos, para correlacionar entrega sem expor o número. */
export function phoneLast4(phone: string): string {
  const d = phone.replace(/\D/g, "");
  return d.length >= 4 ? `***${d.slice(-4)}` : "***";
}

/** Id de mensagem truncado/mascarado: correlaciona sem guardar o id inteiro. */
function maskMessageId(id: string): string {
  return id.length <= 12 ? "***" : `${id.slice(0, 6)}***${id.slice(-6)}`;
}

/**
 * Detalhe seguro do sucesso da Graph API para diagnóstico de entrega.
 * A Meta aceitar o envio (HTTP 2xx) não prova que a mensagem chegou ao
 * aparelho: o log guarda só HTTP, `messages[0].id` mascarado,
 * `message_status` e `contacts[].wa_id` nos 4 últimos dígitos — nunca
 * token, telefone completo, corpo inteiro ou texto da conversa. Os
 * eventos `statuses` do webhook (sent/delivered/read/failed) completam
 * o rastro no outro lado.
 */
async function graphSuccessDetail(res: Response): Promise<string> {
  try {
    const parsed: unknown = JSON.parse(await res.text());
    const root = parsed as {
      contacts?: { wa_id?: unknown }[];
      messages?: { id?: unknown; message_status?: unknown }[];
    } | null;
    const parts: string[] = [];
    const first = root?.messages?.[0];
    if (typeof first?.id === "string" && first.id) {
      parts.push(`id=${maskMessageId(first.id)}`);
    }
    if (typeof first?.message_status === "string" && first.message_status) {
      parts.push(`message_status=${first.message_status.slice(0, 40)}`);
    }
    const waId = root?.contacts?.[0]?.wa_id;
    if (typeof waId === "string" && waId) {
      parts.push(`wa_id=${phoneLast4(waId)}`);
    }
    return parts.length ? ` (${parts.join(", ")})` : "";
  } catch {
    return "";
  }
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
    // Sucesso também é logado (só metadados seguros): sem isso, "a Meta
    // aceitou mas o cliente não viu" fica sem rastro para diagnosticar.
    const detail = await graphSuccessDetail(res);
    console.info(
      `WhatsApp send aceito: HTTP ${res.status} para ${phoneLast4(to)}${detail}`,
    );
    return true;
  } catch (err) {
    console.error(
      `WhatsApp send erro de rede para ${maskPhone(to)}:`,
      err instanceof Error ? err.message : "erro desconhecido",
    );
    return false;
  }
}
