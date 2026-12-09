import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Transaction } from '@/lib/types'
import { QUERY_KEYS, useBudgetTypes, useCategories } from '@/lib/queries'
import { addCategoryPB } from '@/lib/sync'
import { useTranslation } from '@/i18n'
import {
  computeTransactionTotals,
  filterAndSortTransactions,
  paginateTransactions,
  type SortKey,
  type SortOrder,
} from './transactionTableLogic'
import TransactionFiltersBar from './table/TransactionFiltersBar'
import TransactionTableHeader from './table/TransactionTableHeader'
import TransactionAddRow from './table/TransactionAddRow'
import TransactionEditRow from './table/TransactionEditRow'
import TransactionViewRow from './table/TransactionViewRow'
import TransactionTotalsFooter from './table/TransactionTotalsFooter'
import TransactionPagination from './table/TransactionPagination'

interface TransactionTableProps {
  transactions: Transaction[]
  onUpdate: (id: string, updates: Partial<Transaction>) => void
  onDelete: (id: string) => void
  onAdd: (tx: Omit<Transaction, 'id' | 'created' | 'updated'>) => void
  onToggleIgnoreDashboard?: (id: string) => void
  showAddRow?: boolean
  onToggleAddRow?: (show: boolean) => void
}

const DEFAULT_PAGE_SIZE = 50

export default function TransactionTable({
  transactions,
  onUpdate,
  onDelete,
  onAdd,
  onToggleIgnoreDashboard,
  showAddRow = false,
  onToggleAddRow,
}: TransactionTableProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { data: categoriesList = [] } = useCategories()
  const { data: types = [] } = useBudgetTypes()

  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [catFilter, setCatFilter] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('date')
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [isAdding, setIsAdding] = useState(showAddRow)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number | null>(DEFAULT_PAGE_SIZE)

  useEffect(() => {
    setIsAdding(showAddRow)
  }, [showAddRow])

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortOrder(key === 'date' || key === 'debit' || key === 'credit' ? 'desc' : 'asc')
    }
    setPage(1)
  }

  const processedTransactions = useMemo(
    () =>
      filterAndSortTransactions(transactions, {
        search,
        typeFilter,
        catFilter,
        sortKey,
        sortOrder,
      }),
    [transactions, search, typeFilter, catFilter, sortKey, sortOrder]
  )

  const totals = useMemo(() => computeTransactionTotals(processedTransactions), [processedTransactions])
  const pagination = useMemo(
    () => paginateTransactions(processedTransactions, page, pageSize),
    [processedTransactions, page, pageSize]
  )

  const handleCreateCategoryOnTheFly = useCallback(
    async (name: string, type: string): Promise<string | null> => {
      const trimmed = name.trim()
      if (!trimmed) return null
      const created = await addCategoryPB(trimmed, [type || 'Essentielle'])
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.categories })
      return created.nom
    },
    [queryClient]
  )

  const handleStartEdit = useCallback((tx: Transaction) => setEditingId(tx.id), [])

  const handleSaveEdit = useCallback(
    (id: string, updates: Partial<Transaction>) => {
      onUpdate(id, updates)
      setEditingId(null)
    },
    [onUpdate]
  )

  const handleToggleIgnore = useCallback(
    (tx: Transaction) => {
      if (onToggleIgnoreDashboard) {
        onToggleIgnoreDashboard(tx.id)
      } else {
        onUpdate(tx.id, { ignore_dashboard: !tx.ignore_dashboard })
      }
    },
    [onToggleIgnoreDashboard, onUpdate]
  )

  return (
    <div className="flex flex-col gap-4">
      <TransactionFiltersBar
        search={search}
        typeFilter={typeFilter}
        catFilter={catFilter}
        types={types}
        categories={categoriesList}
        isAdding={isAdding}
        onSearchChange={val => {
          setSearch(val)
          setPage(1)
        }}
        onTypeFilterChange={val => {
          setTypeFilter(val)
          setPage(1)
        }}
        onCatFilterChange={val => {
          setCatFilter(val)
          setPage(1)
        }}
        onClearFilters={() => {
          setSearch('')
          setTypeFilter('')
          setCatFilter('')
          setPage(1)
        }}
        onToggleAdd={() => {
          const next = !isAdding
          setIsAdding(next)
          onToggleAddRow?.(next)
        }}
      />

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <TransactionTableHeader sortKey={sortKey} sortOrder={sortOrder} onSort={handleSort} />
            <tbody className="divide-y divide-gray-50 dark:divide-gray-800/50">
              {isAdding && (
                <TransactionAddRow
                  types={types}
                  categories={categoriesList}
                  onAdd={onAdd}
                  onCreateCategory={handleCreateCategoryOnTheFly}
                  onCancel={() => {
                    setIsAdding(false)
                    onToggleAddRow?.(false)
                  }}
                />
              )}

              {pagination.items.length === 0 && !isAdding ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-gray-400 text-sm">
                    {t('tx.empty')}
                  </td>
                </tr>
              ) : (
                pagination.items.map(tx =>
                  editingId === tx.id ? (
                    <TransactionEditRow
                      key={tx.id}
                      transaction={tx}
                      types={types}
                      categories={categoriesList}
                      onSave={handleSaveEdit}
                      onCreateCategory={handleCreateCategoryOnTheFly}
                      onCancel={() => setEditingId(null)}
                    />
                  ) : (
                    <TransactionViewRow
                      key={tx.id}
                      transaction={tx}
                      onStartEdit={handleStartEdit}
                      onToggleIgnore={handleToggleIgnore}
                      onDelete={onDelete}
                    />
                  )
                )
              )}
            </tbody>
            <TransactionTotalsFooter totalCount={processedTransactions.length} totals={totals} />
          </table>
        </div>

        <TransactionPagination
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          totalItems={pagination.totalItems}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          pageSize={pageSize}
          minItemsToShow={DEFAULT_PAGE_SIZE}
          onPageSizeChange={size => {
            setPageSize(size)
            setPage(1)
          }}
          onPageChange={setPage}
        />
      </div>
    </div>
  )
}
