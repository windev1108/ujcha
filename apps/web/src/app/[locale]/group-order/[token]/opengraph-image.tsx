import { ImageResponse } from 'next/og'
import { env } from '@/config/env'
import type { GroupOrderState } from '@/services/group-order/api'

export const alt = 'Đặt đơn nhóm cùng UjCha'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const revalidate = 300

async function fetchGroup(token: string): Promise<GroupOrderState | null> {
  try {
    const res = await fetch(`${env.API_URL}/group-orders/${token}`, { next: { revalidate: 300 } })
    return res.ok ? ((await res.json()) as GroupOrderState) : null
  } catch {
    return null
  }
}

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const go = await fetchGroup(token)
  const host = go?.participants.find((p) => p.isHost)?.name
  const members = go?.participants.length ?? 0

  return new ImageResponse(
    (
      <div
        style={{
          background: '#1a3c34',
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '72px 80px',
          fontFamily: 'ui-sans-serif, system-ui, sans-serif',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: '-160px',
            right: '-120px',
            width: '560px',
            height: '560px',
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(153,214,179,0.18) 0%, transparent 70%)',
          }}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '16px',
              background: 'rgba(255,255,255,0.10)',
              border: '1.5px solid rgba(255,255,255,0.16)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div style={{ width: '26px', height: '26px', borderRadius: '50%', background: '#99d6b3' }} />
          </div>
          <span style={{ fontSize: '34px', fontWeight: 700, color: '#ffffff', letterSpacing: '-1px' }}>UjCha</span>
          <span
            style={{
              marginLeft: '8px',
              padding: '8px 18px',
              borderRadius: '999px',
              background: 'rgba(153,214,179,0.18)',
              color: '#99d6b3',
              fontSize: '18px',
              fontWeight: 600,
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
            }}
          >
            Đơn nhóm
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: '30px', color: 'rgba(255,255,255,0.72)', marginBottom: '16px' }}>
            {host ? `${host} mời bạn cùng đặt món` : 'Bạn được mời cùng đặt món'}
          </div>
          <div style={{ fontSize: '76px', fontWeight: 700, color: '#ffffff', letterSpacing: '-2px', lineHeight: 1.05 }}>
            Càng đông càng rẻ!
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: '24px', color: 'rgba(255,255,255,0.6)' }}>
            {members > 0 ? `${members} người đã tham gia · giảm giá theo số người` : 'Giảm giá theo số người tham gia'}
          </span>
          <span
            style={{
              padding: '18px 36px',
              borderRadius: '999px',
              background: '#ffffff',
              color: '#1a3c34',
              fontSize: '26px',
              fontWeight: 700,
            }}
          >
            Tham gia ngay →
          </span>
        </div>
      </div>
    ),
    { ...size },
  )
}
