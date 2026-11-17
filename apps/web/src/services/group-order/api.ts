import { api } from '@/config/server'

export type GroupOrderStatus = 'collecting' | 'locked' | 'completed' | 'cancelled'
export type GroupPaymentMode = 'host_pays' | 'split'
export type GroupParticipantPaymentStatus = 'pending' | 'paid'
export type GroupParticipantPaymentType = 'cash' | 'bank_transfer'

export interface GroupOrderItem {
  id: string
  productId: string
  product: { id: string; name: string; nameTranslation?: Record<string, string> | null; imageUrls: string[]; price: string; optionGroups?: unknown }
  quantity: number
  unitPrice: number
  selectedOptions: Record<string, string>
  toppings: Array<{ toppingId: string; name: string; price: number; nameTranslation?: Record<string, string> }>
  note: string | null
  freeUpgrade?: { total: number; upsize: number; topping: number };
}

export interface GroupOrderParticipant {
  id: string
  userId: string | null
  name: string
  avatar: string | null
  isHost: boolean
  isReady: boolean
  paymentStatus: GroupParticipantPaymentStatus
  paymentType: GroupParticipantPaymentType | null
  paymentQrToken: string | null
  paidAt: string | null
  joinedAt: string
  amountDue: number | null;
  /** Tất cả số tiền do backend tính — UI chỉ hiển thị. */
  subtotal: number
  /** Chỉ host: giá trị ly thưởng 0đ trừ vào phần món của host. */
  hostRewardShare: number
  groupDiscountShare: number
  shippingShare: number
  contribution: number
  isEligible: boolean
  freeUpgradeShare?: number | null;
  items: GroupOrderItem[]
}

export interface GroupOrderState {
  id: string
  token: string
  status: GroupOrderStatus
  scheduledDeliveryTime?: string | null
  paymentMode: GroupPaymentMode
  paymentType: 'cash' | 'bank_transfer'
  type: 'delivery' | 'pickup' | 'table'
  shippingFee: number
  shippingFeeMode: 'split' | 'host_pays'
  note: string | null
  expiresAt: string
  createdAt: string
  address: { id: string; fullAddress: string } | null
  table: { id: string; name: string; area: string } | null
  orderId: string | null
  order: { id: string; paymentCode: string; status: string } | null
  pricing: GroupPricing
  /** true khi đơn đã chốt — bảng giá đã lưu, không đổi nữa. */
  pricingFinal: boolean
  participants: GroupOrderParticipant[]
}

export type GroupDiscountType = 'percent' | 'fixed'

export interface GroupDiscountTier {
  id: string
  label: string | null
  minParticipants: number
  minSubtotal: number
  discountType: GroupDiscountType
  discountValue: number
  maxDiscountAmount: number
}

export interface GroupPricing {
  eligibleParticipantCount: number
  itemsSubtotal: number
  groupDiscount: number
  hostRewardDiscount: number
  freeUpgradeDiscount: number
  freeUpgradeName?: string | null;
  shippingFee: number
  finalAmount: number
  appliedTier: Omit<GroupDiscountTier, 'maxDiscountAmount'> | null
  nextTier: {
    tierId: string
    discountType: GroupDiscountType
    discountValue: number
    missingParticipants: number
    missingSubtotal: number
  } | null
  hostReward: {
    enabled: boolean
    eligible: boolean
    minParticipants: number
    minSubtotal: number
    missingParticipants: number
    missingSubtotal: number
    maxRetailPrice: number
    limitReached: boolean
    /** Ly của host đang được tính 0đ trong đơn này. */
    applied: boolean
    amount: number
    itemId: string | null
    productId: string | null
  }
  participants: Array<{
    participantId: string
    isHost: boolean
    isEligible: boolean
    itemsSubtotal: number
    hostRewardShare: number
    groupDiscountShare: number
    shippingShare: number
    contribution: number
    freeUpgradeShare: number
  }>
}

export interface GroupOrderConfig {
  isEnabled: boolean
  expiryMinutes: number
  limitParticipants: number
  discountTiers: GroupDiscountTier[]
  hostReward: { isEnabled: boolean; minParticipants: number; minSubtotal: number; maxRetailPrice: number }
}

export async function createGroupOrder(payload: {
  type: 'delivery' | 'pickup' | 'table'
  paymentMode: 'host_pays' | 'split'
  deviceId?: string
  addressId?: string
  tableId?: string
  pickupTime?: string
  shippingFee?: number
  note?: string
}): Promise<GroupOrderState & { hostSessionToken: string; hostParticipantId?: string }> {
  const { data } = await api.post('/group-orders', payload)
  return data
}

export interface MyGroupOrderSession {
  token: string
  type: 'delivery' | 'pickup' | 'table'
  status: GroupOrderStatus
  expiresAt: string
  paymentMode: GroupPaymentMode
  participantCount: number
}

export async function fetchMyGroupOrderSessions(): Promise<MyGroupOrderSession[]> {
  const { data } = await api.get<MyGroupOrderSession[]>('/group-orders/my')
  return data
}

export async function fetchGroupOrder(token: string): Promise<GroupOrderState> {
  const { data } = await api.get<GroupOrderState>(`/group-orders/${token}`)
  return data
}

export async function joinGroupOrder(
  token: string,
  payload?: { deviceId?: string; guestName?: string },
): Promise<{ sessionToken: string; participantId: string; alreadyJoined: boolean }> {
  const { data } = await api.post(`/group-orders/${token}/join`, payload ?? {})
  return data
}

export async function updateGroupOrderItems(
  token: string,
  sessionToken: string,
  items: Array<{
    productId: string
    quantity: number
    selectedOptions?: Record<string, string>
    toppings?: Array<{ toppingId: string; name: string; price: number; nameTranslation?: Record<string, string> }>
    note?: string
  }>,
): Promise<GroupOrderState> {
  const { data } = await api.put<GroupOrderState>(`/group-orders/${token}/items`, {
    sessionToken,
    items,
  })
  return data
}

export async function markGroupOrderReady(
  token: string,
  sessionToken: string,
): Promise<GroupOrderState> {
  const { data } = await api.post<GroupOrderState>(`/group-orders/${token}/ready`, { sessionToken })
  return data
}

export async function lockGroupOrder(
  token: string,
  sessionToken: string,
): Promise<GroupOrderState> {
  const { data } = await api.post<GroupOrderState>(`/group-orders/${token}/lock`, { sessionToken })
  return data
}

export async function initHostBankTransfer(
  token: string,
  sessionToken: string,
): Promise<GroupOrderState> {
  const { data } = await api.post<GroupOrderState>(`/group-orders/${token}/init-host-bank-transfer`, { sessionToken })
  return data
}

export async function checkoutHostPays(
  token: string,
  sessionToken: string,
  paymentType: 'cash' | 'bank_transfer',
): Promise<{ groupOrder: GroupOrderState; order: unknown }> {
  const { data } = await api.post(`/group-orders/${token}/checkout`, { sessionToken, paymentType })
  return data
}

export async function initSplitPayment(
  token: string,
  sessionToken: string,
  paymentType: 'cash' | 'bank_transfer',
): Promise<GroupOrderState> {
  const { data } = await api.post<GroupOrderState>(`/group-orders/${token}/split-payment`, {
    sessionToken,
    paymentType,
  })
  return data
}

export async function confirmParticipantPaid(
  token: string,
  sessionToken: string,
  participantId: string,
): Promise<GroupOrderState> {
  const { data } = await api.post<GroupOrderState>(`/group-orders/${token}/confirm-paid`, {
    sessionToken,
    participantId,
  })
  return data
}

export async function unlockGroupOrder(
  token: string,
  sessionToken: string,
): Promise<GroupOrderState> {
  const { data } = await api.post<GroupOrderState>(`/group-orders/${token}/unlock`, { sessionToken })
  return data
}

export async function dissolveGroupOrder(
  token: string,
  sessionToken: string,
): Promise<GroupOrderState> {
  const { data } = await api.post<GroupOrderState>(`/group-orders/${token}/dissolve`, { sessionToken })
  return data
}

export async function leaveGroupOrder(
  token: string,
  sessionToken: string,
): Promise<GroupOrderState> {
  const { data } = await api.post<GroupOrderState>(`/group-orders/${token}/leave`, { sessionToken })
  return data
}

export async function kickGroupOrderParticipant(
  token: string,
  sessionToken: string,
  participantId: string,
): Promise<GroupOrderState> {
  const { data } = await api.post<GroupOrderState>(`/group-orders/${token}/kick`, {
    sessionToken,
    participantId,
  })
  return data
}

export async function setGroupOrderFulfillment(
  token: string,
  sessionToken: string,
  payload: {
    type: 'delivery' | 'pickup' | 'table'
    addressId?: string
    inlineAddress?: { fullAddress: string; lat: number; lng: number };
    tableId?: string
    pickupTime?: string
    scheduledDeliveryTime?: string
    shippingFee?: number
    paymentType?: 'cash' | 'bank_transfer'
    shippingFeeMode?: 'split' | 'host_pays'
  },
): Promise<GroupOrderState> {
  const { data } = await api.patch<GroupOrderState>(`/group-orders/${token}/fulfillment`, {
    sessionToken,
    ...payload,
  })
  return data
}

export async function checkoutSplitCash(
  token: string,
  sessionToken: string,
): Promise<{ groupOrder: GroupOrderState; order: unknown }> {
  const { data } = await api.post(`/group-orders/${token}/checkout-split-cash`, { sessionToken })
  return data
}

export async function fetchGroupOrderConfig(): Promise<GroupOrderConfig> {
  const { data } = await api.get<GroupOrderConfig>('/group-orders/config/discount')
  return data
}

// ── Phòng thu tiền (chủ trả) ─────────────────────────────────────────────────

export type GroupCollectionEntryStatus = 'pending' | 'claimed' | 'paid'

export interface GroupCollectionEntry {
  id: string
  participantId: string
  name: string
  amount: number
  code: string
  /** Nội dung chuyển khoản không dấu — đã gắn sẵn vào QR. */
  transferContent: string
  /** Ví điện tử: payload VietQR đã gắn số tiền + nội dung; ngân hàng: null. */
  qrPayload: string | null
  status: GroupCollectionEntryStatus
  claimedAt: string | null
  paidAt: string | null
  /** host: chủ nhóm bấm xác nhận; auto: webhook SePay tự xác nhận. */
  confirmedBy: 'host' | 'auto' | null
}

export type GroupCollectionQrMode = 'per_member' | 'single'

export interface GroupCollection {
  id: string
  bankCode: string
  accountNumber: string
  accountName: string
  /** Ví điện tử: payload QR tĩnh dùng cho link chung; ngân hàng: null. */
  qrPayload: string | null
  /** Chủ nhóm đã nối webhook SePay — tiền vào tự chuyển "Đã nhận". */
  autoConfirm: boolean
  orderPaymentCode: string | null
  totalAmount: number
  collectedAmount: number
  paidCount: number
  entries: GroupCollectionEntry[]
  /** Google Sheet chỉ-xem để gửi cả nhóm; null khi chưa tạo. */
  sheetUrl: string | null
  sheetWithQr: boolean
  /** per_member: QR riêng điền sẵn số tiền; single: 1 QR tài khoản chung, tự nhập số tiền. */
  sheetQrMode: GroupCollectionQrMode
  /** Bảng đã được dọn khỏi Drive (thu xong / quá hạn / đơn huỷ); null khi chưa. */
  sheetDeletedAt: string | null
  updatedAt: string
}

export interface GroupCollectionView {
  canOpen: boolean
  /** Quán đã cấu hình Google Sheets — ẩn nút khi chưa. */
  sheetsEnabled: boolean
  collection: GroupCollection | null
}

export async function fetchGroupCollection(token: string): Promise<GroupCollectionView> {
  const { data } = await api.get<GroupCollectionView>(`/group-orders/${token}/collection`)
  return data
}

export async function openGroupCollection(
  token: string,
  sessionToken: string,
  payload: { bankCode: string; accountNumber: string; accountName: string; walletQr?: string },
): Promise<GroupCollectionView> {
  const { data } = await api.post<GroupCollectionView>(`/group-orders/${token}/collection`, {
    sessionToken,
    ...payload,
  })
  return data
}

export async function claimGroupCollectionEntry(token: string, entryId: string): Promise<GroupCollectionView> {
  const { data } = await api.post<GroupCollectionView>(
    `/group-orders/${token}/collection/entries/${entryId}/claim`,
  )
  return data
}

export async function confirmGroupCollectionEntry(
  token: string,
  sessionToken: string,
  entryId: string,
  paid: boolean,
): Promise<GroupCollectionView> {
  const { data } = await api.post<GroupCollectionView>(
    `/group-orders/${token}/collection/entries/${entryId}/confirm`,
    { sessionToken, paid },
  )
  return data
}

/** Chủ nhóm xoá phòng thu tiền — bảng Google Sheet đi kèm cũng bị xoá. */
export async function deleteGroupCollection(token: string, sessionToken: string): Promise<GroupCollectionView> {
  const { data } = await api.post<GroupCollectionView>(`/group-orders/${token}/collection/delete`, { sessionToken })
  return data
}

export async function publishGroupCollectionSheet(
  token: string,
  sessionToken: string,
  withQr: boolean,
  qrMode?: GroupCollectionQrMode,
): Promise<GroupCollectionView> {
  const { data } = await api.post<GroupCollectionView>(`/group-orders/${token}/collection/sheet`, {
    sessionToken,
    withQr,
    qrMode,
  })
  return data
}

export async function downloadGroupCollectionXlsx(token: string, sessionToken: string): Promise<Blob> {
  const { data } = await api.get<Blob>(`/group-orders/${token}/collection/export`, {
    params: { sessionToken },
    responseType: 'blob',
  })
  return data
}

export interface PayoutProfile {
  bankCode: string
  accountNumber: string
  accountName: string
  hasWalletQr: boolean
  /** Tự xác nhận bằng webhook SePay — cấu hình 1 lần, áp dụng cho mọi đơn nhóm của chủ nhóm. */
  autoConfirm: {
    enabled: boolean
    webhookUrl: string | null
    apiKey: string | null
    lastWebhookAt: string | null
  }
}

export async function fetchMyPayoutProfile(): Promise<PayoutProfile | null> {
  const { data } = await api.get<PayoutProfile | null>(
    '/group-orders/me/payout-profile',
  )
  return data || null
}

export async function fetchHostSession(token: string): Promise<{ sessionToken: string; participantId: string }> {
  const { data } = await api.get<{ sessionToken: string; participantId: string }>(
    `/group-orders/${token}/host-session`,
  )
  return data
}

/** Tạo URL webhook + API key để dán vào SePay. Gọi lại = API key mới (key cũ hết hiệu lực). */
export async function enableAutoConfirm(): Promise<PayoutProfile | null> {
  const { data } = await api.post<PayoutProfile | null>('/group-orders/me/payout-profile/sepay')
  return data
}

export async function disableAutoConfirm(): Promise<PayoutProfile | null> {
  const { data } = await api.delete<PayoutProfile | null>('/group-orders/me/payout-profile/sepay')
  return data
}
