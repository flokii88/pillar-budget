import { KeyboardEvent, useMemo, useState } from 'react'
import { Check, FolderPlus, X } from 'lucide-react'
import { centsToEuros, parseDecimalToCents } from '@/lib/money'
import type { BudgetCategory, BudgetType, Transaction } from '@/lib/types'
import { dateToMois } from '@/lib/utils'
import { useTranslation, translateType } from '@/i18n'
import {
  applyCategorySelect,
  applyCreditInput,
  applyDebitInput,
  applyTypeChange,
} from '../transactionTableLogic'
import InlineCategoryCreator from './InlineCategoryCreator'

interface TransactionAddRowProps {
  types: readonly BudgetType[]
  categories: readonly BudgetCategory[]
  onAdd: (tx: Omit<Transaction, 'id' | 'created' | 'updated'>) => void
  onCreateCategory: (name: string, type: string) => Promise<string | null>
  onCancel: () => void
}

const getTodayString = () => {
  const d = new Date()
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

export default function TransactionAddRow({
  types,
  categories,
  onAdd,
  onCreateCategory,
  onCancel,
}: TransactionAddRowProps) {
  const { t } = useTranslation()
  const defaultType = types[0]?.nom || 'Essentielle'
  const defaultCat =
    categories.find(c => c.types.includes(defaultType))?.nom || categories[0]?.nom || ''

  const [newTx, setNewTx] = useState({
    date: getTodayString(),
    libelle_simplifie: '',
    libelle_operation: '',
    type: defaultType,
    categorie: defaultCat,
    debit: '',
    credit: '',
  })

  const [isCreatingCategory, setIsCreatingCategory] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')

  const allowedCategories = useMemo(
    () => categories.filter(c => c.types.includes(newTx.type || 'Essentielle')),
    [categories, newTx.type]
  )

  const effectiveCategorie =
    newTx.categorie || allowedCategories[0]?.nom || categories[0]?.nom || ''

  const handleConfirmNewCategory = async () => {
    const createdName = await onCreateCategory(newCategoryName, newTx.type)
    if (createdName) {
      setNewTx(prev => ({ ...prev, categorie: createdName }))
    }
    setNewCategoryName('')
    setIsCreatingCategory(false)
  }

  const handleTypeChange = (nextType: string) => {
    const next = applyTypeChange(nextType, effectiveCategorie, categories)
    setNewTx(prev => ({ ...prev, ...next }))
  }

  const handleCategorySelect = (value: string) => {
    if (value === '__NEW__') {
      setIsCreatingCategory(true)
      return
    }
    const creditCents = Math.max(0, parseDecimalToCents(newTx.credit))
    const next = applyCategorySelect(value, newTx.type, creditCents, categories)
    setNewTx(prev => ({ ...prev, ...next }))
  }

  const handleDebitChange = (val: string) => {
    const debitCents = Math.max(0, parseDecimalToCents(val))
    const next = applyDebitInput(
      val,
      { type: newTx.type, categorie: effectiveCategorie, credit: centsToEuros(Math.max(0, parseDecimalToCents(newTx.credit))) },
      categories
    )
    setNewTx(prev => ({
      ...prev,
      debit: val,
      credit: debitCents > 0 ? '' : prev.credit,
      type: next.type,
    }))
  }

  const handleCreditChange = (val: string) => {
    const creditCents = Math.max(0, parseDecimalToCents(val))
    const next = applyCreditInput(
      val,
      { type: newTx.type, categorie: effectiveCategorie, debit: centsToEuros(Math.max(0, parseDecimalToCents(newTx.debit))) },
      categories
    )
    setNewTx(prev => ({
      ...prev,
      credit: val,
      debit: creditCents > 0 ? '' : prev.debit,
      type: next.type,
    }))
  }

  const submit = () => {
    if (!newTx.libelle_simplifie.trim()) return
    const debitCents = Math.max(0, parseDecimalToCents(newTx.debit))
    const creditCents = Math.max(0, parseDecimalToCents(newTx.credit))
    if (debitCents === 0 && creditCents === 0) return

    const txDate = newTx.date || getTodayString()
    onAdd({
      date: txDate,
      mois: dateToMois(txDate),
      libelle_simplifie: newTx.libelle_simplifie.trim(),
      libelle_operation: newTx.libelle_operation.trim() || newTx.libelle_simplifie.trim(),
      type: creditCents > 0 ? 'Revenu' : newTx.type,
      categorie: effectiveCategorie,
      debit: creditCents > 0 ? 0 : centsToEuros(debitCents),
      credit: creditCents > 0 ? centsToEuros(creditCents) : 0,
      ignore_dashboard: false,
    })

    setNewTx({
      date: getTodayString(),
      libelle_simplifie: '',
      libelle_operation: '',
      type: defaultType,
      categorie: defaultCat,
      debit: '',
      credit: '',
    })
    onCancel()
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      submit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onCancel()
    }
  }

  return (
    <tr className="bg-primary-50/40 dark:bg-primary-950/20 border-b-2 border-primary-400">
      <td className="px-2 py-2">
        <input
          className="input text-xs py-1 px-2"
          value={newTx.date}
          onChange={e => setNewTx(p => ({ ...p, date: e.target.value }))}
          onKeyDown={handleKeyDown}
          placeholder={t('tx.formDatePlaceholder')}
        />
      </td>
      <td className="px-2 py-2">
        <input
          autoFocus
          className="input text-xs py-1 px-2 font-medium"
          value={newTx.libelle_simplifie}
          onChange={e => setNewTx(p => ({ ...p, libelle_simplifie: e.target.value }))}
          onKeyDown={handleKeyDown}
          placeholder={t('tx.merchantPlaceholder')}
        />
      </td>
      <td className="px-2 py-2">
        <select
          className="input text-xs py-1 px-2 cursor-pointer font-medium"
          value={newTx.type}
          onChange={e => handleTypeChange(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={parseDecimalToCents(newTx.credit || '0') > 0}
        >
          {types.map(tp => (
            <option key={tp.id} value={tp.nom}>
              {translateType(tp.nom)}
            </option>
          ))}
        </select>
      </td>
      <td className="px-2 py-2">
        {isCreatingCategory ? (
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
              value={effectiveCategorie}
              onChange={e => handleCategorySelect(e.target.value)}
              onKeyDown={handleKeyDown}
            >
              {allowedCategories.map(c => (
                <option key={c.id} value={c.nom}>
                  {c.nom}
                </option>
              ))}
              <option value="__NEW__" className="font-semibold text-primary-600">
                {t('tx.createCategoryForType', { type: translateType(newTx.type) })}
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
          className="input text-xs py-1 px-2 text-right font-semibold"
          value={newTx.debit}
          onChange={e => handleDebitChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="0.00"
        />
      </td>
      <td className="px-2 py-2">
        <input
          type="number"
          step="0.01"
          min="0"
          className="input text-xs py-1 px-2 text-right text-emerald-600 font-semibold"
          value={newTx.credit}
          onChange={e => handleCreditChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="0.00"
        />
      </td>
      <td className="px-2 py-2 text-right">
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={submit}
            className="p-1.5 rounded-lg bg-primary-600 text-white hover:bg-primary-700 shadow-sm"
            title={t('tx.addEnterTitle')}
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
