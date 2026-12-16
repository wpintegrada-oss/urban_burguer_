import { PAYMENT_METHODS } from "../../shared/menu";
import { round2, unitPriceOf, type MenuIndex } from "../../shared/pricing";
import type {
  CreateOrderInput,
  DeliveryType,
  Order,
  OrderLine,
  PaymentMethod,
  Settings,
} from "../../shared/types";
import { storeStatus } from "../../shared/hours";

type Result =
  | { ok: true; value: Omit<Order, "id" | "status" | "createdAt" | "updatedAt"> }
  | { ok: false; error: string };

const str = (v: unknown, max: number): string =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

/**
 * Valida o corpo do pedido e RECALCULA todos os preços (inclusive promoções)
 * a partir do cardápio ATIVO do servidor. Itens desativados são recusados.
 */
export function validateOrder(
  body: unknown,
  index: MenuIndex,
  settings?: Settings,
  now: Date = new Date(),
): Result {
  if (typeof body !== "object" || body === null) return { ok: false, error: "Corpo inválido" };
  const b = body as Partial<CreateOrderInput>;

  // Fora do horário o servidor recusa, mesmo se furarem a tela (fuso da loja).
  if (settings) {
    const status = storeStatus(settings, now);
    if (!status.open) {
      const next = status.label.replace(/^Fechado · /, "");
      return {
        ok: false,
        error: `Loja fechada no momento. ${next.charAt(0).toUpperCase()}${next.slice(1)}.`,
      };
    }
  }

  const name = str(b.customer?.name, 80);
  const phone = str(b.customer?.phone, 30);
  const digits = phone.replace(/\D/g, "");
  if (name.length < 2) return { ok: false, error: "Informe seu nome" };
  if (digits.length < 10 || digits.length > 13) return { ok: false, error: "Telefone inválido" };

  // Entrega/retirada: estrutura desligada por padrão. Retirada só vale se a
  // loja habilitar no painel; taxa só entra se houver valor configurado.
  const deliveryType: DeliveryType = b.deliveryType === "retirada" ? "retirada" : "entrega";
  if (deliveryType === "retirada" && !settings?.pickupEnabled) {
    return { ok: false, error: "Retirada no local não está disponível" };
  }

  const street = deliveryType === "retirada" ? "" : str(b.address?.street, 120);
  const number = deliveryType === "retirada" ? "" : str(b.address?.number, 20);
  const neighborhood = deliveryType === "retirada" ? "" : str(b.address?.neighborhood, 80);
  const complement = deliveryType === "retirada" ? "" : str(b.address?.complement, 120);
  if (deliveryType === "entrega" && (!street || !number || !neighborhood)) {
    return { ok: false, error: "Preencha rua, número e bairro" };
  }

  const method = b.payment?.method as PaymentMethod | undefined;
  if (!method || !PAYMENT_METHODS.some((p) => p.id === method)) {
    return { ok: false, error: "Forma de pagamento inválida" };
  }
  const changeFor = method === "dinheiro" ? str(b.payment?.changeFor, 40) : "";

  if (!Array.isArray(b.items) || b.items.length === 0 || b.items.length > 50) {
    return { ok: false, error: "Carrinho vazio ou grande demais" };
  }

  const lines: OrderLine[] = [];
  for (const raw of b.items) {
    const item = index.itemById[String(raw?.itemId)];
    if (!item) {
      return {
        ok: false,
        error: "Um item do seu carrinho não está mais disponível. Atualize a página e confira o carrinho.",
      };
    }
    const qty = Number(raw.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      return { ok: false, error: "Quantidade inválida" };
    }
    const addonIds = Array.isArray(raw.addonIds) ? [...new Set(raw.addonIds.map(String))] : [];
    const unit = unitPriceOf(index, item.id, addonIds);
    if (unit === null) {
      return { ok: false, error: `Um adicional de ${item.name} não está mais disponível. Atualize a página.` };
    }
    lines.push({
      itemId: item.id,
      name: item.name,
      qty,
      unitPrice: unit,
      addons: addonIds.map((id) => ({ id, name: index.addonById[id].name, price: index.addonById[id].price })),
      obs: str(raw.obs, 200),
      lineTotal: round2(unit * qty),
    });
  }

  const subtotal = round2(lines.reduce((s, l) => s + l.lineTotal, 0));
  const deliveryFee =
    deliveryType === "entrega" && settings?.deliveryFee != null
      ? round2(settings.deliveryFee)
      : 0;

  return {
    ok: true,
    value: {
      customer: { name, phone },
      address: { street, number, neighborhood, complement },
      payment: { method, changeFor },
      notes: str(b.notes, 300),
      items: lines,
      deliveryType,
      subtotal,
      deliveryFee,
      total: round2(subtotal + deliveryFee),
    },
  };
}
