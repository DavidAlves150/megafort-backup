'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion } from 'framer-motion'
import { Save, Loader2, DollarSign, Package, Tag, Layers, ArrowLeft, Plus, Minus, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { MediaUpload } from './MediaUpload'
import { produtoSchema, type ProdutoSchema, type ProdutoInput, type ProductVariationSchema, type ProductVariationOptionSchema } from '@/lib/validations'
import { slugify, formatCurrency, calcLucroPotencial } from '@/lib/utils'
import { Categoria, Marca, Produto, ProductVariation, ProductVariationOption, ProductStockVariation } from '@/types'
import toast from 'react-hot-toast'
import Link from 'next/link'

const TAMANHOS = ['PP','P','M','G','GG','EGG','34','36','38','40','42','44']

interface Props { produto?: Produto }

function Section({ icon: Icon, title, children }: any) {
  return <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
    <h2 className="font-display text-foreground text-lg tracking-widest flex items-center gap-2">
      <Icon size={16} className="text-[var(--brand-primary)]" />{title}
    </h2>{children}
  </div>
}

export function ProductForm({ produto }: Props) {
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [marcas,     setMarcas]     = useState<Marca[]>([])
  const [imgUrls,    setImgUrls]    = useState<string[]>([])
  const [vidUrls,    setVidUrls]    = useState<string[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [mediaUploading, setMediaUploading] = useState(false)
  const router  = useRouter()
  const supabase = createClient()
  const isEdit   = !!produto

  const { register, handleSubmit, control, watch, setValue, getValues, formState: { errors, isSubmitting } } = useForm<ProdutoInput, unknown, ProdutoSchema>({
    resolver: zodResolver(produtoSchema),
    defaultValues: produto ? {
      nome: produto.nome, descricao: produto.descricao || '', descricao_curta: produto.descricao_curta || '',
      preco_compra: produto.preco_compra, preco_venda: produto.preco_venda,
      preco_promocional: produto.preco_promocional ?? undefined,
      sku: produto.sku || '',
      estoque: produto.estoque,
      categoria_id: produto.categoria_id ?? undefined, marca_id: produto.marca_id ?? undefined,
      em_destaque: produto.em_destaque, em_promocao: produto.em_promocao, ativo: produto.ativo,
    } : { nome:'', descricao:'', descricao_curta:'', preco_compra:0, preco_venda:0, em_destaque:false, em_promocao:false, ativo:true, variacoes: [] },
  })

  const wNome    = watch('nome')
  const wCompra  = watch('preco_compra') || 0
  const wVenda   = watch('preco_venda')  || 0
  const wVariacoes = watch('variacoes') || []
  
  // Calcular estoque total das variações
  const wEstoque = wVariacoes.reduce((total, v) => {
    return total + (v.opcoes?.reduce((sum, o) => sum + (Number(o.estoque) || 0), 0) || 0)
  }, 0) || (wVariacoes.length === 0 ? (watch('estoque') || 0) : 0)
  
  const lucro    = calcLucroPotencial(wCompra, wVenda, wEstoque)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [cats, mrcs, images, videos, variations, stocks] = await Promise.all([
          supabase.from('categorias').select('*').eq('ativa', true).order('ordem'),
          supabase.from('marcas').select('*').eq('ativa', true).order('nome'),
          produto ? supabase.from('product_images').select('url').eq('produto_id', produto.id).order('ordem') : Promise.resolve({ data: [], error: null }),
          produto ? supabase.from('product_videos').select('url').eq('produto_id', produto.id).order('ordem') : Promise.resolve({ data: [], error: null }),
          produto ? supabase.from('product_variations').select('id,nome,ordem,opcoes:product_variation_options(id,valor,ordem)').eq('produto_id', produto.id).order('ordem') : Promise.resolve({ data: [], error: null }),
          produto ? supabase.from('product_stock_variations').select('option_id,estoque').eq('produto_id', produto.id) : Promise.resolve({ data: [], error: null }),
        ])
        for (const result of [cats, mrcs, images, videos, variations, stocks]) {
          if (result.error) throw result.error
        }
        if (!active) return
        setCategorias(cats.data || [])
        setMarcas(mrcs.data || [])
        setImgUrls((images.data || []).map(d => d.url))
        setVidUrls((videos.data || []).map(d => d.url))
        setValue('variacoes', (variations.data || []).map(v => ({
          id: v.id, nome: v.nome,
          opcoes: [...v.opcoes].sort((a, b) => a.ordem - b.ordem).map(o => ({
            id: o.id, valor: o.valor,
            estoque: stocks.data?.find(s => s.option_id === o.id)?.estoque ?? 0,
          })),
        })))
        setLoaded(true)
      } catch {
        if (active) setLoadError(true)
      }
    }
    load()
    return () => { active = false }
  }, [produto?.id])

  const onSubmit = async (data: ProdutoSchema) => {
    if (!loaded || mediaUploading) return
    try {
      const slug   = slugify(data.nome)
      
      // Calcular o estoque total somando as variações (se houver)
      let estoqueTotal = data.variacoes?.length ? 0 : data.estoque
      if (data.variacoes && data.variacoes.length > 0) {
        data.variacoes.forEach(v => {
          v.opcoes.forEach(o => {
            estoqueTotal += Number(o.estoque) || 0
          })
        })
      }

      const { variacoes, ...produtoData } = data

      const payload = {
        ...produtoData,
        slug,
        estoque: estoqueTotal,
        preco_promocional: data.preco_promocional || null,
        categoria_id: data.categoria_id || null,
        marca_id: data.marca_id || null,
      }

      const { error } = await supabase.rpc('vibe_save_product', {
        p_id: produto?.id ?? null,
        p_expected_updated_at: produto?.atualizado_em ?? null,
        p_data: payload,
        p_images: imgUrls,
        p_videos: vidUrls,
        p_variations: variacoes || [],
      })
      if (error) throw error

      toast.success(isEdit ? 'Produto atualizado!' : 'Produto cadastrado!')
      router.push('/admin/produtos')
      router.refresh()
    } catch (err: any) {
      toast.error(err.message || 'Erro ao salvar produto.')
    }
  }

  const Input = ({ name, label, type = 'text', placeholder = '', step }: any) => (
    <div>
      <label className="form-label">{label}</label>
      <input {...register(name, type === 'number' ? { valueAsNumber: true } : {})}
        type={type} step={step} placeholder={placeholder} className="form-input" />
      {(errors as any)[name] && <p className="form-error">{(errors as any)[name]?.message}</p>}
    </div>
  )


  if (loadError) return <p role="alert" className="p-6 text-red-700">Não foi possível carregar os dados do produto. Recarregue a página antes de editar.</p>
  if (!loaded) return <p role="status" className="p-6">Carregando produto...</p>

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5 max-w-3xl pb-10">
      <div className="flex items-center gap-3 mb-6">
        <Link href="/admin/produtos" className="w-9 h-9 flex items-center justify-center rounded-xl bg-muted text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={16} />
        </Link>
        <div>
          <h1 className="font-display text-foreground text-2xl md:text-3xl tracking-widest">
            {isEdit ? 'EDITAR PRODUTO' : 'NOVO PRODUTO'}
          </h1>
          {isEdit && <p className="font-body text-[var(--brand-primary)] text-sm truncate">{produto?.nome}</p>}
        </div>
      </div>

      {/* Basic info */}
      <Section icon={Tag} title="INFORMAÇÕES">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="form-label">Nome do Produto *</label>
            <input {...register('nome')} placeholder="Ex: Whey Protein Growth 900g" className="form-input" />
            {errors.nome && <p className="form-error">{errors.nome.message}</p>}
            {wNome && <p className="font-mono text-muted-foreground text-xs mt-1">slug: /produto/{slugify(wNome)}</p>}
          </div>
          <div>
            <label className="form-label">Categoria</label>
            <select {...register('categoria_id')} className="form-input">
              <option value="">Sem categoria</option>
              {categorias.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label className="form-label">Marca</label>
            <select {...register('marca_id')} className="form-input">
              <option value="">Sem marca</option>
              {marcas.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          </div>
          <div>
            <label className="form-label">SKU / Código</label>
            <input {...register('sku')} placeholder="Ex: WP-GROWTH-900" className="form-input" />
          </div>
          <div className="sm:col-span-2">
            <label className="form-label">Descrição Curta</label>
            <input {...register('descricao_curta')} placeholder="Ex: 25g de proteína por dose, sabor Baunilha" className="form-input" />
          </div>
          <div className="sm:col-span-2">
            <label className="form-label">Descrição Completa</label>
            <textarea {...register('descricao')} rows={4} placeholder="Detalhes completos do produto..." className="form-input resize-none" />
          </div>
        </div>
      </Section>

      {/* Pricing + Stock */}
      <Section icon={DollarSign} title="PREÇO E ESTOQUE">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-4">
          <div>
            <label htmlFor="preco_compra" className="form-label">Preço de Compra *</label>
            <div className="price-field">
              <span aria-hidden="true" className="shrink-0 text-[var(--brand-primary)] text-sm font-bold">R$</span>
              <input id="preco_compra" {...register('preco_compra', { valueAsNumber: true })} type="number" step="0.01" min="0" placeholder="0,00" className="min-w-0 flex-1 bg-transparent outline-none" />
            </div>
            {errors.preco_compra && <p className="form-error">{errors.preco_compra.message}</p>}
          </div>
          <div>
            <label htmlFor="preco_venda" className="form-label">Preço de Venda *</label>
            <div className="price-field">
              <span aria-hidden="true" className="shrink-0 text-[var(--brand-primary)] text-sm font-bold">R$</span>
              <input id="preco_venda" {...register('preco_venda', { valueAsNumber: true })} type="number" step="0.01" min="0.01" placeholder="0,00" className="min-w-0 flex-1 bg-transparent outline-none" />
            </div>
            {errors.preco_venda && <p className="form-error">{errors.preco_venda.message}</p>}
          </div>
          <div>
            <label htmlFor="preco_promocional" className="form-label">Preço Promocional</label>
            <div className="price-field">
              <span aria-hidden="true" className="shrink-0 text-red-400 text-sm font-bold">R$</span>
              <input id="preco_promocional" {...register('preco_promocional', { valueAsNumber: true })} type="number" step="0.01" min="0" placeholder="0,00" className="min-w-0 flex-1 bg-transparent outline-none" />
            </div>
          </div>
          {wVariacoes.length === 0 && <div><label htmlFor="estoque" className="form-label">Estoque disponível</label><input id="estoque" type="number" min="0" step="1" {...register('estoque', { valueAsNumber: true })} className="form-input" />{errors.estoque && <p className="form-error">{errors.estoque.message}</p>}</div>}
          <div className="col-span-full">
            <div className="flex items-center justify-between mb-2">
              <label className="form-label mb-0">Controle de Estoque por Tamanho (Sapatos / Roupas)</label>
              <button type="button" onClick={() => {
                const current = getValues('variacoes') || []
                setValue('variacoes', [...current, { nome: 'Tamanho', opcoes: [{ valor: '35', estoque: 0 }] }])
              }} className="text-xs text-[var(--brand-primary)] hover:underline flex items-center gap-1">
                <Plus size={14} /> Adicionar Grade de Tamanhos
              </button>
            </div>
            
            <Controller control={control} name="variacoes" render={({ field }) => {
              const variacoes = field.value || []
              if (variacoes.length === 0) {
                return (
                  <div className="p-4 bg-muted/30 border border-border rounded-xl text-center">
                    <p className="text-muted-foreground text-sm mb-2">Nenhuma grade de tamanho cadastrada para este produto.</p>
                    <button type="button" onClick={() => field.onChange([{ nome: 'Tamanho', opcoes: [{ valor: '35', estoque: 10 }, { valor: '36', estoque: 10 }, { valor: '37', estoque: 10 }] }])}
                      className="px-4 py-2 bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border border-[var(--brand-primary)]/30 rounded-lg text-xs font-semibold hover:bg-[var(--brand-primary)]/20 transition-all">
                      + Adicionar Grade Padrão (Ex: 34 ao 44)
                    </button>
                  </div>
                )
              }
              return (
                <div className="space-y-4">
                  {variacoes.map((v, vIndex) => (
                    <div key={vIndex} className="p-4 bg-muted/20 border border-border rounded-xl space-y-3">
                      <div className="flex items-center justify-between">
                        <input value={v.nome} onChange={e => {
                          const updated = [...variacoes]
                          updated[vIndex].nome = e.target.value
                          field.onChange(updated)
                        }} className="form-input max-w-xs text-sm font-bold" placeholder="Nome da Variação (Ex: Tamanho)" />
                        <button type="button" onClick={() => {
                          const updated = variacoes.filter((_, i) => i !== vIndex)
                          field.onChange(updated)
                        }} className="text-red-400 hover:text-red-500 p-1">
                          <Trash2 size={16} />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {v.opcoes.map((op, oIndex) => (
                          <div key={oIndex} className="flex items-center gap-2 bg-card p-2 border border-border rounded-lg">
                            <input value={op.valor} onChange={e => {
                              const updated = [...variacoes]
                              updated[vIndex].opcoes[oIndex].valor = e.target.value
                              field.onChange(updated)
                            }} className="w-16 bg-transparent text-sm font-bold text-center border-b border-border focus:outline-none focus:border-[var(--brand-primary)]" placeholder="Tam" />
                            <div className="flex-1">
                              <span className="text-[10px] text-muted-foreground block">Qtd</span>
                              <input type="number" min="0" value={op.estoque} onChange={e => {
                                const updated = [...variacoes]
                                updated[vIndex].opcoes[oIndex].estoque = parseInt(e.target.value) || 0
                                field.onChange(updated)
                              }} className="w-full bg-transparent text-sm font-bold focus:outline-none text-[var(--brand-primary)]" />
                            </div>
                            <button type="button" onClick={() => {
                              const updated = [...variacoes]
                              updated[vIndex].opcoes = updated[vIndex].opcoes.filter((_, i) => i !== oIndex)
                              field.onChange(updated)
                            }} className="text-muted-foreground hover:text-red-400">
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))}
                      </div>

                      <button type="button" onClick={() => {
                        const updated = [...variacoes]
                        updated[vIndex].opcoes.push({ valor: '', estoque: 0 })
                        field.onChange(updated)
                      }} className="text-xs text-[var(--brand-primary)] hover:underline flex items-center gap-1 mt-2">
                        <Plus size={12} /> Adicionar Opção / Tamanho
                      </button>
                    </div>
                  ))}
                </div>
              )
            }} />
          </div>
        </div>

        {/* Profit preview */}
        {wVenda > 0 && wCompra >= 0 && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
            className="grid grid-cols-3 gap-3 p-4 bg-[var(--brand-primary)]/5 border border-[var(--brand-primary)]/20 rounded-xl mt-2">
            <div className="text-center">
              <div className="font-body text-muted-foreground text-xs uppercase tracking-wider">Lucro/unid.</div>
              <div className={`font-display text-lg mt-0.5 ${lucro.lucroUnitario >= 0 ? 'text-[var(--brand-primary)]' : 'text-red-500'}`}>
                {formatCurrency(lucro.lucroUnitario)}
              </div>
            </div>
            <div className="text-center">
              <div className="font-body text-muted-foreground text-xs uppercase tracking-wider">Margem</div>
              <div className={`font-display text-lg mt-0.5 ${lucro.margemPercent >= 0 ? 'text-[var(--brand-primary)]' : 'text-red-500'}`}>
                {lucro.margemPercent.toFixed(1)}%
              </div>
            </div>
            <div className="text-center">
              <div className="font-body text-muted-foreground text-xs uppercase tracking-wider">Lucro total</div>
              <div className={`font-display text-lg mt-0.5 ${lucro.lucroTotal >= 0 ? 'text-[var(--brand-primary)]' : 'text-red-500'}`}>
                {formatCurrency(lucro.lucroTotal)}
              </div>
            </div>
          </motion.div>
        )}
      </Section>

      {/* Media */}
      <Section icon={Package} title="FOTOS E VÍDEOS">
        <p className="mb-4 text-sm text-muted-foreground">Cadastre cada modelo como um produto separado. Use as fotos para mostrar os detalhes deste modelo.</p>
        <MediaUpload
          images={imgUrls} videos={vidUrls}
          onImagesChange={setImgUrls} onVideosChange={setVidUrls}
          onUploadingChange={setMediaUploading}
        />
      </Section>

      {/* Settings */}
      <Section icon={Layers} title="CONFIGURAÇÕES">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
          {([
            ['ativo', 'Produto Ativo', 'Visível na loja'],
            ['em_destaque', 'Em Destaque', 'Aparece na home'],
            ['em_promocao', 'Em Promoção', 'Usa preço promocional'],
          ] as const).map(([name, label, description]) => (
            <Controller key={name} name={name} control={control} render={({ field }) => (
              <button type="button" role="switch" aria-checked={!!field.value} aria-label={label}
                onClick={() => field.onChange(!field.value)}
                className="flex items-center gap-3 rounded-xl bg-muted/50 p-3 text-left">
                <span aria-hidden="true" className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${field.value ? 'bg-[var(--brand-primary)]' : 'bg-muted ring-1 ring-inset ring-border'}`}>
                  <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${field.value ? 'translate-x-5' : 'translate-x-0'}`} />
                </span>
                <span className="min-w-0">
                  <span className="block font-body text-sm font-semibold text-foreground">{label}</span>
                  <span className="block font-body text-xs text-muted-foreground">{description}</span>
                </span>
              </button>
            )} />
          ))}
        </div>
      </Section>

      {/* Submit */}
      <div className="flex gap-3">
        <button type="submit" disabled={isSubmitting || mediaUploading}
          className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-8 py-4 bg-[var(--brand-button)] text-black font-display text-lg tracking-widest rounded-xl hover:opacity-90 disabled:opacity-60 transition-all shadow-neon-sm">
          {isSubmitting ? <Loader2 size={20} className="animate-spin" /> : <Save size={20} />}
          {isSubmitting ? 'SALVANDO...' : isEdit ? 'ATUALIZAR' : 'CADASTRAR'}
        </button>
        <Link href="/admin/produtos"
          className="px-6 py-4 bg-muted border border-border text-foreground font-display tracking-widest rounded-xl hover:border-border/50 transition-all text-center">
          CANCELAR
        </Link>
      </div>
    </form>
  )
}
