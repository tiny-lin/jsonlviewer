import { useState, useContext, useMemo, type ReactNode } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  AlertCircle,
} from 'lucide-react'
import Markdown from 'react-markdown'
import hljs from 'highlight.js/lib/core'
import json from 'highlight.js/lib/languages/json'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import { Lang } from './ui'
import { valueAt, type Query, type Range, type Row } from './data'
import { useRow, type ReaderCache } from './session'
hljs.registerLanguage('json', json)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('python', python)

export type Mode = 'Tree' | 'Raw' | 'Readable'
export type Expansion = {
  preset: 'default' | 'expanded' | 'collapsed'
  revision: number
  line?: number
}

// Bound automatic rendering per record. Leave larger branches accessible
// through their ordinary expand / show-more controls.
function expansionPlan(root: unknown) {
  const limits = new Map<object, number>()
  let remaining = 2000
  let partial = false
  function visit(value: unknown, depth: number) {
    if (value === null || typeof value !== 'object') return
    if (depth >= 64) {
      partial = true
      return
    }
    let count = 0
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue
      if (!remaining) {
        partial = true
        break
      }
      remaining--
      count++
      visit((value as Record<string, unknown>)[key], depth + 1)
    }
    limits.set(value, count)
  }
  visit(root, 0)
  return { limits, partial }
}
export function CopyButton({ text, label }: { text: string; label?: string }) {
  const t = useContext(Lang),
    [status, set] = useState(0)
  const title = label || t('Copy value', '复制字段值')
  return (
    <button
      className="btn copy"
      title={title}
      aria-label={title}
      onClick={async (e) => {
        e.stopPropagation()
        try {
          await navigator.clipboard.writeText(text)
          set(1)
        } catch {
          set(2)
        }
        setTimeout(() => set(0), 1500)
      }}
    >
      {status === 1 ? (
        <Check />
      ) : status === 2 ? (
        <AlertCircle className="warn" />
      ) : (
        <Copy />
      )}
    </button>
  )
}
function Diff({ text }: { text: string }) {
  // Render text nodes so HTML and Markdown syntax inside a patch stays literal.
  return (
    <pre className="diff">
      {text.split(/(?<=\n)/).map((line, i) => {
        const header = /^(?:--- |\+\+\+ |@@ |diff --git )/.test(line)
        const kind = header
          ? 'header'
          : line.startsWith('+')
            ? 'added'
            : line.startsWith('-')
              ? 'removed'
              : ''
        return kind ? (
          <span key={i} className={kind}>
            {line}
          </span>
        ) : (
          line
        )
      })}
    </pre>
  )
}

function Rich({ text, expanded }: { text: string; expanded: boolean }) {
  const [max, more] = useState(expanded ? 120000 : 12000),
    t = useContext(Lang)
  const visible = text.slice(0, max)
  const patch = visible.search(
    /^(?:diff --git |--- .+\r?\n\+\+\+ |@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@)/m,
  )
  const bareDiff =
    patch >= 0 && !/^ {0,3}(?:```|~~~)/m.test(visible.slice(0, patch))
  // react-markdown escapes raw HTML by default. skipHtml would delete it.
  return (
    <div className="rich">
      {bareDiff ? (
        <Diff text={visible} />
      ) : (
        <Markdown
          components={{
            img: ({ alt }) => <span>{alt}</span>,
            a: ({ children }) => <span className="link">{children}</span>,
            code: ({ className, children }) => {
              const lang = className?.replace('language-', '')
              if (
                lang &&
                hljs.getLanguage(lang) &&
                String(children).length < 10000
              ) {
                const result = hljs.highlight(String(children), {
                  language: lang,
                  ignoreIllegals: true,
                })
                return (
                  <code dangerouslySetInnerHTML={{ __html: result.value }} />
                )
              }
              return <code>{children}</code>
            },
          }}
        >
          {visible}
        </Markdown>
      )}
      {text.length > max && (
        <button className="btn" onClick={() => more(max + 12000)}>
          {t('Show more', '展开更多')}
        </button>
      )}
    </div>
  )
}
function NodeView({
  value,
  name,
  rich,
  preset,
  limits,
  depth = 0,
}: {
  value: any
  name?: string
  rich: boolean
  preset: Expansion['preset']
  limits?: Map<object, number>
  depth?: number
}) {
  const t = useContext(Lang),
    [open, toggle] = useState(
      preset === 'default' ? depth < 2 : !!limits?.has(value),
    ),
    [limit, more] = useState(limits?.get(value) ?? 100)
  const compound = value !== null && typeof value === 'object'
  const array = Array.isArray(value)
  const keys = compound ? Object.keys(value) : []
  const Scalar =
    typeof value === 'string'
      ? 'string'
      : typeof value === 'number'
        ? 'number'
        : 'other'
  const title =
    name !== undefined ? (
      <span className="key">
        {rich ? name : JSON.stringify(name)}
        {!rich && ': '}
      </span>
    ) : null
  if (!compound) {
    const display = typeof value === 'string' ? value : JSON.stringify(value)
    return (
      <div className="leaf">
        {title}
        <div className={'val ' + Scalar}>
          {rich && typeof value === 'string' && value ? (
            <Rich text={value} expanded={preset === 'expanded'} />
          ) : (
            JSON.stringify(value)
          )}
        </div>
        <CopyButton text={display} />
      </div>
    )
  }
  const Start = array ? '[' : '{',
    End = array ? ']' : '}'
  return (
    <div className="branch">
      <button
        className="node-head"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        {open ? <ChevronDown /> : <ChevronRight />}
        {title}
        <span className="muted">
          {rich
            ? (array ? t('Array', '数组') : t('Object', '对象')) +
              ' · ' +
              keys.length
            : open
              ? Start
              : Start + ' … ' + keys.length + ' ' + End}
        </span>
      </button>
      {open && (
        <>
          <div className="children">
            {keys.slice(0, limit).map((k) => (
              <NodeView
                key={k}
                value={value[k]}
                name={array ? (rich ? '#' + k : undefined) : k}
                depth={depth + 1}
                rich={rich}
                preset={preset}
                limits={limits}
              />
            ))}
            {keys.length > limit && (
              <button className="btn" onClick={() => more(limit + 100)}>
                {t('Show more', '展开更多')}
              </button>
            )}
          </div>
          {!rich && <span>{End}</span>}
        </>
      )}
    </div>
  )
}

function short(value: any) {
  return typeof value === 'string' ? value : JSON.stringify(value)
}
function snippet(row: Row, range: Range, query: Query) {
  const str = query.path
    ? short(valueAt(row.value, JSON.parse(query.path)))
    : row.raw
  const at = range.hit ?? 0
  if (!str) return null
  const end = at + Math.min(range.len ?? 0, 100)
  return (
    <>
      {at > 32 ? '…' : ''}
      {str.slice(Math.max(0, at - 32), at)}
      <mark>{str.slice(at, end) || '▏'}</mark>
      {str.slice(end, end + 80)}
    </>
  )
}
export type Item = { reader: ReaderCache; range: Range; query: Query }
export function Preview({
  reader,
  range,
  query,
  fields,
}: { fields: string[] } & Item) {
  const t = useContext(Lang),
    row = useRow(reader, range)
  if (!row) return <>…</>
  let body: ReactNode
  if (range.hit !== undefined) body = snippet(row, range, query)
  else if (!row.error && row.pages === 1) {
    body = fields
      .map((k) => valueAt(row.value, JSON.parse(k)))
      .filter((v) => v !== undefined)
      .map((v) => short(v).slice(0, 120))
      .join(' · ')
  }
  return (
    <>
      {row.error && <span className="warn">{t('Invalid', '异常')} · </span>}
      {body || row.raw.slice(0, 140) || '—'}
    </>
  )
}

export function Content({
  reader,
  range,
  mode,
  expansion,
}: {
  reader: ReaderCache
  range: Range
  mode: Mode
  expansion: Expansion
}) {
  const [page, go] = useState(0)
  const row = useRow(reader, range, page)
  const t = useContext(Lang)
  const preset =
    expansion.line === undefined || expansion.line === range.n
      ? expansion.preset
      : 'default'
  const plan = useMemo(
    () =>
      preset === 'expanded' && mode !== 'Raw'
        ? expansionPlan(row?.value)
        : undefined,
    [preset, mode, row],
  )
  if (!row) return <div className="p-5 muted">{t('Reading…', '读取中…')}</div>
  const paged = row.pages > 1
  return (
    <div className="content">
      <div className="rowtools">
        <span className="muted">#{range.n}</span>
        {paged && (
          <>
            <button
              className="btn"
              disabled={!page}
              onClick={() => go(page - 1)}
            >
              ←
            </button>
            {page + 1}/{row.pages}
            <button
              className="btn"
              disabled={page + 1 >= row.pages}
              onClick={() => go(page + 1)}
            >
              →
            </button>
          </>
        )}
        <span className="ml-auto text-xs muted">
          {paged ? t('Copy page', '复制本页') : t('Copy line', '复制原行')}
        </span>
        <CopyButton
          text={row.raw}
          label={
            paged ? t('Copy page', '复制本页') : t('Copy line', '复制原行')
          }
        />
      </div>
      {paged && (
        <p className="muted">
          {t('Long line · paged raw text only', '超长行，仅分段显示原文')}
        </p>
      )}
      {row.error && (
        <p className="warn">
          {t('Invalid line', '异常行')} · {row.error}
        </p>
      )}
      {mode === 'Raw' || row.error || paged ? (
        <pre className="raw">{row.raw}</pre>
      ) : (
        <div className={mode === 'Tree' ? 'tree' : 'readable'}>
          {plan?.partial && (
            <p className="muted text-sm">
              {t(
                'Large record. Open remaining branches individually or use Show more.',
                '记录较大，其余内容可手动展开或点击「展开更多」。',
              )}
            </p>
          )}
          <NodeView
            key={expansion.revision}
            value={row.value}
            rich={mode === 'Readable'}
            preset={preset}
            limits={plan?.limits}
          />
        </div>
      )}
    </div>
  )
}
