import {
  Sun,
  Moon,
  ChevronLeft,
  ChevronRight,
  Menu,
  Landmark,
  AlertTriangle,
  CheckCircle2,
  XCircle,
} from 'lucide-react'
import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useStore } from '@/store/useStore'
import { getAvailableMonths, moisToLabel } from '@/lib/utils'
import { useTransactions } from '@/lib/queries'
import { isAuthenticated } from '@/lib/auth'
import { getBankingStatus, listBankConnections } from '@/lib/banking/api'
import { useTranslation } from '@/i18n'

function formatLastSync(iso: string | null, language: string): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const locale = language === 'en' ? 'en-GB' : 'fr-FR'
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export default function TopBar() {
  const { theme, setTheme, selectedMonth, setSelectedMonth, toggleMobileMenu } = useStore()
  const { t, language } = useTranslation()
  const navigate = useNavigate()
  const { data: transactions = [] } = useTransactions()

  const authed = isAuthenticated()
  const { data: bankingStatus } = useQuery({
    queryKey: ['banking', 'status'],
    queryFn: getBankingStatus,
    enabled: authed,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })

  const { data: connections = [] } = useQuery({
    queryKey: ['banking', 'connections'],
    queryFn: listBankConnections,
    enabled: authed && Boolean(bankingStatus?.enabled),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })

  const months = useMemo(() => getAvailableMonths(transactions), [transactions])

  const currentIdx = months.indexOf(selectedMonth)
  const canPrev = currentIdx < months.length - 1
  const canNext = currentIdx > 0

  const navigateMonth = (dir: 'prev' | 'next') => {
    if (dir === 'prev' && canPrev) setSelectedMonth(months[currentIdx + 1])
    if (dir === 'next' && canNext) setSelectedMonth(months[currentIdx - 1])
  }

  const bankingBadge = useMemo(() => {
    const isFr = language !== 'en'

    if (!bankingStatus?.enabled) {
      return {
        tone: 'neutral' as const,
        label: isFr ? 'Open Banking inactif' : 'Open Banking off',
        subLabel: null as string | null,
        title: isFr
          ? 'Open Banking désactivé — cliquez pour ouvrir les paramètres bancaires'
          : 'Open Banking disabled — click to open banking settings',
      }
    }

    if (connections.length === 0) {
      return {
        tone: 'neutral' as const,
        label: isFr ? 'Aucune banque liée' : 'No bank linked',
        subLabel: null as string | null,
        title: isFr
          ? 'Open Banking actif mais aucun compte lié — cliquez pour connecter une banque'
          : 'Open Banking enabled with no linked account — click to connect a bank',
      }
    }

    let latestMs = -1
    let latestIso: string | null = null
    for (const c of connections) {
      if (c.last_sync_at) {
        const ms = Date.parse(c.last_sync_at)
        if (!Number.isNaN(ms) && ms > latestMs) {
          latestMs = ms
          latestIso = c.last_sync_at
        }
      }
    }

    const formattedSync = formatLastSync(latestIso, language)
    const hasError = connections.some(
      (c) => c.status === 'expired' || c.status === 'error' || c.status === 'revoked',
    )
    const hasExpiring = connections.some((c) => c.status === 'expiring')

    if (hasError) {
      return {
        tone: 'error' as const,
        label: isFr ? 'Banque à reconnecter' : 'Bank attention needed',
        subLabel: formattedSync,
        title: formattedSync
          ? isFr
            ? `Connexion bancaire expirée ou en erreur — dernière synchro : ${formattedSync}`
            : `Bank connection expired or errored — last sync: ${formattedSync}`
          : isFr
            ? 'Connexion bancaire expirée ou en erreur'
            : 'Bank connection expired or errored',
      }
    }

    if (hasExpiring) {
      return {
        tone: 'warning' as const,
        label: isFr ? 'Banque à renouveler' : 'Bank expiring soon',
        subLabel: formattedSync,
        title: formattedSync
          ? isFr
            ? `Consentement bancaire bientôt expiré — dernière synchro : ${formattedSync}`
            : `Bank consent expiring soon — last sync: ${formattedSync}`
          : isFr
            ? 'Consentement bancaire bientôt expiré'
            : 'Bank consent expiring soon',
      }
    }

    return {
      tone: 'ok' as const,
      label: isFr ? 'Open Banking' : 'Open Banking',
      subLabel: formattedSync ?? (isFr ? 'Jamais synchro' : 'Never synced'),
      title: formattedSync
        ? isFr
          ? `Open Banking connecté — dernière synchro : ${formattedSync}`
          : `Open Banking connected — last sync: ${formattedSync}`
        : isFr
          ? 'Open Banking connecté — aucune synchronisation effectuée'
          : 'Open Banking connected — not synced yet',
    }
  }, [bankingStatus?.enabled, connections, language])

  const pillClasses =
    bankingBadge.tone === 'ok'
      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/60'
      : bankingBadge.tone === 'warning'
        ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800 hover:bg-amber-100/70 dark:hover:bg-amber-950/60'
        : bankingBadge.tone === 'error'
          ? 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/40 dark:text-red-400 dark:border-red-800 hover:bg-red-100/70 dark:hover:bg-red-950/60'
          : 'bg-gray-100 text-gray-600 border border-gray-200 dark:bg-gray-800/80 dark:text-gray-400 dark:border-gray-700 hover:bg-gray-200/70 dark:hover:bg-gray-800'

  return (
    <header className="h-16 shrink-0 px-4 md:px-6 flex items-center justify-between bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 sticky top-0 z-30">
      {/* Left: mobile menu + month nav */}
      <div className="flex items-center gap-2 sm:gap-3">
        <button
          className="md:hidden p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800"
          onClick={toggleMobileMenu}
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-1">
          <button
            onClick={() => navigateMonth('prev')}
            disabled={!canPrev}
            className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="min-w-[110px] sm:min-w-[160px] text-center">
            <p className="text-sm font-semibold capitalize truncate">
              {moisToLabel(selectedMonth)}
            </p>
          </div>

          <button
            onClick={() => navigateMonth('next')}
            disabled={!canNext}
            className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Right: Open Banking status & last sync badge + theme toggle */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/settings?tab=banking')}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-all ${pillClasses}`}
          title={bankingBadge.title}
        >
          {bankingBadge.tone === 'ok' ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          ) : bankingBadge.tone === 'warning' ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : bankingBadge.tone === 'error' ? (
            <XCircle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Landmark className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="truncate max-w-[130px] sm:max-w-none">{bankingBadge.label}</span>
          {bankingBadge.subLabel && (
            <span className="hidden sm:inline opacity-80 font-normal">
              · {bankingBadge.subLabel}
            </span>
          )}
        </button>

        <button
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-all"
          title={theme === 'dark' ? t('topbar.lightMode') : t('topbar.darkMode')}
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-gray-600" />
          )}
        </button>
      </div>
    </header>
  )
}
