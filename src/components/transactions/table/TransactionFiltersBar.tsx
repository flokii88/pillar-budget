import { Filter, Plus, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { BudgetCategory, BudgetType } from '@/lib/types'
import { useTranslation, translateType } from '@/i18n'

interface TransactionFiltersBarProps {
  search: string
  typeFilter: string
  catFilter: string
  types: readonly BudgetType[]
  categories: readonly BudgetCategory[]
  isAdding: boolean
  onSearchChange: (val: string) => void
  onTypeFilterChange: (val: string) => void
  onCatFilterChange: (val: string) => void
  onClearFilters: () => void
  onToggleAdd: () => void
}

export default function TransactionFiltersBar({
  search,
  typeFilter,
  catFilter,
  types,
  categories,
  isAdding,
  onSearchChange,
  onTypeFilterChange,
  onCatFilterChange,
  onClearFilters,
  onToggleAdd,
}: TransactionFiltersBarProps) {
  const { t } = useTranslation()

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative flex-1 min-w-[200px]">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          className="input pl-9"
          placeholder={t('tx.searchPlaceholder')}
          value={search}
          onChange={e => onSearchChange(e.target.value)}
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="absolute right-3 top-1/2 -translate-y-1/2"
          >
            <X className="w-3 h-3 text-gray-400" />
          </button>
        )}
      </div>

      {/* 1. FILTRE TYPE PLACÉ AVANT CATÉGORIE */}
      <select
        className="input w-auto min-w-[130px]"
        value={typeFilter}
        onChange={e => onTypeFilterChange(e.target.value)}
      >
        <option value="">{t('tx.allTypes')}</option>
        {types.map(tp => (
          <option key={tp.id} value={tp.nom}>
            {translateType(tp.nom)}
          </option>
        ))}
      </select>

      {/* 2. FILTRE CATÉGORIE */}
      <select
        className="input w-auto min-w-[160px]"
        value={catFilter}
        onChange={e => onCatFilterChange(e.target.value)}
      >
        <option value="">{t('tx.allCategories')}</option>
        {categories
          .filter(c => !typeFilter || c.types.includes(typeFilter))
          .map(c => (
            <option key={c.id} value={c.nom}>
              {c.nom}
            </option>
          ))}
      </select>

      {(typeFilter || catFilter || search) && (
        <button type="button" onClick={onClearFilters} className="btn-secondary text-xs">
          <Filter className="w-3 h-3" /> {t('tx.clearFilters')}
        </button>
      )}

      <button
        type="button"
        onClick={onToggleAdd}
        className={cn(isAdding ? 'btn-secondary' : 'btn-primary', 'text-xs')}
      >
        {isAdding ? (
          <>
            <X className="w-3.5 h-3.5" /> {t('tx.closeQuickAdd')}
          </>
        ) : (
          <>
            <Plus className="w-3.5 h-3.5" /> {t('tx.quickAdd')}
          </>
        )}
      </button>
    </div>
  )
}
