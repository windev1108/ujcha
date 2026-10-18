import { api } from "@/config/server";

export type SmsStatus = "mock" | "queued" | "sent" | "delivered" | "failed";

export type SmsLogItem = {
  id: string;
  phone: string;
  message: string;
  textbeeId: string | null;
  status: SmsStatus | string;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
};

export type SmsLogsResponse = {
  items: SmsLogItem[];
  total: number;
  /** Số bản ghi theo trạng thái (theo filter SĐT, không theo filter status). */
  stats: Record<string, number>;
};

export async function fetchSmsLogs(params: {
  page?: number;
  limit?: number;
  phone?: string;
  status?: SmsStatus;
}): Promise<SmsLogsResponse> {
  const { data } = await api.get<SmsLogsResponse>("/admin/sms", { params });
  return data;
}