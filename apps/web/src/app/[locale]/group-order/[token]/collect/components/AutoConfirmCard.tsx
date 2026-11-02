"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, CheckCircle2, ChevronDown, Clock, Copy, ExternalLink, Info, KeyRound, Loader2, Zap } from "lucide-react";
import { bankLabel, supportsSepayWebhook } from "@/lib/banks";
import { extractErrorMessage } from "@/lib/utils";
import {
  disableAutoConfirm,
  enableAutoConfirm,
  fetchMyPayoutProfile,
  type GroupCollection,
  type PayoutProfile,
} from "@/services/group-order/api";
import { useCopy } from "./useCopy";

/**
 * Tự xác nhận bằng webhook SePay — cấu hình 1 lần trên tài khoản UjCha của chủ nhóm, mọi phòng thu
 * tiền sau dùng lại. Không bật thì phòng vẫn chạy bằng xác nhận tay như cũ.
 */
export function AutoConfirmCard({ collection }: { collection: GroupCollection }) {
  const t = useTranslations();
  const { copied, copy } = useCopy();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [profile, setProfile] = useState<PayoutProfile | null>(null);

  useEffect(() => {
    if (!open) return;
    void fetchMyPayoutProfile()
      .then(setProfile)
      .catch(() => undefined);
  }, [open, collection.autoConfirm]);

  const act = async (fn: () => Promise<PayoutProfile | null>) => {
    setBusy(true);
    try {
      setProfile(await fn());
      setConfirmOff(false);
    } catch (err) {
      toast.error(extractErrorMessage(err) ?? t("collect_error"));
    } finally {
      setBusy(false);
    }
  };

  const auto = profile?.autoConfirm;
  const on = collection.autoConfirm;
  const account = `${bankLabel(collection.bankCode)} · ${collection.accountNumber}`;
  const supported = supportsSepayWebhook(collection.bankCode);
  const unsupportedNote = (
    <p className="flex items-start gap-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
      <Info className="mt-0.5 size-4 shrink-0" />
      {t("collect_auto_bank_unsupported", { bank: bankLabel(collection.bankCode) })}
    </p>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] sm:p-6"
    >
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-3 text-left" aria-expanded={open}>
        <span
          className={`flex size-11 shrink-0 items-center justify-center rounded-full ${
            on ? "bg-[#1a3c34] text-white" : "bg-[#1a3c34]/8 text-[#1a3c34]"
          }`}
        >
          <Zap className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("collect_auto_eyebrow")}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${
                on ? "bg-green-50 text-green-700 ring-green-200" : "bg-surface-card text-foreground/55 ring-black/6"
              }`}
            >
              {on ? t("collect_auto_on") : supported ? t("collect_auto_optional") : t("collect_auto_unavailable")}
            </span>
          </span>
          <span className="mt-0.5 block text-base font-semibold text-foreground">{t("collect_auto_title")}</span>
          <span className="mt-0.5 block text-sm text-foreground/60">{on ? t("collect_auto_desc_on") : t("collect_auto_desc")}</span>
        </span>
        <ChevronDown className={`mt-1 size-4 shrink-0 text-foreground/40 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-4 space-y-4 border-t border-black/6 pt-4">
              {!profile ? (
                <Loader2 className="mx-auto size-5 animate-spin text-foreground/30" />
              ) : !auto?.enabled && !supported ? (
                unsupportedNote
              ) : !auto?.enabled ? (
                <>
                  <ol className="space-y-2.5 text-sm text-foreground/70">
                    {[
                      t("collect_auto_step_register", { account }),
                      t("collect_auto_step_enable"),
                      t("collect_auto_step_paste"),
                    ].map((text, i) => (
                      <li key={i} className="flex gap-3">
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#1a3c34]/8 text-xs font-bold text-[#1a3c34]">
                          {i + 1}
                        </span>
                        <span className="pt-0.5">{text}</span>
                      </li>
                    ))}
                  </ol>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act(enableAutoConfirm)}
                      className="inline-flex h-11 items-center gap-2 rounded-full bg-[#1a3c34] px-6 text-[15px] font-semibold text-white hover:opacity-90 disabled:opacity-60"
                    >
                      {busy ? <Loader2 className="size-4 animate-spin" /> : <Zap className="size-4" />}
                      {t("collect_auto_enable")}
                    </button>
                    <a
                      href="https://my.sepay.vn/register"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-[#1a3c34] hover:underline"
                    >
                      {t("collect_auto_open_sepay")} <ExternalLink className="size-3.5" />
                    </a>
                  </div>
                  <p className="text-xs text-foreground/50">{t("collect_auto_manual_note")}</p>
                </>
              ) : (
                <>
                  {!supported && unsupportedNote}
                  <p className="text-sm text-foreground/70">{t("collect_auto_paste_intro")}</p>
                  <div className="divide-y divide-black/6 rounded-2xl border border-black/6">
                    {[
                      { key: "url", label: t("collect_auto_url"), value: auto.webhookUrl ?? "", copyable: true },
                      { key: "auth", label: t("collect_auto_auth"), value: "API Key", copyable: false },
                      { key: "key", label: t("collect_auto_key"), value: auto.apiKey ?? "", copyable: true },
                    ].map((row) => (
                      <div key={row.key} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                        <span className="w-20 shrink-0 text-foreground/50">{row.label}</span>
                        <span className="min-w-0 flex-1 break-all font-mono text-[13px] text-foreground">{row.value}</span>
                        {row.copyable && (
                          <button
                            type="button"
                            onClick={() => void copy(`auto-${row.key}`, row.value)}
                            aria-label={t("collect_copy")}
                            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-card text-foreground/70 hover:bg-black/8"
                          >
                            {copied === `auto-${row.key}` ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <ul className="space-y-1.5 text-sm text-foreground/70">
                    {[t("collect_auto_sepay_step1"), t("collect_auto_sepay_step2", { account }), t("collect_auto_sepay_step3")].map((text, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <Check className="mt-0.5 size-3.5 shrink-0 text-[#5a8f7a]" />
                        {text}
                      </li>
                    ))}
                  </ul>
                  <p
                    className={`flex items-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-semibold ring-1 ${
                      auto.lastWebhookAt ? "bg-green-50 text-green-700 ring-green-200" : "bg-amber-50 text-amber-700 ring-amber-200"
                    }`}
                  >
                    {auto.lastWebhookAt ? <CheckCircle2 className="size-4 shrink-0" /> : <Clock className="size-4 shrink-0" />}
                    {auto.lastWebhookAt
                      ? t("collect_auto_last", { time: new Date(auto.lastWebhookAt).toLocaleString("vi-VN") })
                      : t("collect_auto_waiting")}
                  </p>
                  {confirmOff ? (
                    <div className="rounded-2xl border border-red-200 bg-red-50/60 p-4">
                      <p className="text-sm text-foreground/75">{t("collect_auto_disable_confirm")}</p>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmOff(false)}
                          className="h-10 flex-1 rounded-full border border-black/16 bg-white px-4 text-sm font-semibold text-foreground hover:bg-black/4"
                        >
                          {t("cancel")}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void act(disableAutoConfirm)}
                          className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#c45c5c] px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
                        >
                          {busy && <Loader2 className="size-4 animate-spin" />}
                          {t("collect_auto_disable")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act(enableAutoConfirm)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-full border border-black/16 bg-white px-4 text-sm font-semibold text-foreground hover:bg-black/4 disabled:opacity-60"
                      >
                        {busy ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
                        {t("collect_auto_rotate")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmOff(true)}
                        className="inline-flex h-10 items-center rounded-full px-4 text-sm font-semibold text-[#c45c5c] hover:bg-red-50"
                      >
                        {t("collect_auto_disable")}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
