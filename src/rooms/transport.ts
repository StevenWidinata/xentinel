import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { memberSchema, type Member } from './protocol'

/*
  How a room's phones reach each other.

  - Supabase Realtime in production: one public channel per room code, Presence for
    who is here (it is rate limited, so it is only tracked once per connection) and
    Broadcast for everything else. The library is loaded only when a room opens.
  - A local stand-in for development and the browser tests: tabs of one browser talk
    over BroadcastChannel, with heartbeats standing in for Presence.
*/

export type LinkStatus = 'connecting' | 'live' | 'reconnecting'

export interface TransportHandlers {
  onStatus: (status: LinkStatus) => void
  onPresence: (members: Member[]) => void
  onMessage: (event: string, payload: unknown) => void
}

export interface Transport {
  send: (event: string, payload: object) => void
  leave: () => Promise<void>
}

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
const LOCAL = import.meta.env.DEV || import.meta.env.VITE_ROOMS_LOCAL === '1'

export const roomsBackend: 'supabase' | 'local' | null = URL && KEY ? 'supabase' : LOCAL ? 'local' : null

function members(list: unknown[]): Member[] {
  const seen = new Map<string, Member>()
  for (const raw of list) {
    const m = memberSchema.safeParse(raw)
    if (m.success) seen.set(m.data.id, m.data)
  }
  return [...seen.values()]
}

/* ---------- Supabase Realtime ---------- */

let client: SupabaseClient | null = null

async function connectSupabase(code: string, me: Member, h: TransportHandlers): Promise<Transport> {
  if (!client) {
    const { createClient } = await import('@supabase/supabase-js')
    // No sign-in at all: nothing to persist, refresh or read from the URL
    client = createClient(URL!, KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
  }
  const channel: RealtimeChannel = client.channel(`room:${code}`, {
    config: { broadcast: { self: false, ack: false }, presence: { key: me.id } },
  })
  channel
    .on('presence', { event: 'sync' }, () => h.onPresence(members(Object.values(channel.presenceState()).flat())))
    .on('broadcast', { event: '*' }, ({ event, payload }) => h.onMessage(event, payload))
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        h.onStatus('live')
        // Presence is lost with the socket, so every (re)join tracks again
        void channel.track(me)
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        h.onStatus('reconnecting')
      }
    })
  h.onStatus('connecting')

  return {
    send: (event, payload) => {
      void channel.send({ type: 'broadcast', event, payload })
    },
    leave: async () => {
      try {
        await channel.untrack()
      } finally {
        await client?.removeChannel(channel)
      }
    },
  }
}

/* ---------- Local stand-in ---------- */

function connectLocal(code: string, me: Member, h: TransportHandlers): Transport {
  const bc = new BroadcastChannel(`xentinel-room-${code}`)
  let closed = false
  // Timers and messages already on their way may still run just after leaving
  const post = (msg: object) => {
    if (!closed) bc.postMessage(msg)
  }
  const seen = new Map<string, { meta: Member; at: number }>()
  const emit = () => h.onPresence([me, ...[...seen.values()].map((x) => x.meta)])

  bc.onmessage = (e: MessageEvent) => {
    const msg = e.data as { kind?: string; meta?: unknown; id?: string; event?: string; payload?: unknown }
    if (msg.kind === 'presence') {
      const m = memberSchema.safeParse(msg.meta)
      if (!m.success || m.data.id === me.id) return
      const isNew = !seen.has(m.data.id)
      seen.set(m.data.id, { meta: m.data, at: Date.now() })
      if (isNew) {
        emit()
        // Answer a newcomer straight away so it does not wait a whole heartbeat
        post({ kind: 'presence', meta: me })
      }
    } else if (msg.kind === 'leave' && typeof msg.id === 'string') {
      if (seen.delete(msg.id)) emit()
    } else if (msg.kind === 'msg' && typeof msg.event === 'string') {
      h.onMessage(msg.event, msg.payload)
    }
  }

  const beat = () => {
    post({ kind: 'presence', meta: me })
    const now = Date.now()
    let changed = false
    for (const [id, x] of seen) {
      if (now - x.at > 4000) {
        seen.delete(id)
        changed = true
      }
    }
    if (changed) emit()
  }
  const timer = window.setInterval(beat, 1000)
  const onHide = () => post({ kind: 'leave', id: me.id })
  window.addEventListener('pagehide', onHide)

  h.onStatus('connecting')
  window.setTimeout(() => {
    h.onStatus('live')
    emit()
    beat()
  }, 60)

  return {
    send: (event, payload) => post({ kind: 'msg', event, payload }),
    leave: async () => {
      window.clearInterval(timer)
      window.removeEventListener('pagehide', onHide)
      onHide()
      closed = true
      bc.close()
    },
  }
}

export async function connect(code: string, me: Member, handlers: TransportHandlers): Promise<Transport> {
  if (roomsBackend === 'supabase') return connectSupabase(code, me, handlers)
  if (roomsBackend === 'local') return connectLocal(code, me, handlers)
  throw new Error('Rooms are not set up')
}
