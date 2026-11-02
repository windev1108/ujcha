"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { io } from "socket.io-client";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Landmark,
  Loader2,
  QrCode,
  Share2,
  Trash2,
  Undo2,
  Wallet,
  Zap,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { ROUTES } from "@/lib/routes";
import { env } from "@/config/env";
import { useAuthStore } from "@/store/auth-store";
import { extractErrorMessage } from "@/lib/utils";
import { bankLabel, normalizeAccountName, supportsSepayWebhook } from "@/lib/banks";
import { AutoConfirmCard } from "./AutoConfirmCard";
import { BankPicker } from "./BankPicker";
import { BankQr } from "./BankQr";
import { useCopy } from "./useCopy";
import {
  claimGroupCollectionEntry,
  confirmGroupCollectionEntry,
  deleteGroupCollection,
  downloadGroupCollectionXlsx,
  fetchGroupCollection,
  fetchGroupOrder,
  fetchMyPayoutProfile,
  openGroupCollection,
  publishGroupCollectionSheet,
  type GroupCollection,
  type GroupCollectionQrMode,
  type GroupCollectionEntry,
  type GroupCollectionView,
  type GroupOrderState,
} from "@/services/group-order/api";

const SESSION_KEY = (token: string) => `group_order_session_${token}`;
const PARTICIPANT_KEY = (token: string) => `group_order_participant_${token}`;

function fmtVnd(n: number) {
  return new Intl.NumberFormat("vi-VN").format(Math.round(n)) + "đ";
}

const STATUS_STYLE: Record<GroupCollectionEntry["status"], string> = {
  pending: "bg-amber-50 text-amber-700 ring-amber-200",
  claimed: "bg-blue-50 text-blue-700 ring-blue-200",
  paid: "bg-green-50 text-green-700 ring-green-200",
};

export function CollectRoomShell({ token }: { token: string }) {
  const t = useTranslations();
  const accessToken = useAuthStore((s) => s.accessToken);
  const [group, setGroup] = useState<GroupOrderState | null>(null);
  const [view, setView] = useState<GroupCollectionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingBank, setEditingBank] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const prevEntriesRef = useRef<Map<string, GroupCollectionEntry["status"]>>(new Map());

  useEffect(() => {
    setSessionToken(localStorage.getItem(SESSION_KEY(token)));
    setParticipantId(localStorage.getItem(PARTICIPANT_KEY(token)));
  }, [token]);

  const user = useAuthStore((s) => s.user);
  const stored = group?.participants.find((p) => p.id === participantId) ?? null;
  // Phiên trên máy thuộc tài khoản khác (đăng xuất rồi đăng nhập tài khoản khác) → không dùng,
  // tránh người khác được coi là chủ nhóm và xác nhận tiền thay.
  const me = stored && user && stored.userId && stored.userId !== user.id ? null : stored;
  const isHost = !!me?.isHost && !!sessionToken;
  const isHostRef = useRef(isHost);
  isHostRef.current = isHost;

  const applyView = useCallback((next: GroupCollectionView) => {
    const prev = prevEntriesRef.current;
    for (const e of next.collection?.entries ?? []) {
      const before = prev.get(e.id);
      if (isHostRef.current && before && before !== "claimed" && e.status === "claimed") {
        toast(t("collect_toast_claimed", { name: e.name, amount: fmtVnd(e.amount) }));
      }
    }
    prevEntriesRef.current = new Map((next.collection?.entries ?? []).map((e) => [e.id, e.status]));
    setView(next);
  }, [t]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetchGroupOrder(token), fetchGroupCollection(token)])
      .then(([g, v]) => {
        if (cancelled) return;
        setGroup(g);
        applyView(v);
      })
      .catch(() => {
        if (!cancelled) setGroup(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, applyView]);

  useEffect(() => {
    const socket = io(`${env.API_URL}/group`, {
      transports: ["websocket", "polling"],
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
    });
    socket.emit("join-room", { token });
    socket.on("collection-updated", (v: GroupCollectionView) => applyView(v));
    socket.on("updated", (g: GroupOrderState) => setGroup(g));
    socket.io.on("reconnect", () => {
      socket.emit("join-room", { token });
      void fetchGroupCollection(token).then(applyView).catch(() => undefined);
    });
    return () => {
      socket.disconnect();
    };
  }, [token, applyView]);

  const collection = view?.collection ?? null;
  const myEntry = useMemo(
    () => collection?.entries.find((e) => e.participantId === me?.id) ?? null,
    [collection, me?.id],
  );
  const focusEntry =
    collection?.entries.find((e) => e.id === selectedId) ?? (isHost ? null : myEntry);

  const run = useCallback(
    async (id: string, fn: () => Promise<GroupCollectionView>) => {
      setBusyId(id);
      try {
        applyView(await fn());
      } catch (err) {
        toast.error(extractErrorMessage(err) ?? t("collect_error"));
      } finally {
        setBusyId(null);
      }
    },
    [applyView, t],
  );

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="size-8 animate-spin text-[#1a3c34]" />
      </div>
    );
  }

  if (!group || !view) {
    return (
      <div className="container mx-auto max-w-[72rem] px-5 py-16 text-center">
        <p className="text-base font-semibold text-foreground">{t("collect_not_found")}</p>
        <Link href={ROUTES.HOME} className="mt-4 inline-flex h-11 items-center rounded-full bg-[#1a3c34] px-6 text-[15px] font-semibold text-white hover:opacity-90">
          {t("back_home")}
        </Link>
      </div>
    );
  }

  const host = group.participants.find((p) => p.isHost);
  const showSetup = isHost && view.canOpen && (!collection || editingBank);
  const showSheet = !!collection && (isHost ? view.sheetsEnabled : !!collection.sheetUrl);
  // Cột phải (desktop): bảng, SePay, xoá phòng — hoặc hướng dẫn khi đang tạo phòng.
  const hasAside = collection ? showSheet || isHost : showSetup;

  return (
    <div className="container mx-auto max-w-2xl px-5 py-8 sm:py-12">
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="mb-6">
        {group.order?.paymentCode && (
          <Link
            href={ROUTES.ORDER_DETAIL(group.order.paymentCode)}
            className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-[#1a3c34] hover:underline"
          >
            <ArrowLeft className="size-4" /> {t("collect_back_to_order")}
          </Link>
        )}
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("collect_eyebrow")}</p>
        <h1 className="mt-1 text-[28px] font-bold tracking-[-0.5px] text-foreground">{t("collect_title")}</h1>
        <p className="mt-1 text-sm text-foreground/60">
          {isHost ? t("collect_subtitle_host") : t("collect_subtitle_member", { name: host?.name ?? "" })}
        </p>
      </motion.div>

      <div
        className={`grid gap-4 ${hasAside ? "lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start xl:grid-cols-[minmax(0,1fr)_420px] xl:gap-5" : ""}`}
      >
        <div className="flex min-w-0 flex-col gap-4">
        {showSetup && (
          <SetupCard
            initial={
              collection
                ? { bankCode: collection.bankCode, accountNumber: collection.accountNumber, accountName: collection.accountName }
                : null
            }
            canLoadSaved={!!accessToken}
            onCancel={collection ? () => setEditingBank(false) : undefined}
            onSubmit={async (payload) => {
              if (!sessionToken) return;
              await run("setup", () => openGroupCollection(token, sessionToken, payload));
              setEditingBank(false);
            }}
            busy={busyId === "setup"}
          />
        )}

        {!collection && !showSetup && (
          <div className="rounded-3xl border border-black/6 bg-white p-6 text-center shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)]">
            <Clock className="mx-auto size-8 text-foreground/30" />
            <p className="mt-3 text-base font-semibold text-foreground">
              {view.canOpen ? t("collect_waiting_host") : t("collect_unavailable")}
            </p>
            <p className="mt-1 text-sm text-foreground/55">{t("collect_waiting_host_hint")}</p>
          </div>
        )}

        {collection && (
          <>
            <ProgressCard
              collection={collection}
              isHost={isHost}
              token={token}
              sessionToken={sessionToken}
              sheetsEnabled={view.sheetsEnabled}
              onEditBank={() => setEditingBank(true)}
            />

            <AnimatePresence mode="wait">
              {focusEntry && (
                <PayCard
                  key={focusEntry.id}
                  entry={focusEntry}
                  collection={collection}
                  isMine={focusEntry.id === myEntry?.id}
                  isHost={isHost}
                  busy={busyId === focusEntry.id}
                  onClaim={() => void run(focusEntry.id, () => claimGroupCollectionEntry(token, focusEntry.id))}
                  onClose={isHost || focusEntry.id !== myEntry?.id ? () => setSelectedId(null) : undefined}
                />
              )}
            </AnimatePresence>

            <EntryList
              collection={collection}
              isHost={isHost}
              myEntryId={myEntry?.id ?? null}
              selectedId={focusEntry?.id ?? null}
              busyId={busyId}
              onSelect={(id) => setSelectedId((cur) => (cur === id ? null : id))}
              onConfirm={(id, paid) => {
                if (!sessionToken) return;
                void run(id, () => confirmGroupCollectionEntry(token, sessionToken, id, paid));
              }}
            />
          </>
        )}
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24">
          {!collection && showSetup && <HowItWorksCard />}

          {collection && showSheet && (
            <SheetCard
              collection={collection}
              isHost={isHost}
              busy={busyId === "sheet"}
              onPublish={(withQr, qrMode) => {
                if (!sessionToken) return;
                void run("sheet", () => publishGroupCollectionSheet(token, sessionToken, withQr, qrMode));
              }}
            />
          )}

          {collection && isHost && accessToken && <AutoConfirmCard collection={collection} />}

          {collection && isHost && (
            <DeleteRoomCard
              hasSheet={!!collection.sheetUrl}
              busy={busyId === "delete"}
              onDelete={() => {
                if (!sessionToken) return;
                void run("delete", () => deleteGroupCollection(token, sessionToken)).then(() => {
                  setSelectedId(null);
                  setEditingBank(false);
                });
              }}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

/** Cạnh form tạo phòng (desktop): 3 bước để chủ nhóm biết sau khi tạo sẽ có gì. */
function HowItWorksCard() {
  const t = useTranslations();
  const steps = [
    { icon: Landmark, title: t("collect_how_1_title"), desc: t("collect_how_1_desc") },
    { icon: Share2, title: t("collect_how_2_title"), desc: t("collect_how_2_desc") },
    { icon: QrCode, title: t("collect_how_3_title"), desc: t("collect_how_3_desc") },
    { icon: Zap, title: t("collect_how_4_title"), desc: t("collect_how_4_desc") },
  ];
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] sm:p-6"
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("collect_how_eyebrow")}</p>
      <p className="mt-1 text-base font-semibold text-foreground">{t("collect_how_title")}</p>
      <ol className="mt-4 space-y-4">
        {steps.map(({ icon: Icon, title, desc }, i) => (
          <motion.li
            key={title}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.07 }}
            className="flex gap-3"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#1a3c34]/8 text-[#1a3c34]">
              <Icon className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-foreground">{title}</span>
              <span className="mt-0.5 block text-xs text-foreground/55">{desc}</span>
            </span>
          </motion.li>
        ))}
      </ol>
    </motion.div>
  );
}

function DeleteRoomCard({ hasSheet, busy, onDelete }: { hasSheet: boolean; busy: boolean; onDelete: () => void }) {
  const t = useTranslations();
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="inline-flex h-11 items-center justify-center gap-1.5 self-center rounded-full px-5 text-sm font-semibold text-[#c45c5c] hover:bg-red-50"
      >
        <Trash2 className="size-4" />
        {t("collect_delete_room")}
      </button>
    );
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-3xl border border-red-200 bg-red-50/60 p-5 sm:p-6"
    >
      <p className="text-base font-semibold text-foreground">{t("collect_delete_confirm_title")}</p>
      <p className="mt-1 text-sm text-foreground/65">
        {hasSheet ? t("collect_delete_confirm_desc_sheet") : t("collect_delete_confirm_desc")}
      </p>
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirming(false)}
          className="h-11 flex-1 rounded-full border border-black/16 bg-white px-6 text-[15px] font-semibold text-foreground hover:bg-black/4 disabled:opacity-60"
        >
          {t("cancel")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDelete}
          className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[#c45c5c] px-6 text-[15px] font-semibold text-white hover:opacity-90 disabled:opacity-60"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
          {t("collect_delete_confirm_btn")}
        </button>
      </div>
    </motion.div>
  );
}

function SetupCard({
  initial,
  canLoadSaved,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: { bankCode: string; accountNumber: string; accountName: string } | null;
  canLoadSaved: boolean;
  busy: boolean;
  onSubmit: (payload: { bankCode: string; accountNumber: string; accountName: string }) => Promise<void>;
  onCancel?: () => void;
}) {
  const t = useTranslations();
  const [bankCode, setBankCode] = useState(initial?.bankCode ?? "");
  const [accountNumber, setAccountNumber] = useState(initial?.accountNumber ?? "");
  const [accountName, setAccountName] = useState(initial?.accountName ?? "");

  useEffect(() => {
    if (initial || !canLoadSaved) return;
    void fetchMyPayoutProfile()
      .then((p) => {
        if (!p) return;
        setBankCode((cur) => cur || p.bankCode);
        setAccountNumber((cur) => cur || p.accountNumber);
        setAccountName((cur) => cur || p.accountName);
      })
      .catch(() => undefined);
  }, [initial, canLoadSaved]);

  const cleanAccount = accountNumber.replace(/\s+/g, "");
  const cleanName = normalizeAccountName(accountName);
  const valid = !!bankCode && /^[0-9A-Za-z]{4,30}$/.test(cleanAccount) && cleanName.length >= 2;

  return (
    <motion.form
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !busy) void onSubmit({ bankCode, accountNumber: cleanAccount, accountName: cleanName });
      }}
      className="rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] sm:p-6"
    >
      <div className="flex items-center gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#1a3c34] text-white">
          <Landmark className="size-5" />
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("collect_setup_eyebrow")}</p>
          <p className="text-base font-semibold text-foreground">{t("collect_setup_title")}</p>
        </div>
      </div>

      <div className="mt-5">
        <span className="text-xs font-medium text-foreground/70">{t("collect_setup_bank")}</span>
        <BankPicker value={bankCode} onChange={setBankCode} />
        {bankCode && !supportsSepayWebhook(bankCode) && (
          <span className="mt-1 block text-xs text-foreground/50">{t("collect_setup_bank_manual_only")}</span>
        )}
      </div>

      <label className="mt-4 block">
        <span className="text-xs font-medium text-foreground/70">{t("collect_setup_account")}</span>
        <input
          value={accountNumber}
          onChange={(e) => setAccountNumber(e.target.value)}
          inputMode="numeric"
          name="payout-account-number"
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          data-form-type="other"
          placeholder={t("collect_setup_account_placeholder")}
          className="mt-1.5 h-12 w-full rounded-2xl border border-black/10 bg-white px-4 text-[15px] tabular-nums tracking-wide text-foreground outline-none transition-colors hover:border-black/16 focus:border-[#1a3c34] focus:ring-2 focus:ring-[#99d6b3]/50"
        />
      </label>

      <label className="mt-4 block">
        <span className="text-xs font-medium text-foreground/70">{t("collect_setup_account_name")}</span>
        <input
          value={accountName}
          onChange={(e) => setAccountName(e.target.value)}
          onBlur={() => setAccountName((v) => normalizeAccountName(v))}
          name="payout-account-name"
          autoComplete="off"
          autoCapitalize="characters"
          data-1p-ignore
          data-lpignore="true"
          data-form-type="other"
          placeholder={t("collect_setup_account_name_placeholder")}
          className="mt-1.5 h-12 w-full rounded-2xl border border-black/10 bg-white px-4 text-[15px] uppercase tracking-wide text-foreground outline-none transition-colors placeholder:normal-case placeholder:tracking-normal hover:border-black/16 focus:border-[#1a3c34] focus:ring-2 focus:ring-[#99d6b3]/50"
        />
        <span className="mt-1 block text-xs text-foreground/50">{t("collect_setup_account_name_hint")}</span>
      </label>

      <ul className="mt-4 space-y-1.5 text-xs text-foreground/60">
        <li className="flex items-start gap-2"><QrCode className="mt-0.5 size-3.5 shrink-0 text-[#5a8f7a]" />{t("collect_setup_note_qr")}</li>
        <li className="flex items-start gap-2"><Wallet className="mt-0.5 size-3.5 shrink-0 text-[#5a8f7a]" />{t("collect_setup_note_direct")}</li>
      </ul>

      <div className="mt-5 flex gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="h-11 flex-1 rounded-full border border-black/16 bg-white px-6 text-[15px] font-semibold text-foreground hover:bg-black/4"
          >
            {t("cancel")}
          </button>
        )}
        <button
          type="submit"
          disabled={!valid || busy}
          className="inline-flex h-11 flex-[2] items-center justify-center gap-2 rounded-full bg-[#1a3c34] px-6 text-[15px] font-semibold text-white transition-opacity hover:opacity-90 disabled:bg-[#a8c4bc]"
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {initial ? t("collect_setup_save") : t("collect_setup_submit")}
        </button>
      </div>
    </motion.form>
  );
}

function ProgressCard({
  collection,
  isHost,
  token,
  sessionToken,
  sheetsEnabled,
  onEditBank,
}: {
  collection: GroupCollection;
  isHost: boolean;
  token: string;
  sessionToken: string | null;
  sheetsEnabled: boolean;
  onEditBank: () => void;
}) {
  const t = useTranslations();
  const { copied, copy } = useCopy();
  const [downloading, setDownloading] = useState(false);
  const total = collection.entries.length;
  const done = total > 0 && collection.paidCount === total;
  const pct = collection.totalAmount > 0 ? Math.min(100, Math.round((collection.collectedAmount / collection.totalAmount) * 100)) : 0;
  // Có bảng Google Sheets thì gửi bảng — thành viên chuyển khoản và tick ngay trên đó.
  const url = collection.sheetUrl ?? (typeof window !== "undefined" ? window.location.href : "");

  const share = async () => {
    const text = collection.sheetUrl ? t("collect_share_text_sheet") : t("collect_share_text");
    if (navigator.share) {
      try {
        await navigator.share({ title: t("collect_title"), text, url });
        return;
      } catch {
        return;
      }
    }
    await copy("link", `${text} ${url}`);
  };

  const download = async () => {
    if (!sessionToken) return;
    setDownloading(true);
    try {
      const blob = await downloadGroupCollectionXlsx(token, sessionToken);
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `thu-tien-nhom-${token}.xlsx`;
      a.click();
      URL.revokeObjectURL(href);
    } catch {
      toast.error(t("collect_error"));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      className={`rounded-3xl border bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] sm:p-6 ${done ? "border-emerald-200" : "border-black/6"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("collect_progress_eyebrow")}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums tracking-[-0.3px] text-[#1a3c34]">
            {fmtVnd(collection.collectedAmount)}
            <span className="text-base font-semibold text-foreground/40"> / {fmtVnd(collection.totalAmount)}</span>
          </p>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${done ? STATUS_STYLE.paid : "bg-surface-card text-foreground/60 ring-black/6"}`}>
          {done && <CheckCircle2 className="size-3.5" />}
          {t("collect_progress_people", { paid: collection.paidCount, total })}
        </span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/6">
        <div className={`h-full rounded-full transition-all duration-500 ${done ? "bg-emerald-500" : "bg-[#1a3c34]"}`} style={{ width: `${pct}%` }} />
      </div>
      {done && <p className="mt-2 text-sm font-semibold text-emerald-700">{t("collect_all_done")}</p>}

      <div className="mt-4 md:flex md:items-center md:gap-3">
      <div className="flex min-w-0 items-center gap-2 rounded-2xl bg-[#f7f7f7] px-4 py-3 text-sm md:h-11 md:flex-1 md:py-0">
        <Landmark className="size-4 shrink-0 text-foreground/45" />
        <span className="min-w-0 flex-1 truncate text-foreground/75">
          {bankLabel(collection.bankCode)} · <span className="font-semibold tabular-nums text-foreground">{collection.accountNumber}</span>
          {collection.accountName && <span className="text-foreground/50"> · {collection.accountName}</span>}
        </span>
        {isHost && (
          <button type="button" onClick={onEditBank} className="shrink-0 text-xs font-semibold text-[#1a3c34] hover:underline">
            {t("collect_edit_bank")}
          </button>
        )}
      </div>

      {isHost && (
        <div className="mt-4 flex shrink-0 flex-wrap gap-2 md:mt-0">
          <button
            type="button"
            onClick={() => void share()}
            className="inline-flex h-11 items-center gap-1.5 rounded-full bg-[#1a3c34] px-5 text-[15px] font-semibold text-white hover:opacity-90"
          >
            {copied === "link" ? <Check className="size-4" /> : <Share2 className="size-4" />}
            {copied === "link" ? t("group_copied") : t("collect_share_cta")}
          </button>
          {!sheetsEnabled && <button
            type="button"
            onClick={() => void download()}
            disabled={downloading}
            className="inline-flex h-11 items-center gap-1.5 rounded-full border border-black/16 bg-white px-5 text-[15px] font-semibold text-foreground hover:bg-black/4 disabled:opacity-60"
          >
            {downloading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            {t("collect_download_excel")}
          </button>}
        </div>
      )}
      </div>
      {isHost && (
        <p className="mt-3 text-xs text-foreground/45">
          {collection.autoConfirm ? t("collect_host_tip_auto") : t("collect_host_tip")}
        </p>
      )}
    </motion.div>
  );
}

/** Link Google Sheet chỉ-xem cho cả nhóm — tự cập nhật theo phòng thu tiền. */
function SheetCard({
  collection,
  isHost,
  busy,
  onPublish,
}: {
  collection: GroupCollection;
  isHost: boolean;
  busy: boolean;
  onPublish: (withQr: boolean, qrMode: GroupCollectionQrMode) => void;
}) {
  const t = useTranslations();
  const { copied, copy } = useCopy();
  const [draftQr, setDraftQr] = useState(true);
  const [draftMode, setDraftMode] = useState<GroupCollectionQrMode>("per_member");
  const url = collection.sheetUrl;
  // Đã có bảng thì công tắc phản ánh đúng bảng trên server; chưa có thì là lựa chọn nháp.
  const withQr = url ? collection.sheetWithQr : draftQr;
  const qrMode = url ? collection.sheetQrMode : draftMode;
  const modes: Array<{ value: GroupCollectionQrMode; title: string; desc: string }> = [
    { value: "per_member", title: t("collect_sheet_mode_member"), desc: t("collect_sheet_mode_member_desc") },
    { value: "single", title: t("collect_sheet_mode_single"), desc: t("collect_sheet_mode_single_desc") },
  ];

  if (!isHost) {
    return url ? (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-3 rounded-3xl border border-black/6 bg-white px-5 py-4 text-sm font-semibold text-[#1a3c34] shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] hover:bg-[#f0faf6]"
      >
        <FileSpreadsheet className="size-5 shrink-0" />
        <span className="min-w-0 flex-1">{t("collect_sheet_member_link")}</span>
        <ExternalLink className="size-4 shrink-0" />
      </a>
    ) : null;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      className="@container rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] sm:p-6"
    >
      <div className="flex items-start gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#1a3c34]/8 text-[#1a3c34]">
          <FileSpreadsheet className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("collect_sheet_eyebrow")}</p>
          <p className="mt-0.5 text-base font-semibold text-foreground">{t("collect_sheet_title")}</p>
          <p className="mt-0.5 text-sm text-foreground/60">
            {url
              ? collection.autoConfirm ? t("collect_sheet_desc_ready_auto") : t("collect_sheet_desc_ready")
              : collection.sheetDeletedAt
                ? t("collect_sheet_desc_cleaned", {
                    date: new Date(collection.sheetDeletedAt).toLocaleDateString("vi-VN"),
                  })
                : t("collect_sheet_desc")}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-[#f7f7f7] px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{t("collect_sheet_qr_title")}</p>
          <p className="text-xs text-foreground/55">{t("collect_sheet_qr_desc")}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={withQr}
          aria-label={t("collect_sheet_qr_title")}
          disabled={busy}
          onClick={() => (url ? onPublish(!withQr, qrMode) : setDraftQr(!withQr))}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${withQr ? "bg-[#1a3c34]" : "bg-black/15"}`}
        >
          <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${withQr ? "translate-x-6" : "translate-x-1"}`} />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {withQr && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <p className="mb-2 mt-4 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("collect_sheet_mode_label")}</p>
            <div role="radiogroup" aria-label={t("collect_sheet_mode_label")} className="grid gap-2 @lg:grid-cols-2">
              {modes.map((m) => {
                const active = qrMode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={busy}
                    onClick={() => {
                      if (active) return;
                      if (url) onPublish(withQr, m.value);
                      else setDraftMode(m.value);
                    }}
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors disabled:opacity-60 ${
                      active ? "border-[#1a3c34] bg-[#f0faf6]" : "border-black/10 bg-white hover:border-black/16"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-2 ${
                        active ? "border-[#1a3c34]" : "border-black/20"
                      }`}
                    >
                      {active && <span className="size-2 rounded-full bg-[#1a3c34]" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-foreground">{m.title}</span>
                      <span className="mt-0.5 block text-xs text-foreground/55">{m.desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className={`mt-4 gap-2 ${url ? "grid grid-cols-2" : "flex flex-wrap"}`}>
        {url ? (
          <>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#1a3c34] px-3 text-sm font-semibold text-white hover:opacity-90"
            >
              <ExternalLink className="size-4 shrink-0" /> {t("collect_sheet_open")}
            </a>
            <button
              type="button"
              onClick={() => void copy("sheet", url)}
              className="inline-flex h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-black/16 bg-white px-3 text-sm font-semibold text-foreground hover:bg-black/4"
            >
              {copied === "sheet" ? <Check className="size-4 shrink-0 text-emerald-600" /> : <Copy className="size-4 shrink-0" />}
              {copied === "sheet" ? t("group_copied") : t("collect_sheet_copy")}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => onPublish(withQr, qrMode)}
            className="inline-flex h-11 items-center gap-1.5 rounded-full bg-[#1a3c34] px-5 text-[15px] font-semibold text-white hover:opacity-90 disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />}
            {busy ? t("collect_sheet_creating") : collection.sheetDeletedAt ? t("collect_sheet_recreate") : t("collect_sheet_create")}
          </button>
        )}
      </div>
    </motion.div>
  );
}

export function PayCard({
  entry,
  collection,
  isMine,
  isHost,
  busy,
  onClaim,
  onClose,
}: {
  entry: GroupCollectionEntry;
  collection: GroupCollection;
  isMine: boolean;
  isHost: boolean;
  busy: boolean;
  onClaim: () => void;
  onClose?: () => void;
}) {
  const t = useTranslations();
  const { copied, copy } = useCopy();

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8, transition: { duration: 0.15 } }}
      className="@container overflow-hidden rounded-3xl border border-[#1a3c34]/20 bg-white shadow-[0_4px_20px_-8px_rgba(26,60,52,0.18)]"
    >
      <div className="flex items-start justify-between gap-3 bg-[#f0faf6] px-5 py-4">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
            {isMine ? t("collect_pay_eyebrow_mine") : t("collect_pay_eyebrow_other", { name: entry.name })}
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums tracking-[-0.3px] text-[#1a3c34]">{fmtVnd(entry.amount)}</p>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="shrink-0 text-xs font-semibold text-[#1a3c34] hover:underline">
            {t("collect_pay_close")}
          </button>
        )}
      </div>

      {entry.status === "paid" ? (
        <div className="px-5 py-6 text-center">
          <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
          <p className="mt-2 text-base font-semibold text-emerald-800">{t("collect_pay_done")}</p>
        </div>
      ) : (
        <div className="px-5 py-5 @xl:grid @xl:grid-cols-[minmax(0,260px)_minmax(0,1fr)] @xl:items-start @xl:gap-6">
          <div className="space-y-4">
            <p className="text-sm text-foreground/65 @xl:hidden">{t("collect_pay_step_scan")}</p>
            <BankQr
              bankCode={collection.bankCode}
              accountNumber={collection.accountNumber}
              amount={entry.amount}
              content={entry.transferContent}
              fileName={`qr-thu-tien-${entry.code}.png`}
            />
          </div>

          <div className="mt-4 space-y-4 @xl:mt-0">
          <p className="hidden text-sm text-foreground/65 @xl:block">{t("collect_pay_step_scan")}</p>
          <div className="divide-y divide-black/6 rounded-2xl border border-black/6">
            {[
              { key: "bank", label: t("collect_pay_bank"), value: bankLabel(collection.bankCode), copyValue: null },
              { key: "acc", label: t("collect_pay_account"), value: collection.accountNumber, copyValue: collection.accountNumber },
              { key: "holder", label: t("collect_pay_holder"), value: collection.accountName, copyValue: null },
              { key: "amount", label: t("collect_pay_amount"), value: fmtVnd(entry.amount), copyValue: String(Math.round(entry.amount)) },
              { key: "content", label: t("collect_pay_content"), value: entry.transferContent, copyValue: entry.transferContent },
            ].map((row) => (
              <div key={row.key} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="w-20 shrink-0 text-foreground/50">{row.label}</span>
                <span className="min-w-0 flex-1 break-words font-semibold tabular-nums text-foreground">{row.value}</span>
                {row.copyValue && (
                  <button
                    type="button"
                    onClick={() => void copy(row.key, row.copyValue!)}
                    aria-label={t("collect_copy")}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-surface-card px-2.5 text-xs font-semibold text-foreground/70 hover:bg-black/8 sm:px-3"
                  >
                    {copied === row.key ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                    <span className="hidden sm:inline">{copied === row.key ? t("group_copied") : t("collect_copy")}</span>
                  </button>
                )}
              </div>
            ))}
          </div>

          {collection.autoConfirm && (
            <p className="flex items-start gap-2 rounded-2xl bg-[#f0faf6] px-4 py-3 text-sm text-[#1a3c34]">
              <Zap className="mt-0.5 size-4 shrink-0" />
              {t("collect_pay_auto_hint")}
            </p>
          )}

          {entry.status === "claimed" ? (
            <div className="flex items-center justify-center gap-2 rounded-full bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-700 ring-1 ring-blue-200">
              <Loader2 className="size-4 animate-spin" />{" "}
              {collection.autoConfirm ? t("collect_pay_waiting_bank") : t("collect_pay_waiting_host")}
            </div>
          ) : (
            !isHost && (
              <button
                type="button"
                onClick={onClaim}
                disabled={busy}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#1a3c34] px-6 text-[15px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                {t("collect_pay_claim")}
              </button>
            )
          )}
          </div>
        </div>
      )}
    </motion.div>
  );
}

function EntryList({
  collection,
  isHost,
  myEntryId,
  selectedId,
  busyId,
  onSelect,
  onConfirm,
}: {
  collection: GroupCollection;
  isHost: boolean;
  myEntryId: string | null;
  selectedId: string | null;
  busyId: string | null;
  onSelect: (id: string) => void;
  onConfirm: (id: string, paid: boolean) => void;
}) {
  const t = useTranslations();
  const statusLabel: Record<GroupCollectionEntry["status"], string> = {
    pending: t("collect_status_pending"),
    claimed: t("collect_status_claimed"),
    paid: t("collect_status_paid"),
  };
  // Người cần xử lý lên đầu: báo đã chuyển → chưa chuyển → đã nhận.
  const rank = { claimed: 0, pending: 1, paid: 2 } as const;
  const entries = [...collection.entries].sort((a, b) => rank[a.status] - rank[b.status]);

  return (
    <div className="rounded-3xl border border-black/6 bg-white p-5 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.1)] sm:p-6">
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">{t("collect_list_eyebrow")}</p>
      <p className="mt-1 text-base font-semibold text-foreground">
        {isHost ? t("collect_list_title_host") : myEntryId ? t("collect_list_title_member") : t("collect_list_title_pick")}
      </p>
      {entries.length === 0 ? (
        <p className="mt-3 text-sm text-foreground/55">{t("collect_list_empty")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-black/6 md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 xl:grid-cols-3">
          {entries.map((e, i) => (
            <motion.li
              key={e.id}
              layout
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.07 }}
              className={`flex items-center gap-3 py-3 md:rounded-2xl md:border md:px-3 md:transition-colors ${selectedId === e.id ? "md:border-[#1a3c34]/40 md:bg-[#f0faf6]" : "md:border-black/6"}`}
            >
              <button
                type="button"
                onClick={() => onSelect(e.id)}
                className={`flex min-w-0 flex-1 items-center gap-3 rounded-2xl text-left ${selectedId === e.id ? "opacity-100" : ""}`}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#1a3c34]/10 text-sm font-bold text-[#1a3c34]">
                  {e.name.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <span className="truncate">{e.name}</span>
                    {e.id === myEntryId && <span className="shrink-0 text-[11px] font-semibold text-[#1a3c34]">{t("collect_you")}</span>}
                  </span>
                  <span className="mt-0.5 flex items-center gap-2">
                    <span className="text-sm font-bold tabular-nums text-[#1a3c34]">{fmtVnd(e.amount)}</span>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${STATUS_STYLE[e.status]}`}>
                      {e.status === "paid" && (e.confirmedBy === "auto" ? <Zap className="size-3" /> : <Check className="size-3" />)}
                      {e.status === "paid" && e.confirmedBy === "auto" ? t("collect_status_paid_auto") : statusLabel[e.status]}
                    </span>
                  </span>
                </span>
              </button>
              {isHost ? (
                e.status === "paid" ? (
                  <button
                    type="button"
                    disabled={busyId === e.id}
                    onClick={() => onConfirm(e.id, false)}
                    className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold text-foreground/55 hover:bg-black/4 disabled:opacity-50"
                  >
                    <Undo2 className="size-3.5" /> {t("collect_undo")}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === e.id}
                    onClick={() => onConfirm(e.id, true)}
                    className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-4 text-[13px] font-semibold disabled:opacity-50 ${e.status === "claimed" ? "bg-[#1a3c34] text-white hover:opacity-90" : "border border-black/16 bg-white text-foreground hover:bg-black/4"}`}
                  >
                    {busyId === e.id ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                    {t("collect_confirm")}
                  </button>
                )
              ) : (
                e.status !== "paid" && (
                  <button
                    type="button"
                    onClick={() => onSelect(e.id)}
                    className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-black/16 bg-white px-3 text-xs font-semibold text-foreground hover:bg-black/4"
                  >
                    <QrCode className="size-3.5" /> {t("collect_show_qr")}
                  </button>
                )
              )}
            </motion.li>
          ))}
        </ul>
      )}
      {!isHost && (
        <p className="mt-3 flex items-start gap-1.5 text-[11px] text-foreground/45">
          <Crown className="mt-px size-3 shrink-0 text-amber-500" /> {t("collect_member_footer")}
        </p>
      )}
    </div>
  );
}
