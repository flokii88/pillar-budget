import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { cn, getCurrencySymbol } from '@/lib/utils'
import { useTranslation } from '@/i18n'
import type { SortKey, SortOrder } from '../transactionTableLogic'

interface TransactionTableHeaderProps {
  sortKey: SortKey
  sortOrder: SortOrder
  onSort: (key: SortKey) => void
}

export default function TransactionTableHeader({
  sortKey,
  sortOrder,
  onSort,
}: TransactionTableHeaderProps) {
  const { t } = useTranslation()

  const renderSortHeader = (label: string, key: SortKey, align: 'left' | 'right' = 'left') => {
    const isActive = sortKey === key
    return (
      <button
        type="button"
        onClick={() => onSort(key)}
        className={cn(
          'inline-flex items-center gap-1.5 font-semibold text-xs uppercase tracking-wider transition-colors hover:text-gray-900 dark:hover:text-white',
          isActive ? 'text-primary-600 dark:text-primary-400 font-bold' : 'text-gray-500',
          align === 'right' ? 'ml-auto' : ''
        )}
      >
        <span>{label}</span>
        {isActive ? (
          sortOrder === 'asc' ? (
            <ArrowUp className="w-3.5 h-3.5 text-primary-600" />
          ) : (
            <ArrowDown className="w-3.5 h-3.5 text-primary-600" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-40 hover:opacity-100" />
        )}
      </button>
    )
  }

  return (
    <thead>
      <tr className="border-b border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/30">
        <th className="text-left px-3 py-3 w-32">{renderSortHeader(t('tx.colDate'), 'date')}</th>
        <th className="text-left px-3 py-3">{renderSortHeader(t('tx.colLabel'), 'libelle_simplifie')}</th>
        <th className="text-left px-3 py-3 w-36">{renderSortHeader(t('tx.colType'), 'type')}</th>
        <th className="text-left px-3 py-3 w-48">{renderSortHeader(t('tx.colCategory'), 'categorie')}</th>
        <th className="text-right px-3 py-3 w-32">
          {renderSortHeader(`${t('tx.colDebit')} (${getCurrencySymbol()})`, 'debit', 'right')}
        </th>
        <th className="text-right px-3 py-3 w-32">
          {renderSortHeader(`${t('tx.colCredit')} (${getCurrencySymbol()})`, 'credit', 'right')}
        </th>
        <th className="text-right px-3 py-3 w-32 text-xs font-semibold text-gray-500 uppercase">
          {t('tx.colActions')}
        </th>
      </tr>
    </thead>
  )
}
