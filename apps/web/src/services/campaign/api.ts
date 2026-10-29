import { api } from '@/config/server'

export interface ActiveCampaign {
  id: string
  name: string
  earnPercent: string
  baseEarnPercent: string
  pointRate: number
  startAt: string
  /** Với campaign lặp lại: lúc kết thúc đợt đang chạy (hết hôm nay / hết khung giờ). */
  endAt: string
  recurrence?: 'none' | 'daily' | 'weekly'
  /** 1 = Thứ 2 … 7 = Chủ nhật */
  weekdays?: number[]
  dailyStart?: string | null
  dailyEnd?: string | null
}

export async function fetchActiveCampaign(): Promise<ActiveCampaign | null> {
  const { data } = await api.get<ActiveCampaign | null>('/campaigns/active')
  return data
}
