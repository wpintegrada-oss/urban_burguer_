import { useState, type FormEvent } from "react";
import type { Settings } from "@shared/types";
import { normalizeOpeningHours } from "@shared/hours";
import { Field, Toggle, inputCls } from "./kit";
import { ImageField } from "./ImageField";
import { useAdminActions } from "./useAdmin";

export function StoreTab({ pin, settings }: { pin: string; settings: Settings }) {
  const actions = useAdminActions(pin);
  // Registros antigos podem vir sem os campos novos: completa com o padrão
  // seguro (ter–dom 18h–23h) e a estrutura de entrega desligada.
  const [f, setF] = useState<Settings>(() => ({
    ...settings,
    openingHours: normalizeOpeningHours(settings.openingHours),
    deliveryFee: settings.deliveryFee ?? null,
    deliveryTime: settings.deliveryTime ?? "",
    deliveryArea: settings.deliveryArea ?? "",
    pickupEnabled: settings.pickupEnabled === true,
    storeAddress: settings.storeAddress ?? "",
  }));
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setF((s) => ({ ...s, [key]: value }));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    actions.saveSettings.mutate(f);
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5" data-testid="store-form">
      <section className="space-y-4 rounded-2xl border border-line bg-panel p-4">
        <h2 className="font-bold">Identidade</h2>
        <Field label="Nome da loja" id="sf-name">
          <input id="sf-name" required maxLength={40} value={f.name} data-testid="store-name"
            onChange={(e) => set("name", e.target.value)} className={inputCls} />
        </Field>
        <Field label="Selo acima do título (opcional)" id="sf-tagline" hint="Ex.: Hamburgueria Artesanal">
          <input id="sf-tagline" maxLength={60} value={f.tagline} data-testid="store-tagline"
            onChange={(e) => set("tagline", e.target.value)} className={inputCls} />
        </Field>
      </section>

      <section className="space-y-4 rounded-2xl border border-line bg-panel p-4">
        <h2 className="font-bold">Capa do site</h2>
        <ImageField label="Foto de fundo da capa" value={f.heroImage} onChange={(v) => set("heroImage", v)}
          pin={pin} testId="store-hero-image" />
        <Field label="Título" id="sf-title">
          <input id="sf-title" maxLength={80} value={f.heroTitle} data-testid="store-hero-title"
            onChange={(e) => set("heroTitle", e.target.value)} className={inputCls} />
        </Field>
        <Field label="Final do título (aparece em laranja)" id="sf-accent">
          <input id="sf-accent" maxLength={80} value={f.heroAccent} data-testid="store-hero-accent"
            onChange={(e) => set("heroAccent", e.target.value)} className={inputCls} />
        </Field>
        <Field label="Texto de apoio" id="sf-sub">
          <textarea id="sf-sub" rows={3} maxLength={240} value={f.heroSubtitle} data-testid="store-hero-subtitle"
            onChange={(e) => set("heroSubtitle", e.target.value)} className={`${inputCls} resize-none`} />
        </Field>
      </section>

      <section className="space-y-4 rounded-2xl border border-line bg-panel p-4">
        <h2 className="font-bold">WhatsApp da loja</h2>
        <Field label="Número que recebe os pedidos" id="sf-wa" hint="Com DDD. Ex.: (86) 99999-9999">
          <input id="sf-wa" required inputMode="tel" value={f.whatsappNumber} data-testid="store-whatsapp"
            onChange={(e) => set("whatsappNumber", e.target.value)} className={inputCls} />
        </Field>
        <Field label="Como mostrar o número no site (opcional)" id="sf-wad" hint="Se deixar vazio, o site monta sozinho.">
          <input id="sf-wad" maxLength={30} value={f.whatsappDisplay} data-testid="store-whatsapp-display"
            onChange={(e) => set("whatsappDisplay", e.target.value)} className={inputCls} />
        </Field>
      </section>

      <section className="space-y-4 rounded-2xl border border-line bg-panel p-4">
        <h2 className="font-bold">PIX</h2>
        <Field label="Chave PIX (ou código copia e cola)" id="sf-pix" hint="Aparece para o cliente que escolher PIX. Deixe vazio para não mostrar.">
          <input id="sf-pix" maxLength={300} value={f.pixKey} data-testid="store-pix-key"
            onChange={(e) => set("pixKey", e.target.value)} className={inputCls} />
        </Field>
        <ImageField label="QR code do PIX (opcional)" value={f.pixQr} onChange={(v) => set("pixQr", v)}
          pin={pin} testId="store-pix-qr" />
      </section>

      <section className="space-y-4 rounded-2xl border border-line bg-panel p-4">
        <h2 className="font-bold">Horário de funcionamento</h2>
        <Field label="Texto que aparece no rodapé do site" id="sf-hours" hint="Pode usar várias linhas. Ex.: terça a domingo, das 18h às 23h">
          <textarea id="sf-hours" rows={4} maxLength={400} value={f.hours} data-testid="store-hours"
            placeholder={"terça a domingo, das 18h às 23h"}
            onChange={(e) => set("hours", e.target.value)} className={`${inputCls} resize-none`} />
        </Field>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted">
            Dias de funcionamento (selo aberto/fechado e bloqueio de pedido)
          </p>
          <div className="flex flex-wrap gap-2">
            {[
              [1, "Seg"],
              [2, "Ter"],
              [3, "Qua"],
              [4, "Qui"],
              [5, "Sex"],
              [6, "Sáb"],
              [0, "Dom"],
            ].map(([day, label]) => {
              const on = f.openingHours.days.includes(day as number);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  data-testid={`store-day-${day}`}
                  onClick={() =>
                    set("openingHours", {
                      ...f.openingHours,
                      days: on
                        ? f.openingHours.days.filter((d) => d !== day)
                        : [...f.openingHours.days, day as number].sort((a, z) => a - z),
                    })
                  }
                  className={`rounded-full px-3.5 py-2 text-sm font-semibold transition ${
                    on ? "bg-brand text-white" : "bg-chip text-zinc-300 hover:bg-panel-hover"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Abre às" id="sf-open">
            <input id="sf-open" type="time" required value={f.openingHours.openTime} data-testid="store-open-time"
              onChange={(e) => set("openingHours", { ...f.openingHours, openTime: e.target.value })}
              className={inputCls} />
          </Field>
          <Field label="Fecha às" id="sf-close" hint="00:00 = meia-noite.">
            <input id="sf-close" type="time" required value={f.openingHours.closeTime} data-testid="store-close-time"
              onChange={(e) => set("openingHours", { ...f.openingHours, closeTime: e.target.value })}
              className={inputCls} />
          </Field>
        </div>
        <p className="text-xs text-muted">
          Fora desse horário o cliente monta o carrinho, mas não finaliza o pedido.
        </p>
      </section>

      <section className="space-y-4 rounded-2xl border border-line bg-panel p-4">
        <h2 className="font-bold">Entrega e retirada</h2>
        <p className="text-xs text-muted">
          Estrutura preparada e desligada: enquanto a taxa estiver vazia e a retirada
          desligada, nada disso aparece no site nem muda o total do pedido. Só preencha
          com os dados reais.
        </p>
        <Field label="Taxa de entrega (R$, opcional)" id="sf-delivery-fee" hint="Vazio = não cobrar nem mostrar taxa.">
          <input id="sf-delivery-fee" type="number" min={0} step="0.01" inputMode="decimal"
            value={f.deliveryFee ?? ""} data-testid="store-delivery-fee" placeholder="Ex.: 5,00"
            onChange={(e) => set("deliveryFee", e.target.value === "" ? null : Number(e.target.value))}
            className={inputCls} />
        </Field>
        <Field label="Tempo estimado (opcional)" id="sf-delivery-time" hint="Ex.: 40–60 min. Vazio = não mostrar.">
          <input id="sf-delivery-time" maxLength={80} value={f.deliveryTime} data-testid="store-delivery-time"
            onChange={(e) => set("deliveryTime", e.target.value)} className={inputCls} />
        </Field>
        <Field label="Área / bairros atendidos (opcional)" id="sf-delivery-area" hint="Vazio = não mostrar.">
          <textarea id="sf-delivery-area" rows={2} maxLength={300} value={f.deliveryArea}
            data-testid="store-delivery-area"
            onChange={(e) => set("deliveryArea", e.target.value)} className={`${inputCls} resize-none`} />
        </Field>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-semibold">Aceitar retirada no local</span>
          <Toggle checked={f.pickupEnabled} label="Aceitar retirada no local" testId="store-pickup"
            onChange={(v) => set("pickupEnabled", v)} />
        </div>
        <Field label="Endereço da loja (opcional)" id="sf-address" hint="Aparece no rodapé. Vazio = não mostrar.">
          <input id="sf-address" maxLength={200} value={f.storeAddress} data-testid="store-address"
            onChange={(e) => set("storeAddress", e.target.value)} className={inputCls} />
        </Field>
      </section>

      <section className="space-y-4 rounded-2xl border border-line bg-panel p-4">
        <h2 className="font-bold">Instagram</h2>
        <Field label="Usuário ou link do perfil (opcional)" id="sf-ig" hint="Ex.: urbanburguer ou instagram.com/urbanburguer">
          <input id="sf-ig" maxLength={120} value={f.instagram} data-testid="store-instagram"
            onChange={(e) => set("instagram", e.target.value)} className={inputCls} />
        </Field>
      </section>

      <button
        type="submit"
        disabled={actions.saveSettings.isPending}
        data-testid="store-save"
        className="glow w-full rounded-full bg-brand px-5 py-3.5 font-bold text-white hover:bg-brand-soft disabled:opacity-60"
      >
        {actions.saveSettings.isPending ? "Salvando…" : "Salvar dados da loja"}
      </button>
    </form>
  );
}
