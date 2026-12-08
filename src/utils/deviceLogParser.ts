// src/utils/deviceLogParser.ts
// Lee los logs del NIO de escritorio. Formato de cada línea (src/main/logger.js del NIO):
//   <ISO UTC> b=<bootId> n=<seq> <LEVEL> [<categoría>] <mensaje>

export interface LogEntry {
  idx: number
  iso: string
  boot: string
  seq: number
  level: string
  cat: string
  msg: string
}

export interface LogBoot { id: string; first: string; count: number }

export interface ParsedLog {
  entries: LogEntry[]
  /** Líneas que no cumplen el formato y no pudieron unirse a una anterior. */
  unparsed: number
  cats: string[]
  boots: LogBoot[]
}

export interface LogFilter {
  levels: string[]
  cats: string[]
  boot: string | null
  q: string
}

const LINE_RE = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z) b=(\S+) n=(\d+) (\w+) \[([^\]]+)\] ?(.*)$/
const KNOWN_LEVELS = new Set(['ERROR', 'WARN', 'INFO'])

export function parseLog(text: string): ParsedLog {
  const entries: LogEntry[] = []
  const cats = new Set<string>()
  const boots = new Map<string, LogBoot>()
  let unparsed = 0

  for (const line of text.split(/\r?\n/)) {
    if (!line) continue
    const m = LINE_RE.exec(line)
    if (!m) {
      // Continuación de la línea anterior (el logger escribe una línea por evento, pero por si acaso).
      const last = entries[entries.length - 1]
      if (last) last.msg += ' ⏎ ' + line.trim()
      else unparsed++
      continue
    }
    const [, iso, boot, seq, level, cat, msg] = m
    entries.push({ idx: entries.length, iso, boot, seq: Number(seq), level: level.toUpperCase(), cat, msg })
    cats.add(cat)
    const b = boots.get(boot)
    if (b) b.count++
    else boots.set(boot, { id: boot, first: iso, count: 1 })
  }

  return { entries, unparsed, cats: [...cats].sort(), boots: [...boots.values()] }
}

export function filterEntries(entries: LogEntry[], f: LogFilter): LogEntry[] {
  const lv = new Set(f.levels)
  const cs = f.cats.length ? new Set(f.cats) : null
  const q = f.q.trim().toLowerCase()
  return entries.filter(
    (e) =>
      (!KNOWN_LEVELS.has(e.level) || lv.has(e.level)) &&
      (!cs || cs.has(e.cat)) &&
      (!f.boot || e.boot === f.boot) &&
      (!q || e.msg.toLowerCase().includes(q) || e.cat.toLowerCase().includes(q)),
  )
}

// ── Formatos ───────────────────────────────────────────────────

const CHICAGO = 'America/Chicago'
const fmtTime = new Intl.DateTimeFormat('en-US', {
  timeZone: CHICAGO, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
})
const fmtDateTime = new Intl.DateTimeFormat('en-US', {
  timeZone: CHICAGO, month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true,
})

/** HH:mm:ss.SSS en hora de Chicago. */
export function chicagoTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return `${fmtTime.format(d)}.${String(d.getUTCMilliseconds()).padStart(3, '0')}`
}

/** "Dec 03, 04:15 PM" en hora de Chicago. */
export function chicagoDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : fmtDateTime.format(d)
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
