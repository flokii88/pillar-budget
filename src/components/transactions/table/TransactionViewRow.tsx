import { memo } from 'react'
import { Eye, EyeOff, Pencil, Trash2 } from 'lucide-react'
import type { Transaction } from '@/lib/types'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import Badge from '@/components/ui/Badge'
import CategoryBadge from '../CategoryBadge'
import { useTranslation } from '@/i18n'

interface TransactionViewRowProps {
  transaction: Transaction
  onStartEdit: (tx: Transaction) => void
  onToggleIgnore: (tx: Transaction) => void
  onDelete: (id: string) => void
}

function TransactionViewRow({
  transaction: tx,
  onStartEdit,
  onToggleIgnore,
  onDelete,
}: TransactionViewRowProps) {
  const { t } = useTranslation()
  const isIgnored = Boolean(tx.ignore_dashboard)

  return (
    <tr
      onDoubleClick={() => onStartEdit(tx)}
      className={cn(
        'hover:bg-gray-50/80 dark:hover:bg-gray-800/50 transition-colors group cursor-pointer',
        isIgnored ? 'opacity-50 bg-gray-50/50 dark:bg-gray-900/30' : ''
      )}
    >
      <td className="px-3 py-3 text-xs text-gray-500 whitespace-nowrap">
        {formatDate(tx.date)}
      </td>
      <td className="px-3 py-3">
        <div className="flex items-center gap-2">
          <p className="font-medium text-gray-900 dark:text-white truncate max-w-[240px]">
            {tx.libelle_simplifie}
          </p>
          {tx.source === 'bank' && (
            <span className="badge text-[9px] px-1.5 py-0.2 bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300 font-semibold border border-sky-300 dark:border-sky-800 whitespace-nowrap">
              {t('banking.sourceBadge')}
            </span>
          )}
          {isIgnored && (
            <span className="badge text-[9px] px-1.5 py-0.2 bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300 font-semibold border border-amber-300 dark:border-amber-800 whitespace-nowrap">
              {t('tx.ignoredFromDashboard')}
            </span>
          )}
        </div>
        {tx.libelle_operation && tx.libelle_operation !== tx.libelle_simplifie && (
          <p className="text-[11px] text-gray-400 truncate max-w-[240px] hidden sm:block">
            {tx.libelle_operation}
          </p>
        )}
      </td>
      <td className="px-3 py-3">
        <Badge type={tx.type} />
      </td>
      <td className="px-3 py-3">
        <CategoryBadge categorie={tx.categorie} />
      </td>
      <td className="px-3 py-3 text-right">
        {tx.debit > 0 && (
          <span className={cn('font-semibold text-red-600 dark:text-red-400', isIgnored ? 'line-through' : '')}>
            -{formatCurrency(tx.debit)}
          </span>
        )}
      </td>
      <td className="px-3 py-3 text-right">
        {tx.credit > 0 && (
          <span className={cn('font-semibold text-emerald-600 dark:text-emerald-400', isIgnored ? 'line-through' : '')}>
            +{formatCurrency(tx.credit)}
          </span>
        )}
      </td>
      <td className="px-3 py-3">
        <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={e => {
              e.stopPropagation()
              onToggleIgnore(tx)
            }}
            className={cn(
              'p-1.5 rounded-lg transition-colors',
              isIgnored
                ? 'bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                : 'hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-gray-700'
            )}
            title={isIgnored ? t('tx.unignoreTitle') : t('tx.ignoreTitle')}
          >
            {isIgnored ? (
              <EyeOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={e => {
              e.stopPropagation()
              onStartEdit(tx)
            }}
            className="p-1.5 rounded-lg hover:bg-primary-50 dark:hover:bg-primary-900/20 text-gray-400 hover:text-primary-600 transition-colors"
            title={t('tx.editDirectTitle')}
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={e => {
              e.stopPropagation()
              onDelete(tx.id)
            }}
            className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-red-500 transition-colors"
            title={t('common.delete')}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </td>
    </tr>
  )
}

export default memo(TransactionViewRow)
