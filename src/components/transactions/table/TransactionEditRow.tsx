import { KeyboardEvent, useMemo, useState } from 'react'
import { Check, FolderPlus, X } from 'lucide-react'
import { RECONCILIATION_CATEGORY, RECONCILIATION_TYPE } from '@/lib/constants'
import { eurosToCents } from '@/lib/money'
import type { BudgetCategory, BudgetType, Transaction } from '@/lib/types'
import { dateToMois } from '@/lib/utils'
import Badge from '@/components/ui/Badge'
import CategoryBadge from '../CategoryBadge'
import { useTranslation, translateType } from '@/i18n'
import {
  applyCategorySelect,
  applyCreditInput,
  applyDebitInput,
  applyTypeChange,
} from '../transactionTableLogic'
import InlineCategoryCreator from './InlineCategoryCreator'

interface TransactionEditRowProps {
  transaction: Transaction
  types: readonly BudgetType[]
  categories: readonly BudgetCategory[]
  onSave: (id: string, updates: Partial<Transaction>) => void
  onCreateCategory: (name: string, type: string) => Promise<string | null>
  onCancel: () => void
}

const getTodayString = () => {
  const d = new Date()
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

export default function TransactionEditRow({
  transaction,
  types,
  categories,
  onSave,
  onCreateCategory,
  onCancel,
}: TransactionEditRowProps) {
  const { t } = useTranslation()
  const [editForm, setEditForm] = useState<Partial<Transaction>>({
    date: transaction.date,
    libelle_simplifie: transaction.libelle_simplifie,
    libelle_operation: transaction.libelle_operation,
    type: transaction.type,
    categorie: transaction.categorie,
    debit: transaction.debit,
    credit: transaction.credit,
    ignore_dashboard: transaction.ignore_dashboard,
  })
  const [isCreatingCategory, setIsCreatingCategory] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')

  const allowedCategories = useMemo(
    () => categories.filter(c => c.types.includes(editForm.type || 'Essentielle')),
    [categories, editForm.type]
  )

  const handleConfirmNewCategory = async () => {
    const createdName = await onCreateCategory(newCategoryName, editForm.type || 'Essentielle')
    if (createdName) {
      setEditForm(prev => ({ ...prev, categorie: createdName }))
    }
    setNewCategoryName('')
    setIsCreatingCategory(false)
  }

  const handleTypeChange = (nextType: string) => {
    const next = applyTypeChange(nextType, editForm.categorie, categories)
    setEditForm(prev => ({ ...prev, ...next }))
  }

  const handleCategorySelect = (value: string) => {
    if (value === '__NEW__') {
      setIsCreatingCategory(true)
      return
    }
    const creditCents = eurosToCents(editForm.credit)
    const next = applyCategorySelect(value, editForm.type, creditCents, categories)
    setEditForm(prev => ({ ...prev, ...next }))
  }

  const handleDebitChange = (val: string) => {
    setEditForm(prev => {
      const next = applyDebitInput(
        val,
        { type: prev.type, categorie: prev.categorie, credit: prev.credit },
        categories
      )
      return { ...prev, ...next }
    })
  }

  const handleCreditChange = (val: string) => {
    setEditForm(prev => {
      const next = applyCreditInput(
        val,
        { type: prev.type, categorie: prev.categorie, debit: prev.debit },
        categories
      )
      return { ...prev, ...next }
    })
  }

  const save = () => {
    if (!editForm.libelle_simplifie?.trim()) return
    const date = editForm.date || getTodayString()
    onSave(transaction.id, {
      ...editForm,
      mois: dateToMois(date),
    })
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      save()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onCancel()
    }
  }

  const isReconciliation = editForm.type === RECONCILIATION_TYPE

  return (
    <tr className="bg-amber-50/60 dark:bg-amber-950/20" onKeyDown={handleKeyDown}>
      <td className="px-2 py-2">
        <input
          className="input text-xs py-1 px-2"
          value={editForm.date || ''}
          onChange={e => setEditForm(p => ({ ...p, date: e.target.value }))}
          placeholder="JJ/MM/AAAA"
        />
      </td>
      <td className="px-2 py-2">
        <input
          autoFocus
          className="input text-xs py-1 px-2 font-medium disabled:opacity-60 disabled:cursor-not-allowed"
          value={editForm.libelle_simplifie || ''}
          onChange={e => setEditForm(p => ({ ...p, libelle_simplifie: e.target.value }))}
          disabled={isReconciliation}
        />
      </td>
      <td className="px-2 py-2">
        {isReconciliation ? (
          <Badge type={RECONCILIATION_TYPE} />
        ) : (
          <select
            className="input text-xs py-1 px-2 cursor-pointer font-medium"
            value={editForm.type || 'Essentielle'}
            onChange={e => handleTypeChange(e.target.value)}
            disabled={eurosToCents(editForm.credit) > 0}
          >
            {types.map(tp => (
              <option key={tp.id} value={tp.nom}>
                {translateType(tp.nom)}
              </option>
            ))}
          </select>
        )}
      </td>
      <td className="px-2 py-2">
        {isReconciliation ? (
          <CategoryBadge categorie={editForm.categorie || RECONCILIATION_CATEGORY} />
        ) : isCreatingCategory ? (
          <InlineCategoryCreator
            value={newCategoryName}
            onChange={setNewCategoryName}
            onConfirm={handleConfirmNewCategory}
            onCancel={() => setIsCreatingCategory(false)}
          />
        ) : (
          <div className="flex items-center gap-1">
            <select
              className="input text-xs py-1 px-2 cursor-pointer flex-1"
              value={editForm.categorie || ''}
              onChange={e => handleCategorySelect(e.target.value)}
            >
              {allowedCategories.map(c => (
                <option key={c.id} value={c.nom}>
                  {c.nom}
                </option>
              ))}
              <option value="__NEW__" className="font-semibold text-primary-600">
                {t('tx.createCategoryForType', { type: translateType(editForm.type || '') })}
              </option>
            </select>
            <button
              type="button"
              onClick={() => setIsCreatingCategory(true)}
              className="p-1.5 rounded-lg hover:bg-primary-100 dark:hover:bg-primary-950 text-primary-600"
              title={t('tx.newCategoryTitle')}
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </td>
      <td className="px-2 py-2">
        <input
          type="number"
          step="0.01"
          min="0"
          className="input text-xs py-1 px-2 text-right text-red-600 font-semibold"
          value={editForm.debit !== undefined ? String(editForm.debit) : ''}
          onChange={e => handleDebitChange(e.target.value)}
        />
      </td>
      <td className="px-2 py-2">
        <input
          type="number"
          step="0.01"
          min="0"
          className="input text-xs py-1 px-2 text-right text-emerald-600 font-semibold"
          value={editForm.credit !== undefined ? String(editForm.credit) : ''}
          onChange={e => handleCreditChange(e.target.value)}
        />
      </td>
      <td className="px-2 py-2 text-right">
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={save}
            className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm"
            title={t('tx.saveEnterTitle')}
          >
            <Check className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-500"
            title={t('tx.cancelEscTitle')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </td>
    </tr>
  )
}
