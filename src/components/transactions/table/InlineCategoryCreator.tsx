import { Check, X } from 'lucide-react'
import { useTranslation } from '@/i18n'

interface InlineCategoryCreatorProps {
  value: string
  onChange: (value: string) => void
  onConfirm: () => void
  onCancel: () => void
}

export default function InlineCategoryCreator({
  value,
  onChange,
  onConfirm,
  onCancel,
}: InlineCategoryCreatorProps) {
  const { t } = useTranslation()

  return (
    <div className="flex items-center gap-1">
      <input
        autoFocus
        className="input text-xs py-1 px-2 flex-1 font-medium"
        placeholder={t('tx.newCategoryPlaceholder')}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onConfirm()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onCancel()
          }
        }}
      />
      <button
        type="button"
        onClick={onConfirm}
        className="p-1 rounded bg-primary-600 text-white"
        title={t('tx.createAndSelectTitle')}
      >
        <Check className="w-3 h-3" />
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="p-1 rounded hover:bg-gray-200 text-gray-400"
        title={t('common.cancel')}
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  )
}
