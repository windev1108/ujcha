import type { Metadata } from 'next'
import { fetchProductBySlug } from '@/services/product/api'
import { ProductDetailPageShell } from './components/ProductDetailPageShell'
import { getDisplayName, getDisplayDescription } from '@/lib/product-name'

import { buildMetadata } from '@/lib/seo'

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>
}): Promise<Metadata> {
  const { slug, locale } = await params

  try {
    const product = await fetchProductBySlug(slug, locale)
    const image = product.imageUrls?.[0]
    const price = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
      Number(product.price),
    )
    const displayName = getDisplayName(product, locale)
    const description =
      getDisplayDescription(product, locale) ||
      `${displayName} — ${price}. Đặt hàng tại UjCha, matcha & đồ uống thủ công chất lượng cao.`

    return buildMetadata({
      title: displayName,
      description,
      path: `/menu/${slug}`,
      images: image ? [{ url: image, width: 800, height: 800, alt: displayName }] : undefined,
    })
  } catch {
    return buildMetadata({
      title: 'Sản phẩm',
      description: 'Khám phá matcha & đồ uống thủ công tại UjCha.',
      path: `/menu/${slug}`,
    })
  }
}

export default function ProductDetailPage() {
  return <ProductDetailPageShell />
}
