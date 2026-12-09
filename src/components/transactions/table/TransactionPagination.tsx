import { ChevronLeft, ChevronRight } from 'lucide-react'

interface TransactionPaginationProps {
  startIndex: number
  endIndex: number
  totalItems: number
  currentPage: number
  totalPages: number
  pageSize: number | null
  minItemsToShow: number
  onPageSizeChange: (size: number | null) => void
  onPageChange: (page: number) => void
}

export default function TransactionPagination({
  startIndex,
  endIndex,
  totalItems,
  currentPage,
  totalPages,
  pageSize,
  minItemsToShow,
  onPageSizeChange,
  onPageChange,
}: TransactionPaginationProps) {
  if (totalItems <= minItemsToShow) return null

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-gray-100 dark:border-gray-800 bg-gray-50/40 dark:bg-gray-900/20 text-xs text-gray-500">
      <span>
        {startIndex}–{endIndex} / {totalItems}
      </span>
      <div className="flex items-center gap-2">
        <select
          className="input text-xs py-1 px-2 w-auto"
          value={pageSize === null ? 'all' : String(pageSize)}
          onChange={e => {
            const val = e.target.value
            onPageSizeChange(val === 'all' ? null : Number(val))
          }}
        >
          <option value="50">50 / page</option>
          <option value="100">100 / page</option>
          <option value="all">Tout ({totalItems})</option>
        </select>
        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => onPageChange(Math.max(1, currentPage - 1))}
              className="p-1 rounded-lg border border-gray-200 dark:border-gray-700 disabled:opacity-40 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-medium text-gray-700 dark:text-gray-300">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
              className="p-1 rounded-lg border border-gray-200 dark:border-gray-700 disabled:opacity-40 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
