import { ProdutoPublico as Produto } from '@/types'
import { getPrecoAtual, formatCurrency } from './index'

const DEFAULT_WA = '5598985916645'

export function getWhatsApp(): string {
  return process.env.NEXT_PUBLIC_WHATSAPP || DEFAULT_WA
}

export function buildWhatsAppLink(produto: Produto): string {
  const preco = formatCurrency(getPrecoAtual(produto))
  const descricao = produto.descricao?.trim() || produto.descricao_curta?.trim()
  const capa = produto.imagens?.filter(imagem => imagem.url?.trim())
    .sort((a, b) => a.ordem - b.ordem)[0]?.url
  const pagina = new URL(`/produto/${encodeURIComponent(produto.slug)}`, window.location.origin)
  const msg = [
    `Olá! Tenho interesse no produto *${produto.nome.trim()}* que vi no catálogo da VIBE FITNESS.`,
    descricao,
    `Preço: ${preco}`,
    capa ? `Foto do produto: ${new URL(capa, pagina).href}` : `Ver produto: ${pagina.href}`,
    'Gostaria de mais informações.',
  ].filter(Boolean).join('\n\n')
  return `https://wa.me/${getWhatsApp()}?text=${encodeURIComponent(msg)}`
}

export function buildWhatsAppGeneral(): string {
  return `https://wa.me/${getWhatsApp()}`
}

/** Registra o clique e abre WhatsApp */
export function trackAndOpenWhatsApp(produto: Produto): void {
  // Track assíncrono — não bloqueia a abertura
  fetch('/api/track-click', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ produto_id: produto.id, tipo: 'whatsapp' }),
  }).catch(() => {})

  window.open(buildWhatsAppLink(produto), '_blank', 'noopener,noreferrer')
}
