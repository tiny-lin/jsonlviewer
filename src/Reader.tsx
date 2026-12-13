import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Search,
  CaseSensitive,
  Regex,
  X,
  Columns2,
  Rows3,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Settings2,
  ArrowLeft,
  CornerDownLeft,
} from 'lucide-react'
import { Lang, pref, remember } from './ui'
import { empty, type Range } from './data'
import { useScan, ReaderCache, Index } from './session'
import { Content, Preview, type Expansion, type Mode } from './Content'
import Fields, { label } from './Fields'
import './reader.css'

// Keep the browser's scrollable height bounded, even for a million records.
const WINDOW = 1200
function List({
  index,
  feed,
  target,
  onTop,
  render,
}: {
  index: Index
  feed: boolean
  target: { n: number }
  onTop: (n: number) => void
  render: (row: Range) => ReactNode
}) {
  const scroll = useRef<HTMLDivElement>(null)
  const [base, move] = useState(() =>
    Math.max(0, index.find(target.n) - WINDOW / 2),
  )
  const pending = useRef<{ i: number; offset: number } | null>(null)
  const count = Math.min(WINDOW, Math.max(0, index.count - base))
  const v = useVirtualizer({
    count,
    getScrollElement: () => scroll.current,
    estimateSize: () => (feed ? 280 : 70),
    getItemKey: (i) => index.at(base + i).n,
    overscan: feed ? 2 : 6,
  })
  const manual = useRef(false)
  const lastTarget = useRef<typeof target | null>(null)
  useLayoutEffect(() => {
    if (!index.count) return
    if (lastTarget.current !== target) {
      const i = index.find(target.n)
      if (i < 0) return
      lastTarget.current = target
      manual.current = false
      if (i < base || i >= base + WINDOW) {
        pending.current = { i, offset: 0 }
        move(Math.max(0, i - WINDOW / 2))
        return
      }
      v.scrollToIndex(i - base, { align: feed ? 'start' : 'auto' })
    }
    if (
      pending.current &&
      pending.current.i >= base &&
      pending.current.i < base + count
    ) {
      const { i, offset } = pending.current
      pending.current = null
      // Track the requested row through remeasurement as its neighbours load.
      if (offset === 0) v.scrollToIndex(i - base, { align: 'start' })
      else {
        const dest = v.getOffsetForIndex(i - base, 'start')
        if (dest) v.scrollToOffset(dest[0] + offset)
      }
    }
  })
  function handleScroll() {
    const y = scroll.current!.scrollTop
    const top = v.getVirtualItems().find((it) => it.end > y)
    if (!top || pending.current) return
    const i = base + top.index
    if (feed && manual.current) onTop(index.at(i).n)
    if (
      (top.index < 60 && base > 0) ||
      (top.index > WINDOW - 80 && base + WINDOW < index.count)
    ) {
      pending.current = { i, offset: y - top.start }
      move(Math.max(0, i - WINDOW / 2))
    }
  }
  const items = v.getVirtualItems()
  return (
    <div
      className="scroll-list"
      tabIndex={0}
      ref={scroll}
      onScroll={handleScroll}
      onWheel={() => (manual.current = true)}
      onTouchStart={() => (manual.current = true)}
      onPointerDown={() => (manual.current = true)}
      onKeyDown={() => (manual.current = true)}
    >
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {/* Offset the whole contiguous window so adjacent rows stay in normal
            flow even before ResizeObserver reports newly expanded heights. */}
        <div
          className="virtual"
          style={{ transform: `translateY(${items[0]?.start ?? 0}px)` }}
        >
          {items.map((it) => (
            <div
              key={String(it.key)}
              data-index={it.index}
              ref={v.measureElement}
            >
              {render(index.at(base + it.index))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function Reader({ file }: { file: File }) {
  const t = useContext(Lang)
  const [reader] = useState(() => new ReaderCache())
  useLayoutEffect(() => reader.open(file), [file, reader])
  const [q, query] = useState(empty)
  const all = useScan(file),
    results = useScan(file, q)
  const index = q.text ? results : all
  const [feed, layout] = useState(pref('layout', 'split') === 'feed')
  const [mode, display] = useState<Mode>('Tree')
  const [expansion, setExpansion] = useState<Expansion>({
    revision: 0,
    preset: 'default',
  })
  const [fields, configure] = useState<string[]>([]),
    [settings, showSettings] = useState(false)
  const [ratio, resize] = useState(33),
    [detail, showDetail] = useState(false)
  const [jump, number] = useState(''),
    [notice, notify] = useState('')
  const [selected, select] = useState(1),
    [target, goto] = useState({ n: 1 })
  const [collapsed, foldAll] = useState(false),
    [exceptions, fold] = useState(new Set<number>())
  const current =
    index.find(selected) >= 0 ? selected : index.count ? index.at(0).n : 0
  const active = index.find(current)
  const listFields = fields.length ? fields : all.auto
  const pct = all.done
    ? ''
    : t('Indexing ', '正在索引 ') + all.progress + '% · '
  function setAll(open: boolean) {
    if (feed) {
      foldAll(!open)
      fold(new Set())
      if (current) goto({ n: current })
    }
    if (mode !== 'Raw') {
      // A fresh revision also resets individual toggles on a repeated command.
      setExpansion((previous) => ({
        revision: previous.revision + 1,
        preset: open ? 'expanded' : feed ? 'default' : 'collapsed',
        line: feed ? undefined : current,
      }))
    }
  }
  function expand(n: number) {
    const next = new Set(exceptions)
    if (collapsed) next.add(n)
    else next.delete(n)
    fold(next)
  }
  function focus(n: number) {
    select(n)
    goto({ n })
    notify('')
    showDetail(true)
    if (feed) expand(n)
  }
  function switchLayout(next: boolean) {
    if (next === feed) return
    if (current) {
      select(current)
      goto({ n: current })
      expand(current)
    }
    layout(next)
    remember('layout', next ? 'feed' : 'split')
  }
  function update(change: Partial<typeof q>) {
    const next = { ...q, ...change }
    // A partial result set may not yet contain the selected line. Its first
    // match is only a temporary preview until the user chooses a different row.
    const anchor = index.done && current ? current : selected
    select(anchor)
    goto({ n: anchor })
    query(next)
    notify('')
  }
  useEffect(() => {
    if (index.count && index.find(selected) < 0 && index.done) {
      select(current)
      goto({ n: current })
    }
  }, [index.done, index.count, current, selected, index])
  const problem =
    index.issue === 'regex'
      ? t('Invalid regular expression', '正则表达式无效')
      : index.issue === 'timeout'
        ? t(
            'Search timed out. Simplify the expression.',
            '搜索超时，请简化表达式。',
          )
        : index.issue || all.issue
          ? t('Read failed. Open the file again.', '读取失败，请重新打开文件。')
          : ''
  const resultLabel = problem
    ? ''
    : !index.done
      ? (q.text ? t('Searching ', '正在搜索 ') : t('Indexing ', '正在索引 ')) +
        index.progress +
        '%'
      : !index.count
        ? t('No matches', '无匹配记录')
        : ''
  const fieldOptions = [
    ...new Set([...all.fields, ...fields, ...(q.path ? [q.path] : [])]),
  ]
  const body = (r: Range) => {
    const item = { range: r, reader, query: q }
    const opened = collapsed === exceptions.has(r.n)
    const preview = <Preview {...item} fields={listFields} />
    return feed ? (
      <article className="entry">
        <button
          className="entry-head"
          aria-expanded={opened}
          onClick={() => {
            const next = new Set(exceptions)
            if (next.has(r.n)) next.delete(r.n)
            else next.add(r.n)
            fold(next)
          }}
        >
          {opened ? <ChevronDown /> : <ChevronRight />}
          <b>#{r.n}</b>
          <span className="truncate">{preview}</span>
        </button>
        {opened && (
          <Content
            reader={reader}
            range={r}
            mode={mode}
            expansion={expansion}
          />
        )}
      </article>
    ) : (
      <button
        className="record"
        aria-current={current === r.n}
        onClick={() => focus(r.n)}
      >
        <b>#{r.n}</b>
        <span className="truncate">{preview}</span>
      </button>
    )
  }
  return (
    <main
      className="reader"
      onKeyDown={(e) => {
        if (
          (e.target as HTMLElement).closest(
            'textarea,input,select,dialog,[role=separator]',
          )
        )
          return
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          const i = active + (e.key === 'ArrowUp' ? -1 : 1)
          if (i >= 0 && i < index.count) focus(index.at(i).n)
        }
      }}
    >
      <div className="tools">
        <div className="searchbox">
          <select
            value={q.path}
            aria-label={t('Search field', '搜索字段')}
            onChange={(e) => update({ path: e.target.value })}
          >
            <option value="">{t('All fields', '全部字段')}</option>
            {fieldOptions.map((k) => (
              <option key={k} value={k}>
                {label(k)}
              </option>
            ))}
          </select>
          <Search />
          <input
            aria-label={t('Search', '搜索')}
            placeholder={t('Search records…', '搜索记录…')}
            value={q.text}
            onChange={(e) => update({ text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') update({ text: '' })
            }}
          />
          {q.text && (
            <button
              className="btn"
              title={t('Clear search', '清空搜索')}
              onClick={() => update({ text: '' })}
            >
              <X />
            </button>
          )}
          <button
            className="btn"
            title={t('Match case', '区分大小写')}
            aria-pressed={q.exact}
            onClick={() => update({ exact: !q.exact })}
          >
            <CaseSensitive />
          </button>
          <button
            className="btn"
            title={t('Regular expression', '正则表达式')}
            aria-pressed={q.regex}
            onClick={() => update({ regex: !q.regex })}
          >
            <Regex />
          </button>
        </div>
        <div className="seg layout">
          <button
            className="btn"
            aria-pressed={!feed}
            onClick={() => switchLayout(false)}
          >
            <Columns2 />
            {t('Split', '分栏')}
          </button>
          <button
            className="btn"
            aria-pressed={feed}
            onClick={() => switchLayout(true)}
          >
            <Rows3 />
            {t('Continuous', '连续')}
          </button>
        </div>
      </div>
      {q.text && (
        <div className="feedback" role="status">
          <span className={problem ? 'warn' : ''}>
            {problem || resultLabel} {index.count.toLocaleString()}{' '}
            {t('matches', '条匹配')}{' '}
            {index.skipped
              ? t(' · skipped ', ' · 未检查 ') + index.skipped
              : ''}
          </span>
          <button className="btn" onClick={() => update({ text: '' })}>
            {index.done || problem ? t('Clear', '清空') : t('Cancel', '取消')}
          </button>
        </div>
      )}
      <div className={'panes ' + (feed ? 'feed' : detail ? 'detail' : 'split')}>
        {!feed && (
          <>
            <aside className="panel" style={{ width: ratio + '%' }}>
              <div className="bar">
                <b>
                  {t('Records', '记录')}{' '}
                  <span className="muted">{index.count.toLocaleString()}</span>
                </b>
                <button
                  className="btn"
                  title={t('Preview fields', '预览字段')}
                  onClick={() => showSettings(true)}
                >
                  <Settings2 />
                </button>
              </div>
              {index.count > 0 && (
                <List
                  key={q.text + q.path + q.regex + q.exact}
                  index={index}
                  feed={false}
                  target={target}
                  onTop={() => {}}
                  render={body}
                />
              )}
            </aside>
            <div
              tabIndex={0}
              role="separator"
              aria-label={t('Resize list', '调整列表宽度')}
              aria-orientation="vertical"
              aria-valuemin={20}
              aria-valuemax={65}
              aria-valuenow={Math.round(ratio)}
              className="divider"
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
                  resize(
                    Math.min(
                      65,
                      Math.max(20, ratio + (e.key === 'ArrowLeft' ? -3 : 3)),
                    ),
                  )
              }}
              onPointerDown={(e) =>
                e.currentTarget.setPointerCapture(e.pointerId)
              }
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  const rect =
                    e.currentTarget.parentElement!.getBoundingClientRect()
                  resize(
                    Math.min(
                      65,
                      Math.max(
                        20,
                        (100 * (e.clientX - rect.left)) / rect.width,
                      ),
                    ),
                  )
                }
              }}
            />
          </>
        )}
        <section className="panel viewer">
          <div className="bar">
            {!feed && (
              <button
                className="btn back"
                title={t('Records', '记录')}
                onClick={() => showDetail(false)}
              >
                <ArrowLeft />
              </button>
            )}
            <div className="seg">
              {(['Tree', 'Raw', 'Readable'] as const).map((m) => (
                <button
                  className="btn"
                  key={m}
                  aria-pressed={mode === m}
                  onClick={() => display(m)}
                >
                  {m}
                </button>
              ))}
            </div>
            {(mode !== 'Raw' || feed) && (
              <div className="expand-tools">
                <button
                  className="btn"
                  disabled={active < 0}
                  onClick={() => setAll(true)}
                >
                  <ChevronsUpDown />
                  {t('Expand all', '全部展开')}
                </button>
                <button
                  className="btn"
                  disabled={active < 0}
                  onClick={() => setAll(false)}
                >
                  <ChevronsDownUp />
                  {t('Collapse all', '全部折叠')}
                </button>
              </div>
            )}
          </div>
          {active < 0 ? (
            <div className="m-auto muted">{problem || resultLabel}</div>
          ) : feed ? (
            <List
              key={q.text + q.path + q.regex + q.exact}
              index={index}
              feed
              target={target}
              onTop={select}
              render={body}
            />
          ) : (
            <div className="detail-scroll" key={current} tabIndex={0}>
              <Content
                reader={reader}
                range={index.at(active)}
                mode={mode}
                expansion={expansion}
              />
            </div>
          )}
        </section>
      </div>
      {notice && (
        <div className="feedback warn" role="alert">
          {notice}
          <button
            className="btn"
            onClick={() => {
              if (q.text) update({ text: '' })
              notify('')
            }}
          >
            {q.text ? t('Clear search', '清空搜索') : '×'}
          </button>
        </div>
      )}
      <div className="status">
        <span data-testid="stats">
          {pct}
          {all.count.toLocaleString()} {t('lines', '行')} ·{' '}
          {file.size < 1000
            ? file.size + ' B'
            : file.size < 1e6
              ? (file.size / 1000).toFixed(1) + ' KB'
              : (file.size / 1e6).toFixed(2) + ' MB'}
        </span>
        {!!all.errors && (
          <span className="warn">
            {all.errors} {t('invalid', '异常')}
          </span>
        )}
        {!!all.skipped && (
          <span>
            {all.skipped} {t('oversized', '超长行')}
          </span>
        )}
        <form
          className="ml-auto flex items-center"
          onSubmit={(e) => {
            e.preventDefault()
            const n = Number(jump)
            if (
              !Number.isSafeInteger(n) ||
              n < 1 ||
              (n > all.count && index.find(n) < 0)
            )
              notify(
                all.done
                  ? t('Line out of range', '行号越界')
                  : t(
                      'Still indexing. Try again shortly.',
                      '仍在建立索引，请稍后再试。',
                    ),
              )
            else if (index.find(n) < 0)
              notify(
                index.done
                  ? t('Line hidden by filter', '该行已被筛掉')
                  : t('Search still in progress', '搜索尚未完成'),
              )
            else {
              focus(n)
              number('')
            }
          }}
        >
          <input
            value={jump}
            inputMode="numeric"
            aria-label={t('Go to line', '跳转行号')}
            placeholder={t('Go to line', '跳转行号')}
            onChange={(e) => number(e.target.value)}
          />
          <button className="btn" title={t('Go', '跳转')}>
            <CornerDownLeft />
          </button>
        </form>
      </div>
      {settings && (
        <Fields
          options={fieldOptions}
          initial={listFields}
          save={(values) => {
            configure(values)
            showSettings(false)
          }}
          close={() => showSettings(false)}
        />
      )}
    </main>
  )
}
export default Reader
