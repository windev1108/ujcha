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

export interface PointConfigPublic {
  earnPercent: string
  pointRate: number
}

export interface PromotionsData {
  campaign: ActiveCampaign | null
  pointConfig: PointConfigPublic | null
}

export async function fetchPromotions(): Promise<PromotionsData> {
  const { data } = await api.get<PromotionsData>('/promotions')
  return data
}
