"use client";

import {
  Button,
  Input,
  Label,
  Modal,
  Switch,
  useOverlayState,
} from "@heroui/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AxiosError } from "axios";
import { useEffect, useState } from "react";

import { useAppDialog } from "@/components/common/app-dialog-provider";
import {
  adminFieldStackLoose,
  adminInputClass,
  adminLabelClass,
} from "@/lib/admin-form-classes";
import { adminKeys } from "@/services/admin/keys";
import {
  createPointCampaign,
  updatePointCampaign,
} from "@/services/admin/points-api";
import type { PointCampaignRecurrence, PointCampaignSerialized } from "@/services/admin/types";

const RECURRENCE_OPTIONS: Array<{ value: PointCampaignRecurrence; label: string; hint: string }> = [
  { value: "none", label: "Một lần", hint: "Chạy liên tục từ lúc bắt đầu tới lúc kết thúc." },
  { value: "daily", label: "Hằng ngày", hint: "Tự áp dụng mỗi ngày, có thể giới hạn khung giờ." },
  { value: "weekly", label: "Hằng tuần", hint: "Tự áp dụng vào các thứ được chọn, vd. mỗi Thứ 2." },
];

export const WEEKDAY_LABELS: Record<number, string> = {
  1: "T2",
  2: "T3",
  3: "T4",
  4: "T5",
  5: "T6",
  6: "T7",
  7: "CN",
};

function axiosMessage(e: unknown): string {
  const err = e as AxiosError<{ message?: string | string[] }>;
  const d = err.response?.data;
  if (d && typeof d === "object") {
    const m = d.message;
    if (typeof m === "string") return m;
    if (Array.isArray(m)) return m.join(", ");
  }
  return err.message || "Có lỗi xảy ra.";
}

function toLocalInput(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type Props = {
  campaign: PointCampaignSerialized | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

export function PointCampaignModal({ campaign, isOpen, onOpenChange }: Props) {
  const qc = useQueryClient();
  const { showAlert } = useAppDialog();
  const modal = useOverlayState({ isOpen, onOpenChange });

  const [name, setName] = useState("");
  const [earnPercent, setEarnPercent] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [recurrence, setRecurrence] = useState<PointCampaignRecurrence>("none");
  const [weekdays, setWeekdays] = useState<number[]>([1]);
  const [allDay, setAllDay] = useState(true);
  const [dailyStart, setDailyStart] = useState("08:00");
  const [dailyEnd, setDailyEnd] = useState("22:00");
  const repeating = recurrence !== "none";

  const isEdit = campaign != null;

  useEffect(() => {
    if (!isOpen) return;
    if (campaign) {
      setName(campaign.name);
      setEarnPercent(String(Number.parseFloat(campaign.earnPercent) || 0));
      setStartAt(toLocalInput(campaign.startAt));
      setEndAt(campaign.endAt ? toLocalInput(campaign.endAt) : "");
      setIsActive(campaign.isActive);
      setRecurrence(campaign.recurrence ?? "none");
      setWeekdays(campaign.weekdays?.length ? campaign.weekdays : [1]);
      setAllDay(!campaign.dailyStart);
      setDailyStart(campaign.dailyStart ?? "08:00");
      setDailyEnd(campaign.dailyEnd ?? "22:00");
    } else {
      setName("");
      setEarnPercent("7");
      setStartAt(toLocalInput(new Date().toISOString()));
      setEndAt("");
      setIsActive(true);
      setRecurrence("none");
      setWeekdays([1]);
      setAllDay(true);
      setDailyStart("08:00");
      setDailyEnd("22:00");
    }
  }, [isOpen, campaign]);

  const mut = useMutation({
    mutationFn: async () => {
      const ep = Number.parseFloat(earnPercent.replace(",", "."));
      const startIso = startAt ? new Date(startAt).toISOString() : "";
      const endIso = endAt ? new Date(endAt).toISOString() : null;
      // Lặp lại thì ngày kết thúc là tuỳ chọn (để trống = chạy mãi).
      if (!startIso || (!repeating && !endIso)) {
        throw new Error("missing-dates");
      }
      if (recurrence === "weekly" && weekdays.length === 0) {
        throw new Error("missing-weekdays");
      }
      const body = {
        name: name.trim(),
        earnPercent: ep,
        startAt: startIso,
        endAt: endIso,
        recurrence,
        weekdays: recurrence === "weekly" ? weekdays : [],
        dailyStart: repeating && !allDay ? dailyStart : null,
        dailyEnd: repeating && !allDay ? dailyEnd : null,
        isActive,
      };
      if (isEdit && campaign) {
        return updatePointCampaign(campaign.id, body);
      }
      return createPointCampaign(body);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: adminKeys.pointCampaigns });
      await qc.invalidateQueries({ queryKey: adminKeys.pointConfig });
      onOpenChange(false);
    },
    onError: async (e) => {
      if (e instanceof Error && e.message === "missing-dates") {
        void showAlert(
          repeating ? "Chọn ngày bắt đầu áp dụng." : "Chọn đủ thời gian bắt đầu và kết thúc.",
          "Thiếu thông tin",
        );
        return;
      }
      if (e instanceof Error && e.message === "missing-weekdays") {
        void showAlert("Chọn ít nhất một thứ trong tuần.", "Thiếu thông tin");
        return;
      }
      void showAlert(axiosMessage(e), "Lỗi");
    },
  });

  const submit = () => {
    const n = name.trim();
    if (!n) {
      void showAlert("Nhập tên campaign.", "Thiếu thông tin");
      return;
    }
    mut.mutate();
  };

  return (
    <Modal.Root state={modal}>
      <Modal.Backdrop>
        <Modal.Container placement="center" size="md" scroll="inside">
          <Modal.Dialog className="max-w-md rounded-2xl border border-black/6 p-0 shadow-xl">
            <Modal.Header className="border-b border-black/6 px-5 py-4">
              <Modal.Heading>
                {isEdit ? "Sửa campaign" : "Tạo campaign"}
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4 px-5 py-4">
              <div className={`${adminFieldStackLoose}`}>
                <Label className={adminLabelClass}>Tên</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={adminInputClass}
                  placeholder="VD: Summer Vibes 2024"
                />
              </div>
              <div className={`${adminFieldStackLoose}`}>
                <Label className={adminLabelClass}>% tích điểm (tối đa 20)</Label>
                <Input
                  type="number"
                  min={0}
                  max={20}
                  step="0.1"
                  value={earnPercent}
                  onChange={(e) => setEarnPercent(e.target.value)}
                  className={adminInputClass}
                />
              </div>
              <div className={`${adminFieldStackLoose}`}>
                <Label className={adminLabelClass}>Lặp lại</Label>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.04] p-1">
                  {RECURRENCE_OPTIONS.map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => setRecurrence(o.value)}
                      className={`rounded-lg px-2 py-2 text-sm font-semibold transition-colors ${recurrence === o.value ? "bg-white text-[#1a3c34] shadow-sm" : "text-foreground/55 hover:text-foreground"}`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-foreground/50">
                  {RECURRENCE_OPTIONS.find((o) => o.value === recurrence)?.hint}
                </p>
              </div>

              {recurrence === "weekly" && (
                <div className={`${adminFieldStackLoose}`}>
                  <Label className={adminLabelClass}>Vào các thứ</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                      const on = weekdays.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            setWeekdays((cur) => (on ? cur.filter((x) => x !== d) : [...cur, d].sort((a, b) => a - b)))
                          }
                          className={`size-10 rounded-full text-sm font-semibold transition-colors ${on ? "bg-[#1a3c34] text-white" : "bg-black/[0.05] text-foreground/60 hover:bg-black/10"}`}
                        >
                          {WEEKDAY_LABELS[d]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {repeating && (
                <div className={`${adminFieldStackLoose}`}>
                  <div className="flex items-center justify-between gap-3">
                    <Label className={adminLabelClass}>Cả ngày</Label>
                    <Switch isSelected={allDay} onChange={setAllDay} className="shrink-0">
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                    </Switch>
                  </div>
                  {!allDay && (
                    <div className="grid grid-cols-2 gap-2">
                      <Input type="time" value={dailyStart} onChange={(e) => setDailyStart(e.target.value)} className={adminInputClass} aria-label="Từ giờ" />
                      <Input type="time" value={dailyEnd} onChange={(e) => setDailyEnd(e.target.value)} className={adminInputClass} aria-label="Đến giờ" />
                    </div>
                  )}
                  <p className="text-xs text-foreground/50">Giờ Việt Nam.</p>
                </div>
              )}

              <div className={`${adminFieldStackLoose}`}>
                <Label className={adminLabelClass}>{repeating ? "Bắt đầu áp dụng từ" : "Bắt đầu"}</Label>
                <Input
                  type="datetime-local"
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                  className={adminInputClass}
                />
              </div>
              <div className={`${adminFieldStackLoose}`}>
                <Label className={adminLabelClass}>
                  {repeating ? "Ngừng áp dụng sau (tuỳ chọn)" : "Kết thúc"}
                </Label>
                <Input
                  type="datetime-local"
                  value={endAt}
                  onChange={(e) => setEndAt(e.target.value)}
                  className={adminInputClass}
                />
                {repeating && !endAt && (
                  <p className="text-xs text-foreground/50">Để trống = lặp lại mãi cho tới khi tắt hoặc xoá.</p>
                )}
              </div>
              <div className="flex items-center justify-between gap-4 rounded-xl border border-black/8 bg-[#fafafa] px-4 py-3">
                <div>
                  <p className="text-sm font-medium">Đang bật</p>
                  <p className="text-xs text-foreground/50">
                    Chỉ áp khi trong khung thời gian và bật.
                  </p>
                </div>
                <Switch
                  isSelected={isActive}
                  onChange={setIsActive}
                  className="shrink-0"
                >
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                </Switch>
              </div>
            </Modal.Body>
            <Modal.Footer className="flex justify-end gap-2 border-t border-black/6 px-5 py-4">
              <Button variant="ghost" onPress={() => onOpenChange(false)}>
                Huỷ
              </Button>
              <Button
                className="bg-[#1a3c34] font-semibold text-white"
                onPress={submit}
                isDisabled={mut.isPending}
              >
                {mut.isPending ? "Đang lưu…" : isEdit ? "Cập nhật" : "Tạo"}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal.Root>
  );
}
