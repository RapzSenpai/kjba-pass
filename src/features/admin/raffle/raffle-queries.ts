import { supabase } from '@/lib/supabase'
import type { RafflePoolEntry } from '@/types/db'

export const POOL_PAGE_SIZE = 1000
export const RAFFLE_POOL_QUERY_KEY = ['raffle_pool'] as const

export async function fetchRafflePool(): Promise<RafflePoolEntry[]> {
  const all: RafflePoolEntry[] = []
  let afterNo: number | null = null

  for (;;) {
    let request = supabase
      .from('raffle_pool')
      .select('id, name, guest_no')
      .order('guest_no', { ascending: true })
      .limit(POOL_PAGE_SIZE)

    if (afterNo !== null) request = request.gt('guest_no', afterNo)

    const { data, error } = await request
    if (error) throw error

    const pageRows = (data ?? []) as RafflePoolEntry[]
    all.push(...pageRows)
    if (pageRows.length === 0) break
    afterNo = pageRows[pageRows.length - 1].guest_no
  }

  return all
}
