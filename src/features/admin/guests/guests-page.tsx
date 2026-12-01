import { useEffect, useId, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download, MoreHorizontal, UserPlus } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { SelectField } from '@/components/common/select-field'
import { StatusBadge, type StatusTone } from '@/components/common/status-badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { downloadCsv } from '@/lib/csv'
import { formatDateTime, manilaDateStamp } from '@/lib/format'
import { supabase } from '@/lib/supabase'
import type { AdminResult, GuestOverviewRow, RegisterGuestResult, Team, TeamStats } from '@/types/db'

const GUEST_COLUMNS =
  'id, guest_no, name, team_id, team, site, created_at, checked_in_at, checked_in_method, voided, void_reason, cocktail_claimed, bundle_claimed'
const PAGE_SIZE = 50
const EXPORT_PAGE_SIZE = 1000

type StatusFilter = 'all' | 'registered' | 'checked_in' | 'voided'
type ClaimFilter = 'all' | 'yes' | 'no'

const STATUS_VALUES: StatusFilter[] = ['all', 'registered', 'checked_in', 'voided']
const CLAIM_VALUES: ClaimFilter[] = ['all', 'yes', 'no']

// Errors that become stale as soon as the name field is edited.
const NAME_ERROR_CODES = new Set(['name_exists', 'invalid_name', 'same_name'])

const statusOptions = [
  { value: 'all', label: 'All' },
  { value: 'registered', label: 'Registered' },
  { value: 'checked_in', label: 'Checked in' },
  { value: 'voided', label: 'Voided' },
]

const claimOptions = [
  { value: 'all', label: 'All' },
  { value: 'yes', label: 'Claimed' },
  { value: 'no', label: 'Not claimed' },
]

type GuestAction = 'void' | 'restore' | 'undo_check_in' | 'undo_claim_cocktail' | 'undo_claim_bundle'

const SHORT_LABELS: Record<GuestAction, string> = {
  void: 'Void',
  restore: 'Restore',
  undo_check_in: 'Undo check-in',
  undo_claim_cocktail: 'Undo cocktail',
  undo_claim_bundle: 'Undo bundle',
}

function readFilter<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&')
}

function guestStatus(guest: GuestOverviewRow): { label: string; tone: StatusTone } {
  if (guest.voided) return { label: 'Voided', tone: 'stop' }
  if (guest.checked_in_at) return { label: 'Checked in', tone: 'success' }
  return { label: 'Registered', tone: 'neutral' }
}

function availableActions(guest: GuestOverviewRow): GuestAction[] {
  if (guest.voided) return ['restore']

  const actions: GuestAction[] = ['void']
  if (guest.checked_in_at) actions.push('undo_check_in')
  if (guest.cocktail_claimed) actions.push('undo_claim_cocktail')
  if (guest.bundle_claimed) actions.push('undo_claim_bundle')
  return actions
}

function dialogCopy(action: GuestAction, name: string) {
  switch (action) {
    case 'void':
      return {
        title: `Void ${name}?`,
        description: 'A voided guest cannot check in or claim anything.',
        confirmLabel: 'Void guest',
        requireReason: true,
        destructive: true,
      }
    case 'restore':
      return {
        title: `Restore ${name}?`,
        description: 'The guest becomes active again.',
        confirmLabel: 'Restore',
        requireReason: false,
        destructive: false,
      }
    case 'undo_check_in':
      return {
        title: `Undo check-in for ${name}?`,
        description: 'Blocked while the guest has claims or an active win.',
        confirmLabel: 'Undo check-in',
        requireReason: true,
        destructive: true,
      }
    case 'undo_claim_cocktail':
      return {
        title: `Undo cocktail claim for ${name}?`,
        description: 'The claim is removed and can be claimed again.',
        confirmLabel: 'Undo cocktail',
        requireReason: true,
        destructive: true,
      }
    case 'undo_claim_bundle':
      return {
        title: `Undo Bundle of Joy claim for ${name}?`,
        description: 'The claim is removed and can be claimed again.',
        confirmLabel: 'Undo bundle',
        requireReason: true,
        destructive: true,
      }
  }
}

function GuestActions({
  guest,
  onAction,
  onRename,
  stacked = false,
}: {
  guest: GuestOverviewRow
  onAction: (guest: GuestOverviewRow, action: GuestAction) => void
  onRename: (guest: GuestOverviewRow) => void
  stacked?: boolean
}) {
  const actions = availableActions(guest)
  if (actions.length === 0) return <span className="text-xs text-muted-foreground">—</span>

  if (stacked) {
    return (
      <div className="flex flex-col gap-1.5">
        {actions.map((action) => (
          <Button
            key={action}
            type="button"
            variant="outline"
            size="sm"
            className="h-11 w-full text-sm"
            onClick={() => onAction(guest, action)}
          >
            {SHORT_LABELS[action]}
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 w-full text-sm"
          onClick={() => onRename(guest)}
        >
          Rename
        </Button>
      </div>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        type="button"
        className="flex size-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Actions for ${guest.name}`}
      >
        <MoreHorizontal className="size-4" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actions.map((action) => (
          <DropdownMenuItem
            key={action}
            destructive={action === 'void'}
            onClick={() => onAction(guest, action)}
          >
            {SHORT_LABELS[action]}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onClick={() => onRename(guest)}>Rename</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RenameGuestDialog({
  guest,
  onClose,
  onSaved,
}: {
  guest: GuestOverviewRow | null
  onClose: () => void
  onSaved: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [name, setName] = useState('')
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{ code: string; message: string } | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (guest && !dialog.open) {
      setName(guest.name)
      setReason('')
      setError(null)
      dialog.showModal()
    } else if (!guest && dialog.open) {
      dialog.close()
    }
  }, [guest])

  async function submit() {
    if (!guest) return

    setPending(true)
    setError(null)

    try {
      const { data, error: rpcError } = await supabase.rpc('rename_guest', {
        p_guest_id: guest.id,
        p_name: name.trim(),
        p_reason: reason.trim(),
      })

      if (rpcError) {
        setError({ code: 'network', message: 'Could not rename. Check the network and try again.' })
        return
      }

      const result = data as AdminResult
      if (!result.ok) {
        setError({ code: result.code, message: result.message })
        return
      }

      onSaved()
    } catch {
      setError({ code: 'network', message: 'Could not rename. Check the network and try again.' })
    } finally {
      setPending(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!pending) onClose()
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border bg-card p-0 text-card-foreground backdrop:bg-foreground/40"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
        className="flex flex-col gap-4 p-5"
      >
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-lg font-semibold">
            Rename guest
          </h2>
          <p className="text-sm text-muted-foreground">
            The guest number, pass, claims, and wins stay the same. The old name is freed.
          </p>
        </div>

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Full name
          <input
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              setError((current) =>
                current && NAME_ERROR_CODES.has(current.code) ? null : current,
              )
            }}
            disabled={pending}
            required
            minLength={3}
            maxLength={80}
            autoComplete="off"
            className="h-11 rounded-lg border border-input bg-background px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Reason
          <input
            value={reason}
            onChange={(event) => {
              setReason(event.target.value)
              setError((current) => (current?.code === 'reason_required' ? null : current))
            }}
            disabled={pending}
            required
            className="h-11 rounded-lg border border-input bg-background px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>

        {error ? (
          <p role="alert" className="rounded-lg bg-[var(--stop-soft)] px-3 py-2 text-sm text-[var(--stop-text)]">
            {error.message}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4 text-base"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="h-11 px-4 text-base"
            disabled={pending || name.trim().length < 3 || reason.trim() === ''}
          >
            {pending ? 'Renaming…' : 'Rename'}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

function RegisterGuestDialog({
  open,
  onClose,
  onRegistered,
}: {
  open: boolean
  onClose: () => void
  onRegistered: (result: { name: string; guest_no: number }) => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const portalContainerRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const [name, setName] = useState('')
  const [teamId, setTeamId] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{ code: string; message: string } | null>(null)

  const teams = useQuery({
    queryKey: ['admin_teams'],
    queryFn: async (): Promise<Team[]> => {
      const { data, error: rpcError } = await supabase.rpc('get_teams')
      if (rpcError) throw rpcError
      return (data ?? []) as Team[]
    },
    enabled: open,
  })

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (!dialog.open) {
        setName('')
        setTeamId('')
        setError(null)
        dialog.showModal()
      }
    } else if (dialog.open) {
      dialog.close()
    }
  }, [open])

  async function submit() {
    if (pending) return

    setPending(true)
    setError(null)

    try {
      const { data, error: rpcError } = await supabase.rpc('admin_register_guest', {
        p_name: name.trim(),
        p_team_id: teamId,
      })

      if (rpcError) {
        const unauthorized = rpcError.code === '42501' || rpcError.code === 'PGRST301'
        setError({
          code: unauthorized ? 'auth' : 'network',
          message: unauthorized
            ? 'You are not an active admin. Sign in again.'
            : 'Could not register. Check the network and try again.',
        })
        return
      }

      const result = data as RegisterGuestResult
      if (!result.ok) {
        if (result.code === 'invalid_team') {
          setTeamId('')
          void teams.refetch()
        }
        setError({ code: result.code, message: result.message })
        return
      }

      onRegistered({ name: result.name, guest_no: result.guest_no })
    } catch {
      setError({ code: 'network', message: 'Could not register. Check the network and try again.' })
    } finally {
      setPending(false)
    }
  }

  const teamList = teams.data ?? []
  const toledoTeams = teamList.filter((team) => team.site === 'Toledo')
  const talisayTeams = teamList.filter((team) => team.site === 'Talisay')

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!pending) onClose()
      }}
      className="relative m-auto w-[calc(100%-2rem)] max-w-md overflow-visible rounded-xl border border-border bg-card p-0 text-card-foreground backdrop:bg-foreground/40 open:flex open:flex-col"
    >
      <div ref={portalContainerRef} className="pointer-events-none absolute inset-0 overflow-visible" />
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
        className="flex flex-col gap-4 p-5"
      >
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-lg font-semibold">
            Register guest
          </h2>
          <p className="text-sm text-muted-foreground">
            For a guest without a phone. No pass is shown; staff find them by name under Find Guest.
          </p>
        </div>

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Full name
          <input
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              setError((current) =>
                current && NAME_ERROR_CODES.has(current.code) ? null : current,
              )
            }}
            disabled={pending}
            required
            minLength={3}
            maxLength={80}
            autoComplete="off"
            className="h-11 rounded-lg border border-input bg-background px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>

        <SelectField
          label="Team"
          value={teamId || null}
          onValueChange={(next) => {
            setTeamId(next)
            setError((current) => (current?.code === 'invalid_team' ? null : current))
          }}
          placeholder="Select team"
          disabled={pending || teams.isPending || teams.isError || teamList.length === 0}
          container={portalContainerRef}
          groups={[
            {
              label: 'Toledo Team',
              options: toledoTeams.map((team) => ({ value: team.id, label: team.name })),
            },
            {
              label: 'Talisay Team',
              options: talisayTeams.map((team) => ({ value: team.id, label: team.name })),
            },
          ]}
        />

        {teams.isPending ? (
          <p className="text-sm text-muted-foreground">Loading teams…</p>
        ) : teams.isError || teamList.length === 0 ? (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{teams.isError ? 'Could not load teams.' : 'No active teams available.'}</span>
            {teams.isError ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs"
                onClick={() => void teams.refetch()}
              >
                Try again
              </Button>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="rounded-lg bg-[var(--stop-soft)] px-3 py-2 text-sm text-[var(--stop-text)]">
            {error.message}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4 text-base"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="h-11 px-4 text-base"
            disabled={pending || name.trim().length < 3 || !teamId}
          >
            {pending ? 'Registering…' : 'Register guest'}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

export function GuestsPage() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [selected, setSelected] = useState<{ guest: GuestOverviewRow; action: GuestAction } | null>(null)
  const [renameTarget, setRenameTarget] = useState<GuestOverviewRow | null>(null)
  const [registerOpen, setRegisterOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [exporting, setExporting] = useState(false)
  const searchTimer = useRef<number | null>(null)
  const pendingQuery = useRef<string | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const teamFilter = params.get('team') ?? ''
  const rawSite = params.get('site')
  const siteFilter = rawSite === 'Toledo' || rawSite === 'Talisay' ? rawSite : ''
  const query = params.get('q') ?? ''
  const status = readFilter(params.get('status'), STATUS_VALUES, 'all')
  const cocktail = readFilter(params.get('cocktail'), CLAIM_VALUES, 'all')
  const bundle = readFilter(params.get('bundle'), CLAIM_VALUES, 'all')
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
  // Changes on any filter, page, or search change, so the effect below can cancel
  // a queued search even when the navigation keeps q the same.
  const searchKey = params.toString()

  useEffect(() => {
    return () => {
      if (searchTimer.current) window.clearTimeout(searchTimer.current)
    }
  }, [])

  useEffect(() => {
    // Only the debounce's own commit counts as ours: it clears the timer before it
    // writes the URL. A matching query with the timer still queued came from
    // navigation (Back/forward or a link), so it must cancel the timer instead.
    if (
      pendingQuery.current !== null &&
      pendingQuery.current === query &&
      searchTimer.current === null
    ) {
      pendingQuery.current = null
      return
    }

    // Any other URL change (link, Back, redirect, filter) wins: drop the draft and its timer.
    pendingQuery.current = null
    if (searchTimer.current) {
      window.clearTimeout(searchTimer.current)
      searchTimer.current = null
    }

    const input = searchInputRef.current
    if (input) input.value = query
  }, [query, searchKey])

  function updateFilters(next: Record<string, string | null>) {
    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        for (const [key, value] of Object.entries(next)) {
          if (value) updated.set(key, value)
          else updated.delete(key)
        }
        if (!('page' in next)) updated.delete('page')
        return updated
      },
      { replace: true },
    )
  }

  const teamStats = useQuery({
    queryKey: ['team_stats'],
    queryFn: async (): Promise<TeamStats[]> => {
      const { data, error } = await supabase.rpc('team_stats')
      if (error) throw error
      return (data ?? []) as TeamStats[]
    },
    staleTime: 60_000,
  })

  const teamRows = teamStats.data ?? []
  const toledoTeams = teamRows.filter((team) => team.site === 'Toledo')
  const talisayTeams = teamRows.filter((team) => team.site === 'Talisay')
  const unassignedTeam = teamRows.find((team) => team.site === 'Unassigned')
  const siteTeamIds =
    teamFilter || !siteFilter
      ? null
      : teamRows
          .filter((team) => team.site === siteFilter)
          .map((team) => team.id)
          .filter((id): id is string => id !== null)
  const teamsReady = !siteFilter || teamStats.data !== undefined

  const teamSelectValue =
    teamFilter === 'none'
      ? 'team:none'
      : teamFilter
        ? `team:${teamFilter}`
        : siteFilter
          ? `site:${siteFilter}`
          : 'all'

  function onTeamChange(value: string) {
    if (value.startsWith('site:')) updateFilters({ team: null, site: value.slice(5) })
    else if (value.startsWith('team:')) updateFilters({ team: value.slice(5), site: null })
    else updateFilters({ team: null, site: null })
  }

  function onSearchChange(value: string) {
    if (searchTimer.current) window.clearTimeout(searchTimer.current)
    pendingQuery.current = value.trim()
    searchTimer.current = window.setTimeout(() => {
      searchTimer.current = null
      updateFilters({ q: value.trim() || null })
    }, 300)
  }

  function buildGuestsQuery(
    from: number,
    to: number,
    applyFilters: boolean,
    exportCursor?: { afterId: string | null },
    withCount = true,
  ) {
    let request = supabase
      .from('guest_overview')
      .select(GUEST_COLUMNS, withCount ? { count: 'exact' } : {})

    if (applyFilters) {
      if (teamFilter === 'none') request = request.is('team_id', null)
      else if (teamFilter) request = request.eq('team_id', teamFilter)
      else if (siteTeamIds) {
        request =
          siteTeamIds.length > 0
            ? request.in('team_id', siteTeamIds)
            : request.eq('team_id', '00000000-0000-0000-0000-000000000000')
      }

      if (query.trim()) request = request.ilike('name', `%${escapeLike(query.trim())}%`)
      if (status === 'registered') request = request.is('checked_in_at', null).eq('voided', false)
      if (status === 'checked_in') request = request.not('checked_in_at', 'is', null).eq('voided', false)
      if (status === 'voided') request = request.eq('voided', true)
      if (cocktail !== 'all') request = request.eq('cocktail_claimed', cocktail === 'yes')
      if (bundle !== 'all') request = request.eq('bundle_claimed', bundle === 'yes')
    }

    if (exportCursor?.afterId) request = request.gt('id', exportCursor.afterId)

    return request
      .order(exportCursor ? 'id' : 'name', { ascending: true })
      .range(from, to)
  }

  const guests = useQuery({
    queryKey: ['guest_overview', teamFilter, siteFilter, query, status, cocktail, bundle, page],
    enabled: teamsReady,
    placeholderData: (previousData) => previousData,
    queryFn: async () => {
      const from = (page - 1) * PAGE_SIZE
      const { data, error, count } = await buildGuestsQuery(from, from + PAGE_SIZE - 1, true)
      if (error) throw error
      return { rows: (data ?? []) as GuestOverviewRow[], count: count ?? 0 }
    },
  })

  const rows = guests.data?.rows ?? []
  const total = guests.data?.count ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const start = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const end = Math.min(page * PAGE_SIZE, total)

  useEffect(() => {
    if (guests.isPending || guests.isPlaceholderData || !guests.data || page <= totalPages) return

    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        if (totalPages <= 1) updated.delete('page')
        else updated.set('page', String(totalPages))
        return updated
      },
      { replace: true },
    )
  }, [guests.data, guests.isPending, guests.isPlaceholderData, page, totalPages, setParams])

  function goToPage(next: number) {
    updateFilters({ page: next <= 1 ? null : String(next) })
  }

  async function runAction(reason: string) {
    if (!selected) return

    setPending(true)
    const { guest, action } = selected

    try {
      const { data, error } =
        action === 'void'
          ? await supabase.rpc('void_guest', { p_guest_id: guest.id, p_reason: reason })
          : action === 'restore'
            ? await supabase.rpc('restore_guest', { p_guest_id: guest.id })
            : action === 'undo_check_in'
              ? await supabase.rpc('undo_check_in', { p_guest_id: guest.id, p_reason: reason })
              : await supabase.rpc('undo_claim', {
                  p_guest_id: guest.id,
                  p_station: action === 'undo_claim_cocktail' ? 'cocktail' : 'bundle',
                  p_reason: reason,
                })

      if (error) {
        toast.error('Could not complete. Check the network and try again.')
        return
      }

      const result = data as AdminResult
      if (!result.ok) {
        toast.error(result.message)
        return
      }

      toast.success('Done.')
      setSelected(null)
      void queryClient.invalidateQueries({ queryKey: ['guest_overview'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard_snapshot'] })
      void queryClient.invalidateQueries({ queryKey: ['team_stats'] })
    } catch {
      toast.error('Could not complete. Check the network and try again.')
    } finally {
      setPending(false)
    }
  }

  function onRenamed() {
    setRenameTarget(null)
    toast.success('Guest renamed.')
    void queryClient.invalidateQueries({ queryKey: ['guest_overview'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard_snapshot'] })
    void queryClient.invalidateQueries({ queryKey: ['search_guests'] })
  }

  function onGuestRegistered(result: { name: string; guest_no: number }) {
    setRegisterOpen(false)
    toast.success(
      `Registered #${String(result.guest_no).padStart(2, '0')} ${result.name}. Staff can find them by name.`,
    )
    void queryClient.invalidateQueries({ queryKey: ['guest_overview'] })
    void queryClient.invalidateQueries({ queryKey: ['team_stats'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard_snapshot'] })
    void queryClient.invalidateQueries({ queryKey: ['search_guests'] })
  }

  async function collectGuests(applyFilters: boolean) {
    const all: GuestOverviewRow[] = []
    let afterId: string | null = null
    let expected: number | null = null

    // Cursor on the primary key keeps each batch stable, but a guest registered mid-export
    // can still be missed (ids are random UUIDs); export after registration closes.
    // Stop only on an empty page: a short page can be the project's Max Rows cap.
    for (;;) {
      const { data, error, count } = await buildGuestsQuery(
        0,
        EXPORT_PAGE_SIZE - 1,
        applyFilters,
        { afterId },
        expected === null,
      )
      if (error) throw error

      if (expected === null) expected = count ?? 0

      const pageRows = (data ?? []) as GuestOverviewRow[]
      all.push(...pageRows)
      if (pageRows.length === 0) break
      afterId = pageRows[pageRows.length - 1].id
    }

    // Counts are a partial check, not proof: a guest entering and another leaving the
    // filtered set between reads can keep the total equal while a row is missed.
    // Take the larger of the two counts and use it only to catch truncation.
    const { count: finalCount, error: countError } = await buildGuestsQuery(0, 0, applyFilters)
    if (countError) throw countError

    return {
      rows: all.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
      expected: Math.max(expected ?? 0, finalCount ?? 0),
    }
  }

  async function exportGuests(applyFilters: boolean) {
    if (applyFilters && !teamsReady) {
      toast.error('Team list is not ready. Try again.')
      return
    }

    setExporting(true)

    try {
      const { rows: exportRows, expected } = await collectGuests(applyFilters)

      if (exportRows.length < expected) {
        toast.error(`Export incomplete: got ${exportRows.length} of ${expected} guests. Try again.`)
        return
      }

      const csv: string[][] = [
        [
          'No.',
          'Name',
          'Team',
          'Site',
          'Registered at',
          'Checked in at',
          'Status',
          'Cocktail',
          'Bundle',
          'Voided',
        ],
      ]

      for (const guest of exportRows) {
        csv.push([
          String(guest.guest_no).padStart(2, '0'),
          guest.name,
          guest.team ?? 'Unassigned',
          guest.site ?? '',
          formatDateTime(guest.created_at),
          guest.checked_in_at ? formatDateTime(guest.checked_in_at) : '',
          guestStatus(guest).label,
          guest.cocktail_claimed ? 'Yes' : 'No',
          guest.bundle_claimed ? 'Yes' : 'No',
          guest.voided ? 'Yes' : 'No',
        ])
      }

      downloadCsv(`kjba-guests-${manilaDateStamp()}.csv`, csv)
      const { error: logError } = await supabase.rpc('log_admin_action', {
        p_action: 'export_guests',
        p_details: applyFilters
          ? {
              team: teamFilter || null,
              site: siteFilter || null,
              q: query || null,
              status,
              cocktail,
              bundle,
            }
          : {},
      })
      toast.success('CSV downloaded.')
      if (logError) toast.warning('CSV downloaded, but the audit log could not be written.')
    } catch {
      toast.error('Export failed. Check the network and try again.')
    } finally {
      setExporting(false)
    }
  }

  const hasActiveFilters = Boolean(
    teamFilter || siteFilter || query.trim() || status !== 'all' || cocktail !== 'all' || bundle !== 'all',
  )

  const filteredExportLabel = !hasActiveFilters
    ? null
    : teamFilter === 'none'
      ? 'Export filtered (CSV)'
      : teamFilter
        ? 'Export this team (CSV)'
        : siteFilter
          ? 'Export this site (CSV)'
          : 'Export filtered (CSV)'

  const copy = selected ? dialogCopy(selected.action, selected.guest.name) : null

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Guest Management</h1>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4 text-base"
            disabled={exporting}
            onClick={() => setRegisterOpen(true)}
          >
            <UserPlus className="size-4" aria-hidden />
            Register guest
          </Button>
          <Button
            type="button"
            className="h-11 px-4 text-base"
            disabled={exporting || guests.isPending}
            onClick={() => void exportGuests(false)}
          >
            <Download className="size-4" aria-hidden />
            {exporting ? 'Exporting…' : 'Export all (CSV)'}
          </Button>
          {filteredExportLabel ? (
            <Button
              type="button"
              variant="outline"
              className="h-11 px-4 text-base"
              disabled={exporting || guests.isPending || !teamsReady}
              onClick={() => void exportGuests(true)}
            >
              <Download className="size-4" aria-hidden />
              {exporting ? 'Exporting…' : filteredExportLabel}
            </Button>
          ) : null}
        </div>
      </div>

      <SelectField
        id="guest-team-filter"
        label="Team"
        value={teamSelectValue}
        onValueChange={onTeamChange}
        groups={[
          {
            label: '',
            options: [
              { value: 'all', label: 'All teams' },
              { value: 'site:Toledo', label: 'Toledo (all teams)' },
              { value: 'site:Talisay', label: 'Talisay (all teams)' },
            ],
          },
          {
            label: 'Toledo Team',
            options: toledoTeams.flatMap((team) =>
              team.id
                ? [{ value: `team:${team.id}`, label: `${team.name} (${team.registered} registered)` }]
                : [],
            ),
          },
          {
            label: 'Talisay Team',
            options: talisayTeams.flatMap((team) =>
              team.id
                ? [{ value: `team:${team.id}`, label: `${team.name} (${team.registered} registered)` }]
                : [],
            ),
          },
          ...(unassignedTeam
            ? [
                {
                  label: '',
                  options: [
                    {
                      value: 'team:none',
                      label: `Unassigned (${unassignedTeam.registered} registered)`,
                    },
                  ],
                },
              ]
            : []),
        ]}
      />

      {teamStats.isError ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>Could not load team counts. The team filter may be incomplete.</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs"
            onClick={() => void teamStats.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : null}

      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Search
        <input
          ref={searchInputRef}
          defaultValue={query}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Guest name"
          autoComplete="off"
          enterKeyHint="search"
          className="h-11 rounded-lg border border-input bg-background px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          id="guest-status-filter"
          label="Status"
          value={status}
          onValueChange={(next) => updateFilters({ status: next === 'all' ? null : next })}
          options={statusOptions}
        />
        <SelectField
          id="guest-cocktail-filter"
          label="Cocktail"
          value={cocktail}
          onValueChange={(next) => updateFilters({ cocktail: next === 'all' ? null : next })}
          options={claimOptions}
        />
        <SelectField
          id="guest-bundle-filter"
          label="Bundle of Joy"
          value={bundle}
          onValueChange={(next) => updateFilters({ bundle: next === 'all' ? null : next })}
          options={claimOptions}
        />
      </div>

      {siteFilter && !teamsReady ? (
        <p className="text-sm text-muted-foreground">
          {teamStats.isError
            ? 'Could not load team membership. Use Try again above to view this site.'
            : 'Loading team membership…'}
        </p>
      ) : guests.isError && !guests.data ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">Could not load guests.</p>
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4 text-base"
            onClick={() => void guests.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : guests.isPending ? (
        <p className="text-sm text-muted-foreground">Loading guests…</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {total === 0
              ? 'No guests match these filters.'
              : `Showing ${start} to ${end} of ${total} guests`}
          </p>

          {rows.length === 0 ? (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
              No guests match these filters.
            </p>
          ) : (
            <>
              <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead className="border-b border-border bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">No.</th>
                      <th className="px-3 py-2 font-medium">Name</th>
                      <th className="px-3 py-2 font-medium">Team</th>
                      <th className="px-3 py-2 font-medium">Site</th>
                      <th className="px-3 py-2 font-medium">Registered</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Cocktail</th>
                      <th className="px-3 py-2 font-medium">Bundle</th>
                      <th className="w-1 px-3 py-2 text-end font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((guest) => {
                      const guestState = guestStatus(guest)

                      return (
                        <tr key={guest.id}>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums text-muted-foreground">
                            {String(guest.guest_no).padStart(2, '0')}
                          </td>
                          <td className="px-3 py-2 font-medium whitespace-nowrap">
                            {guest.name}
                          </td>
                          <td className="max-w-[200px] px-3 py-2 truncate text-muted-foreground">
                            {guest.team ?? 'Unassigned'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                            {guest.site ?? '—'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                            {formatDateTime(guest.created_at)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <StatusBadge tone={guestState.tone}>{guestState.label}</StatusBadge>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {guest.cocktail_claimed ? 'Yes' : 'No'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {guest.bundle_claimed ? 'Yes' : 'No'}
                          </td>
                          <td className="w-1 px-3 py-2 text-end whitespace-nowrap">
                            <div className="flex justify-end">
                              <GuestActions
                                guest={guest}
                                onAction={(g, action) => setSelected({ guest: g, action })}
                                onRename={setRenameTarget}
                              />
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <ul className="flex flex-col gap-2 md:hidden">
                {rows.map((guest) => {
                  const guestState = guestStatus(guest)

                  return (
                    <li
                      key={guest.id}
                      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-base font-medium break-words">{guest.name}</span>
                        <StatusBadge tone={guestState.tone}>{guestState.label}</StatusBadge>
                      </div>

                      <p className="text-sm text-muted-foreground">
                        {guest.team ?? 'Unassigned'}
                        {guest.site ? ` · ${guest.site}` : ''}
                      </p>

                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                        <div>
                          <dt className="text-xs text-muted-foreground">No.</dt>
                          <dd className="tabular-nums">{String(guest.guest_no).padStart(2, '0')}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Registered</dt>
                          <dd>{formatDateTime(guest.created_at)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Cocktail</dt>
                          <dd>{guest.cocktail_claimed ? 'Yes' : 'No'}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Bundle of Joy</dt>
                          <dd>{guest.bundle_claimed ? 'Yes' : 'No'}</dd>
                        </div>
                      </dl>

                      <GuestActions
                        guest={guest}
                        stacked
                        onAction={(g, action) => setSelected({ guest: g, action })}
                        onRename={setRenameTarget}
                      />
                    </li>
                  )
                })}
              </ul>
            </>
          )}

          {totalPages > 1 ? (
            <div className="flex items-center justify-between gap-3">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Previous page"
                disabled={page <= 1 || guests.isFetching}
                onClick={() => goToPage(page - 1)}
              >
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
              <span className="text-sm text-muted-foreground">
                Page {page} of {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Next page"
                disabled={page >= totalPages || guests.isFetching}
                onClick={() => goToPage(page + 1)}
              >
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            </div>
          ) : null}
        </>
      )}

      <ConfirmDialog
        open={selected !== null}
        title={copy?.title ?? ''}
        description={copy?.description}
        confirmLabel={copy?.confirmLabel}
        destructive={copy?.destructive}
        requireReason={copy?.requireReason}
        pending={pending}
        onConfirm={(reason) => void runAction(reason)}
        onCancel={() => {
          if (!pending) setSelected(null)
        }}
      />

      <RenameGuestDialog
        guest={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSaved={onRenamed}
      />

      <RegisterGuestDialog
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        onRegistered={onGuestRegistered}
      />
    </section>
  )
}
