import type { OpeningHours, Settings } from "./types";

/** Fuso da loja (Teresina). Nunca usar o fuso do servidor/navegador. */
export const STORE_TIME_ZONE = "America/Fortaleza";

/** Padrão seguro p/ registros antigos do banco: terça a domingo, 18h–23h. */
export const DEFAULT_OPENING_HOURS: OpeningHours = {
  days: [0, 2, 3, 4, 5, 6],
  openTime: "18:00",
  closeTime: "23:00",
};

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTime(v: unknown): v is string {
  return typeof v === "string" && TIME_RE.test(v);
}

function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Aceita o que vier do banco/painel e devolve um OpeningHours válido.
 * Qualquer campo inválido/ausente cai no padrão terça a domingo 18h–23h.
 */
export function normalizeOpeningHours(raw: unknown): OpeningHours {
  if (typeof raw !== "object" || raw === null) return { ...DEFAULT_OPENING_HOURS };
  const b = raw as Partial<OpeningHours>;
  const days = Array.isArray(b.days)
    ? [...new Set(b.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))]
    : [];
  return {
    days: days.length > 0 ? days.sort((a, z) => a - z) : [...DEFAULT_OPENING_HOURS.days],
    openTime: isValidTime(b.openTime) ? b.openTime : DEFAULT_OPENING_HOURS.openTime,
    closeTime: isValidTime(b.closeTime) ? b.closeTime : DEFAULT_OPENING_HOURS.closeTime,
  };
}

const WEEKDAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/** Dia da semana (0=dom) e minutos do dia, no fuso da loja. */
function nowInStore(now: Date): { weekday: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: STORE_TIME_ZONE,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    weekday: WEEKDAY_INDEX[get("weekday")] ?? 0,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/** "18:00" → "18h"; "18:30" → "18h30"; "00:00" → "00h". */
export function formatTime(time: string): string {
  const [h, m] = time.split(":");
  return m === "00" ? `${h}h` : `${h}h${m}`;
}

export interface StoreStatus {
  open: boolean;
  /** Ex.: "Aberto agora · fecha às 23h" / "Fechado · abre às 18h". */
  label: string;
}

/**
 * Aberto/fechado a partir do horário estruturado, no fuso America/Fortaleza.
 * O cliente pode montar o carrinho fechado; quem bloqueia é o checkout/servidor.
 * closeTime <= openTime = fecha na madrugada seguinte (ex.: 18h–00h).
 */
export function storeStatus(
  settings: Pick<Settings, "openingHours"> | OpeningHours | null | undefined,
  now: Date = new Date(),
): StoreStatus {
  const raw =
    settings && typeof settings === "object" && "openingHours" in settings
      ? settings.openingHours
      : settings;
  const hours = normalizeOpeningHours(raw);
  const openMin = toMinutes(hours.openTime);
  const closeMin = toMinutes(hours.closeTime);
  const duration = closeMin > openMin ? closeMin - openMin : closeMin + 1440 - openMin;
  const { weekday, minutes } = nowInStore(now);

  // Intervalos de ontem (madrugada) até daqui a 7 dias, em minutos desde hoje 00:00.
  let nextStart: number | null = null;
  let nextWeekday = weekday;
  for (let offset = -1; offset <= 7; offset++) {
    const day = (((weekday + offset) % 7) + 7) % 7;
    if (!hours.days.includes(day)) continue;
    const start = offset * 1440 + openMin;
    const end = start + duration;
    if (minutes >= start && minutes < end) {
      return { open: true, label: `Aberto agora · fecha às ${formatTime(hours.closeTime)}` };
    }
    if (start > minutes && (nextStart === null || start < nextStart)) {
      nextStart = start;
      nextWeekday = day;
    }
  }

  const at = formatTime(hours.openTime);
  if (nextStart === null) return { open: false, label: "Fechado no momento" };
  const offset = Math.floor(nextStart / 1440);
  if (offset <= 0) return { open: false, label: `Fechado · abre às ${at}` };
  if (offset === 1) {
    return { open: false, label: `Fechado · abre amanhã (${WEEKDAY_NAMES[nextWeekday]}) às ${at}` };
  }
  return { open: false, label: `Fechado · abre ${WEEKDAY_NAMES[nextWeekday]} às ${at}` };
}
