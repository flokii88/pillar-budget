import { formatCurrency } from '@/lib/utils'
import { useTranslation } from '@/i18n'
import type { TransactionTotals } from '../transactionTableLogic'

interface TransactionTotalsFooterProps {
  totalCount: number
  totals: TransactionTotals
}

export default function TransactionTotalsFooter({
  totalCount,
  totals,
}: TransactionTotalsFooterProps) {
  const { t } = useTranslation()

  if (totalCount === 0) return null

  return (
    <tfoot>
      <tr className="bg-gray-50/80 dark:bg-gray-800/50 border-t border-gray-100 dark:border-gray-800">
        <td
          colSpan={4}
          className="px-3 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider"
        >
          {t('tx.totalOps', { count: totalCount })}
        </td>
        <td className="px-3 py-3 text-right font-bold text-red-600 dark:text-red-400">
          -{formatCurrency(totals.debit)}
        </td>
        <td className="px-3 py-3 text-right font-bold text-emerald-600 dark:text-emerald-400">
          +{formatCurrency(totals.credit)}
        </td>
        <td />
      </tr>
    </tfoot>
  )
}
