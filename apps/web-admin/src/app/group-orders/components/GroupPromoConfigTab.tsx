"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AxiosError } from "axios";
import { CheckCircle2, Clock, CupSoda, Info, Plus, RefreshCw, Save, Search, ShieldCheck, Trash2, Users, X, Zap } from "lucide-react";
import { Button, Card, CardContent, Description, Label, Switch, Text } from "@heroui/react";

import { useAppDialog } from "@/components/common/app-dialog-provider";
import { adminInputClass, adminLabelClass } from "@/lib/admin-form-classes";
import { fetchAdminCategories } from "@/services/admin/categories-api";
import {
  fetchGroupOrderConfig,
  updateGroupOrderConfig,
  type GroupDiscountTier,
  type GroupHostRewardConfig,
  type GroupPromoPolicy,
} from "@/services/admin/group-order-api";
import { adminKeys } from "@/services/admin/keys";
import { fetchAdminProducts } from "@/services/admin/products-api";
import { fmtVnd, useGroupPromoText, type GroupPromoT } from "./group-promo-i18n";

type TierDraft = GroupDiscountTier & { _key: string };

let draftSeq = 0;

function stripDraftKey(draft: TierDraft): GroupDiscountTier {
  const tier: GroupDiscountTier & { _key?: string } = { ...draft };
  delete tier._key;
  return tier;
}
const nextKey = () => `draft-${++draftSeq}`;

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function toInt(v: string): number {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
}

function toNum(v: string): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function apiError(e: unknown): { code?: string; message?: string } {
  const d = (e as AxiosError<{ code?: string; message?: string | string[] }>).response?.data;
  if (!d || typeof d !== "object") return { message: (e as Error)?.message };
  return { code: d.code, message: Array.isArray(d.message) ? d.message.join(", ") : d.message };
}

function NumField({
  label,
  value,
  onChange,
  vnd,
  min = 0,
  step = 1,
  decimal,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  vnd?: boolean;
  min?: number;
  step?: number;
  decimal?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label className={adminLabelClass}>{label}</Label>
      <input
        type="number"
        inputMode={decimal ? "decimal" : "numeric"}
        className={`${adminInputClass} w-full tabular-nums`}
        value={value}
        min={min}
        step={step}
        onChange={(e) => onChange(decimal ? toNum(e.target.value) : toInt(e.target.value))}
      />
      {vnd && value > 0 && <span className="text-[11px] tabular-nums text-foreground/45">{fmtVnd(value)}</span>}
    </div>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string | null) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label className={adminLabelClass}>{label}</Label>
      <input
        type="datetime-local"
        className={`${adminInputClass} w-full`}
        value={toLocalInput(value)}
        onChange={(e) => onChange(fromLocalInput(e.target.value))}
      />
    </div>
  );
}

function Section({ icon, eyebrow, title, desc, action, children }: {
  icon: ReactNode;
  eyebrow: string;
  title: string;
  desc?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="rounded-3xl border border-black/6 bg-white shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)]">
      <CardContent className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-foreground/45">{eyebrow}</p>
            <div className="mt-1 flex items-center gap-2">
              {icon}
              <h2 className="text-lg font-semibold text-foreground">{title}</h2>
            </div>
            {desc && <p className="mt-1 max-w-2xl text-xs text-foreground/55">{desc}</p>}
          </div>
          {action}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

function ToggleRow({ title, desc, value, onChange }: { title: string; desc?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#f9fafb] px-4 py-3 ring-1 ring-black/6">
      <div className="min-w-0">
        <Text className="text-sm font-semibold">{title}</Text>
        {desc && <Description className="text-xs">{desc}</Description>}
      </div>
      <Switch isSelected={value} onChange={onChange} aria-label={title}>
        <Switch.Control><Switch.Thumb /></Switch.Control>
      </Switch>
    </div>
  );
}

function tierValueLabel(t: Pick<GroupDiscountTier, "discountType" | "discountValue">) {
  return t.discountType === "percent" ? `-${t.discountValue}%` : `-${fmtVnd(t.discountValue)}`;
}

function TierEditor({
  tier,
  t,
  onChange,
  onRemove,
}: {
  tier: TierDraft;
  t: GroupPromoT;
  onChange: (patch: Partial<GroupDiscountTier>) => void;
  onRemove: () => void;
}) {
  return (
    <div className={`space-y-4 rounded-2xl border p-4 ${tier.isEnabled ? "border-black/6 bg-white" : "border-dashed border-black/10 bg-[#f9fafb] opacity-80"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-[#1a3c34]/8 px-3 py-1 text-[13px] font-semibold tabular-nums text-[#1a3c34]">
            {tierValueLabel(tier)}
          </span>
          <Switch isSelected={tier.isEnabled} onChange={(v) => onChange({ isEnabled: v })} aria-label={t("tier_enabled")}>
            <Switch.Control><Switch.Thumb /></Switch.Control>
            <span className="ml-2 text-xs text-foreground/60">{t("tier_enabled")}</span>
          </Switch>
        </div>
        <button
          type="button"
          aria-label={t("remove")}
          className="flex size-9 items-center justify-center rounded-full text-red-500 hover:bg-red-50"
          onClick={onRemove}
        >
          <Trash2 className="size-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label className={adminLabelClass}>{t("tier_label")}</Label>
          <input
            className={`${adminInputClass} w-full`}
            value={tier.label ?? ""}
            maxLength={80}
            placeholder={t("tier_label_ph")}
            onChange={(e) => onChange({ label: e.target.value || null })}
          />
        </div>
        <NumField label={t("tier_min_people")} value={tier.minParticipants} min={2} onChange={(n) => onChange({ minParticipants: n })} />
        <NumField label={t("tier_min_subtotal")} value={tier.minSubtotal} step={10000} vnd onChange={(n) => onChange({ minSubtotal: n })} />

        <div className="flex min-w-0 flex-col gap-1.5">
          <Label className={adminLabelClass}>{t("tier_type")}</Label>
          <div className="flex gap-2">
            {(["percent", "fixed"] as const).map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={tier.discountType === type}
                onClick={() => onChange({ discountType: type })}
                className={`h-11 flex-1 rounded-full px-4 text-[13px] font-semibold transition ${tier.discountType === type
                  ? "bg-[#1a3c34] text-white"
                  : "bg-[#ededed] text-foreground hover:bg-[#e4e4e4]"
                  }`}
              >
                {t(type === "percent" ? "type_percent" : "type_fixed")}
              </button>
            ))}
          </div>
        </div>
        {tier.discountType === "percent" ? (
          <NumField label={t("tier_value_percent")} value={tier.discountValue} step={0.5} decimal onChange={(n) => onChange({ discountValue: n })} />
        ) : (
          <NumField label={t("tier_value_fixed")} value={tier.discountValue} step={1000} vnd onChange={(n) => onChange({ discountValue: n })} />
        )}
        <NumField label={t("tier_cap")} value={tier.maxDiscountAmount} step={1000} vnd onChange={(n) => onChange({ maxDiscountAmount: n })} />

        <DateField label={t("starts_at")} value={tier.startsAt} onChange={(v) => onChange({ startsAt: v })} />
        <DateField label={t("ends_at")} value={tier.endsAt} onChange={(v) => onChange({ endsAt: v })} />
      </div>
    </div>
  );
}

function EligibleDrinkPicker({
  t,
  locale,
  productIds,
  categoryIds,
  onChange,
}: {
  t: GroupPromoT;
  locale: string;
  productIds: string[];
  categoryIds: string[];
  onChange: (patch: Pick<Partial<GroupHostRewardConfig>, "eligibleProductIds" | "eligibleCategoryIds">) => void;
}) {
  const [q, setQ] = useState("");
  const categories = useQuery({ queryKey: adminKeys.categories, queryFn: fetchAdminCategories });
  const products = useQuery({ queryKey: adminKeys.products(), queryFn: () => fetchAdminProducts() });

  const nameOf = (x: { name: string; nameTranslation?: Record<string, string> }) =>
    (locale !== "vi" && x.nameTranslation?.[locale]) || x.name;

  const productById = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p])), [products.data]);
  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    return (products.data ?? [])
      .filter((p) => !productIds.includes(p.id) && nameOf(p).toLowerCase().includes(needle))
      .slice(0, 20);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, products.data, productIds, locale]);

  const toggleCategory = (id: string) =>
    onChange({
      eligibleCategoryIds: categoryIds.includes(id) ? categoryIds.filter((x) => x !== id) : [...categoryIds, id],
    });

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className={adminLabelClass}>
          {t("reward_categories")} <span className="font-normal text-foreground/45">· {t("reward_selected", { n: categoryIds.length })}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          {(categories.data ?? []).map((c) => {
            const active = categoryIds.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleCategory(c.id)}
                className={`min-h-9 rounded-full px-4 py-2 text-xs font-semibold transition ${active ? "bg-[#1a3c34] text-white" : "bg-[#ededed] text-foreground hover:bg-[#e4e4e4]"}`}
              >
                {nameOf(c)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <p className={adminLabelClass}>
          {t("reward_products")} <span className="font-normal text-foreground/45">· {t("reward_selected", { n: productIds.length })}</span>
        </p>
        {productIds.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {productIds.map((id) => {
              const p = productById.get(id);
              return (
                <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-[#1a3c34]/8 py-1 pl-3 pr-1 text-xs font-semibold text-[#1a3c34]">
                  {p ? nameOf(p) : id.slice(0, 8)}
                  {p && <span className="font-normal tabular-nums text-[#1a3c34]/60">{fmtVnd(Number(p.price))}</span>}
                  <button
                    type="button"
                    aria-label={t("remove")}
                    onClick={() => onChange({ eligibleProductIds: productIds.filter((x) => x !== id) })}
                    className="flex size-6 items-center justify-center rounded-full hover:bg-[#1a3c34]/10"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-foreground/40" />
          <input
            className={`${adminInputClass} w-full pl-9`}
            placeholder={t("reward_search_products")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {matches.length > 0 && (
          <ul className="max-h-60 divide-y divide-black/6 overflow-y-auto rounded-2xl border border-black/6">
            {matches.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange({ eligibleProductIds: [...productIds, p.id] });
                    setQ("");
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-[#f7f7f7]"
                >
                  <span className="min-w-0 truncate">{nameOf(p)}</span>
                  <span className="shrink-0 text-xs tabular-nums text-foreground/50">{fmtVnd(Number(p.price))}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function GroupPromoConfigTab() {
  const { t, locale, errorText } = useGroupPromoText();
  const { confirm } = useAppDialog();
  const qc = useQueryClient();
  const cfgQuery = useQuery({ queryKey: adminKeys.groupOrderConfig, queryFn: fetchGroupOrderConfig });
  const cfg = cfgQuery.data;

  const [isEnabled, setIsEnabled] = useState(true);
  const [expiryMinutes, setExpiryMinutes] = useState(120);
  const [limitParticipants, setLimitParticipants] = useState(0);
  const [tiers, setTiers] = useState<TierDraft[]>([]);
  const [reward, setReward] = useState<GroupHostRewardConfig | null>(null);
  const [policy, setPolicy] = useState<GroupPromoPolicy | null>(null);

  useEffect(() => {
    if (!cfg) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setIsEnabled(cfg.isEnabled);
    setExpiryMinutes(cfg.expiryMinutes ?? 120);
    setLimitParticipants(cfg.limitParticipants ?? 0);
    setTiers((cfg.discountTiers ?? []).map((tier) => ({ ...tier, _key: tier.id ?? nextKey() })));
    setReward(cfg.hostReward);
    setPolicy(cfg.policy);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [cfg]);

  const saveMut = useMutation({
    mutationFn: () =>
      updateGroupOrderConfig({
        isEnabled,
        expiryMinutes,
        limitParticipants,
        discountTiers: tiers.map(stripDraftKey),
        ...(reward ? { hostReward: reward } : {}),
        ...(policy ? { policy } : {}),
      }),
    onSuccess: (data) => qc.setQueryData(adminKeys.groupOrderConfig, data),
  });

  const addTier = () => {
    const last = tiers[tiers.length - 1];
    setTiers([
      ...tiers,
      {
        _key: nextKey(),
        label: null,
        minParticipants: last ? last.minParticipants + 1 : 5,
        minSubtotal: last?.minSubtotal ?? 300_000,
        discountType: "percent",
        discountValue: last?.discountType === "percent" ? Math.min(last.discountValue + 5, 100) : 5,
        maxDiscountAmount: 0,
        isEnabled: true,
        startsAt: null,
        endsAt: null,
      },
    ]);
  };

  const updateTier = (key: string, patch: Partial<GroupDiscountTier>) =>
    setTiers((list) => list.map((x) => (x._key === key ? { ...x, ...patch } : x)));

  const removeTier = async (key: string) => {
    const ok = await confirm({
      title: t("remove_tier_title"),
      description: t("remove_tier_desc"),
      tone: "danger",
      confirmLabel: t("remove"),
      cancelLabel: t("cancel"),
    });
    if (ok) setTiers((list) => list.filter((x) => x._key !== key));
  };

  const enabledTiers = [...tiers]
    .filter((x) => x.isEnabled)
    .sort((a, b) => a.minParticipants - b.minParticipants || a.minSubtotal - b.minSubtotal);
  const rewardMissingDrinks =
    !!reward?.isEnabled && reward.eligibleProductIds.length === 0 && reward.eligibleCategoryIds.length === 0;
  const err = saveMut.isError ? apiError(saveMut.error) : null;

  if (cfgQuery.isLoading) {
    return <Card className="rounded-3xl border border-black/6"><CardContent className="h-48 animate-pulse p-6" /></Card>;
  }
  if (cfgQuery.isError || !reward || !policy) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-black/10 py-12 text-center">
        <p className="text-sm text-foreground/55">{t("load_error")}</p>
        <Button size="sm" variant="ghost" className="gap-1.5 rounded-full" onPress={() => void cfgQuery.refetch()}>
          <RefreshCw className="size-3.5" /> {t("retry")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-2 rounded-2xl border border-[#1a3c34]/10 bg-[#1a3c34]/5 px-4 py-3 text-xs text-[#1a3c34]">
        <Info className="mt-0.5 size-4 shrink-0" />
        <span>{t("snapshot_note")}</span>
      </div>

      <Section icon={<Clock className="size-4 text-[#1a3c34]" />} eyebrow={t("tab_config")} title={t("section_general")}>
        <ToggleRow title={t("enable_title")} desc={t("enable_desc")} value={isEnabled} onChange={setIsEnabled} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <NumField label={`${t("expiry_title")} (${t("minutes")})`} value={expiryMinutes} min={5} step={30} onChange={setExpiryMinutes} />
            <p className="text-[11px] text-foreground/50">
              {t("expiry_desc")} {expiryMinutes >= 60 && `· ${t("hours", { n: Math.round((expiryMinutes / 60) * 10) / 10 })}`}
            </p>
          </div>
          <div className="space-y-1">
            <NumField label={`${t("limit_title")} (${t("people")})`} value={limitParticipants} onChange={setLimitParticipants} />
            <p className="text-[11px] text-foreground/50">
              {t("limit_desc")} {limitParticipants === 0 && t("unlimited")}
            </p>
          </div>
        </div>
      </Section>

      <Section
        icon={<Zap className="size-4 text-[#1a3c34]" />}
        eyebrow={t("tab_config")}
        title={t("section_tiers")}
        desc={t("tiers_desc")}
        action={
          tiers.length > 0 && (
            <Button type="button" size="sm" className="gap-1.5 rounded-full border border-black/16 bg-white px-4 font-semibold text-foreground hover:bg-black/4" onPress={addTier}>
              <Plus className="size-3.5" /> {t("add_tier")}
            </Button>
          )
        }
      >
        {tiers.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-black/10 py-8 text-center">
            <Zap className="size-8 text-foreground/20" />
            <p className="text-sm text-foreground/45">{t("no_tiers")}</p>
            <Button type="button" size="sm" className="mt-1 rounded-full bg-[#1a3c34] px-5 font-semibold text-white hover:opacity-90" onPress={addTier}>
              {t("add_first_tier")}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {tiers.map((tier) => (
              <TierEditor
                key={tier._key}
                tier={tier}
                t={t}
                onChange={(patch) => updateTier(tier._key, patch)}
                onRemove={() => void removeTier(tier._key)}
              />
            ))}
          </div>
        )}
        {enabledTiers.length > 0 && (
          <div className="rounded-2xl bg-[#f9fafb] px-4 py-3 ring-1 ring-black/6">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-foreground/45">{t("preview_title")}</p>
            <div className="flex flex-wrap gap-2">
              {enabledTiers.map((tier) => (
                <span key={tier._key} className="inline-flex items-center gap-1.5 rounded-full bg-[#1a3c34]/8 px-3 py-1.5 text-[13px] font-semibold text-[#1a3c34]">
                  <Users className="size-3.5" />
                  {tier.minSubtotal > 0
                    ? t("preview_item_amount", { people: tier.minParticipants, amount: fmtVnd(tier.minSubtotal) })
                    : t("preview_item", { people: tier.minParticipants })}
                  <span className="text-[#1a3c34]/60">→</span>
                  <span className="tabular-nums">{tierValueLabel(tier)}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </Section>

      <Section icon={<CupSoda className="size-4 text-[#1a3c34]" />} eyebrow={t("tab_config")} title={t("section_reward")} desc={t("reward_desc")}>
        <ToggleRow title={t("reward_enable")} value={reward.isEnabled} onChange={(v) => setReward({ ...reward, isEnabled: v })} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <NumField label={t("reward_min_people")} value={reward.minParticipants} min={2} onChange={(n) => setReward({ ...reward, minParticipants: n })} />
          <NumField label={t("reward_min_subtotal")} value={reward.minSubtotal} step={10000} vnd onChange={(n) => setReward({ ...reward, minSubtotal: n })} />
          <NumField label={t("reward_max_price")} value={reward.maxRetailPrice} step={1000} vnd onChange={(n) => setReward({ ...reward, maxRetailPrice: n })} />
          <NumField label={t("reward_limit")} value={reward.maxRewardsPerHostPer30Days} onChange={(n) => setReward({ ...reward, maxRewardsPerHostPer30Days: n })} />
          <DateField label={t("starts_at")} value={reward.startsAt} onChange={(v) => setReward({ ...reward, startsAt: v })} />
          <DateField label={t("ends_at")} value={reward.endsAt} onChange={(v) => setReward({ ...reward, endsAt: v })} />
        </div>
        <p className="text-[11px] text-foreground/50">{t("reward_milestone")}</p>
        <EligibleDrinkPicker
          t={t}
          locale={locale}
          productIds={reward.eligibleProductIds}
          categoryIds={reward.eligibleCategoryIds}
          onChange={(patch) => setReward({ ...reward, ...patch })}
        />
        {rewardMissingDrinks && <p className="text-xs text-[#c9a227]">{t("reward_need_eligible")}</p>}
      </Section>

      <Section icon={<ShieldCheck className="size-4 text-[#1a3c34]" />} eyebrow={t("tab_config")} title={t("section_policy")} desc={t("policy_desc")}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <NumField label={t("policy_min_member")} value={policy.minParticipantSubtotal} step={1000} vnd onChange={(n) => setPolicy({ ...policy, minParticipantSubtotal: n })} />
          <NumField label={t("policy_cap_amount")} value={policy.maxDiscountAmount} step={1000} vnd onChange={(n) => setPolicy({ ...policy, maxDiscountAmount: n })} />
          <NumField label={t("policy_cap_percent")} value={policy.maxDiscountPercent} step={0.5} decimal onChange={(n) => setPolicy({ ...policy, maxDiscountPercent: n })} />
        </div>
      </Section>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-full border border-black/6 bg-white/95 px-4 py-2 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] backdrop-blur">
        <Button
          type="button"
          className="h-11 gap-2 rounded-full bg-[#1a3c34] px-6 font-semibold text-white hover:opacity-90"
          onPress={() => saveMut.mutate()}
          isDisabled={saveMut.isPending || rewardMissingDrinks}
        >
          <Save className="size-4" />
          {saveMut.isPending ? t("saving") : t("save")}
        </Button>
        {err && <p className="min-w-0 flex-1 text-sm text-[#c45c5c]">{errorText(err.code, err.message)}</p>}
        {saveMut.isSuccess && (
          <p className="flex items-center gap-1.5 text-sm text-emerald-700">
            <CheckCircle2 className="size-4" /> {t("saved")}
          </p>
        )}
      </div>
    </div>
  );
}
