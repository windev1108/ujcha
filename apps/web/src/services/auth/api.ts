import { api } from "@/config/server";
import type { AuthTokensResponse, SessionDevice } from "./types";

export async function postSendOtp(body: { phone: string; countryCode?: string; purpose?: 'register' | 'reset' }): Promise<{ smsLogId?: string }> {
  const { data } = await api.post<{ smsLogId?: string }>("/auth/send-otp", body);
  return data;
}

export async function getSmsStatus(id: string): Promise<{ status: string }> {
  const { data } = await api.get<{ status: string }>(`/sms/status/${id}`);
  return data;
}

export async function postRegister(body: {
  phone: string;
  name: string;
  password: string;
  code: string;
  deviceId: string;
  countryCode?: string;
  refPhone?: string;
}): Promise<AuthTokensResponse> {
  const { data } = await api.post<AuthTokensResponse>("/auth/register", body);
  return data;
}

export async function postLogin(body: {
  phone: string;
  countryCode?: string;
  password: string;
  deviceId: string;
}): Promise<AuthTokensResponse> {
  const { data } = await api.post<AuthTokensResponse>("/auth/login", body);
  return data;
}

export async function postResetPassword(body: {
  phone: string;
  countryCode?: string;
  code: string;
  newPassword: string;
}): Promise<void> {
  await api.post("/auth/reset-password", body);
}

export async function getMe(): Promise<{ user: AuthTokensResponse["user"] }> {
  const { data } = await api.get<{ user: AuthTokensResponse["user"] }>("/auth/me");
  return data;
}

export async function changePassword(body: { currentPassword?: string; newPassword: string }): Promise<void> {
  await api.post("/auth/change-password", body);
}

export async function getSessions(deviceId: string): Promise<{ sessions: SessionDevice[] }> {
  const { data } = await api.get<{ sessions: SessionDevice[] }>("/auth/sessions", {
    params: { deviceId },
  });
  return data;
}

export async function deleteSession(id: string): Promise<void> {
  await api.delete(`/auth/sessions/${id}`);
}
