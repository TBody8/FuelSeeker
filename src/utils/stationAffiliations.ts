import { isCostcoStation } from './costcoPricing'
import type { Station } from '../types'

export interface StationAffiliation {
  type: 'costco' | 'cooperative' | 'bonarea' | 'carrefour' | 'alcampo' | 'leclerc' | 'eroski'
  badgeText: string
  note: string
  badgeClass: string
  textClass: string
}

/**
 * Identifica la afiliación de una estación a partir de su marca y dirección.
 * Todas las notas y distintivos son informativos y evitan garantías o porcentajes
 * promocionales no verificados.
 */
export function getStationAffiliation(brand: string, address: string = '', id?: string, source?: Station['priceSource']): StationAffiliation | null {
  const b = (brand || '').toUpperCase()
  const a = (address || '').toUpperCase()

  if (isCostcoStation(brand, address, id)) {
    return {
      type: 'costco',
      badgeText: source ? 'Socio Costco · Telegram' : 'Socio Costco · estimado',
      note: source
        ? `Precio de socio publicado el ${new Date(source.publishedAt).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' })}. Fuente: @costco_gasolineras, canal no oficial. Requiere membresía.`
        : 'Precio de socio estimado, no publicado por Costco: 0,010 €/L por debajo del mínimo local (mismo municipio o 12 km); sin referencias, se usa la provincia o un descuento orientativo del 10,5 % en gasolina y 11 % en gasóleo. Requiere membresía.',
      badgeClass: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
      textClass: 'text-emerald-800 dark:text-emerald-300',
    }
  }

  if (
    b.includes('COOP') ||
    b.includes('COOPERATIVA') ||
    b.includes('S. COOP') ||
    b.includes('S.COOP') ||
    b.includes('AGRÍCOLA') ||
    b.includes('AGRICOLA') ||
    b.includes('AGRARIA') ||
    a.includes('COOPERATIVA')
  ) {
    return {
      type: 'cooperative',
      badgeText: 'Cooperativa / Socios',
      note: '* Estación de cooperativa: precios de socio (puede requerir membresía local).',
      badgeClass: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
      textClass: 'text-emerald-800 dark:text-emerald-300',
    }
  }

  if (b.includes('BONAREA') || b.includes('BONÀREA')) {
    return {
      type: 'bonarea',
      badgeText: 'bonÀrea',
      note: '* Red bonÀrea: ventajas y condiciones directas con Tarjeta o App bonÀrea.',
      badgeClass: 'bg-blue-100 text-blue-900 dark:bg-blue-950/60 dark:text-blue-200',
      textClass: 'text-blue-800 dark:text-blue-300',
    }
  }

  if (b.includes('CARREFOUR')) {
    return {
      type: 'carrefour',
      badgeText: 'Club Carrefour',
      note: '* Programa de fidelización Club Carrefour: acumulación y ventajas según condiciones vigentes.',
      badgeClass: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200',
      textClass: 'text-sky-800 dark:text-sky-300',
    }
  }

  if (b.includes('ALCAMPO') || b.includes('SIMPLY')) {
    return {
      type: 'alcampo',
      badgeText: 'Club Alcampo',
      note: '* Ventajas o promociones al repostar con la tarjeta Club Alcampo.',
      badgeClass: 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200',
      textClass: 'text-rose-800 dark:text-rose-300',
    }
  }

  if (b.includes('LECLERC') || b.includes('E.LECLERC')) {
    return {
      type: 'leclerc',
      badgeText: 'Tarjeta E.Leclerc',
      note: '* Bonificación con tarjeta de fidelidad E.Leclerc.',
      badgeClass: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200',
      textClass: 'text-indigo-800 dark:text-indigo-300',
    }
  }

  if (b.includes('EROSKI')) {
    return {
      type: 'eroski',
      badgeText: 'Eroski Club',
      note: '* Ventajas y ahorro al repostar con tarjeta Eroski Club / Travel Club.',
      badgeClass: 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200',
      textClass: 'text-red-800 dark:text-red-300',
    }
  }

  return null
}
