import { useContext, useState } from 'react'
import { Check, FileText, History, ShieldCheck, Trash2, TriangleAlert } from 'lucide-react'
import { Lang, Modal } from './ui'
import { maxFiles, type HistoryEntry, type SaveState } from './history'
import type { FileHistory } from './useFileHistory'
import './history.css'

const messages: Record<SaveState, [string, string]> = {
  saving: ['Saving a local copy…', '正在保存到本机…'],
  saved: ['Saved in this browser', '已保存到当前浏览器'],
  disabled: ['Not saved · Auto-save was off', '打开时未启用自动保存'],
  cancelled: ['Save cancelled', '已取消保存'],
  large: ['Not saved · File exceeds 1 GiB', '未保存，文件超过 1 GiB'],
  quota: [
    'Not saved · Free up browser storage and reopen the file.',
    '未保存，浏览器空间不足。请清理历史后重新打开。',
  ],
  readFailed: [
    'Not saved · Could not copy the original file. Reopen it to retry.',
    '未保存，无法复制原文件，请重新打开。',
  ],
  failed: [
    'History operation failed. Check storage and try again.',
    '历史文件操作失败，请检查浏览器存储后重试。',
  ],
  blocked: [
    'History blocked. Close other tabs for this site and retry.',
    '历史库被占用，请关闭本站其他标签页后重试。',
  ],
  unavailable: ['Browser storage unavailable', '浏览器存储不可用'],
  history: ['Opened from history', '已从历史打开'],
  temporary: ['Session only', '仅本次阅读'],
  touchFailed: ['Could not update last opened time', '无法更新最近打开时间'],
}

function isProblem(state?: SaveState) {
  return (
    state &&
    ['readFailed', 'failed', 'quota', 'blocked', 'unavailable', 'large', 'touchFailed'].includes(
      state,
    )
  )
}

function bytes(size: number) {
  const level = size < 1024 ? 0 : Math.min(3, Math.floor(Math.log2(size) / 10))
  return Number((size / 1024 ** level).toFixed(2)) + ' ' + ['B', 'KiB', 'MiB', 'GiB'][level]
}

function AutoSave({ history }: { history: FileHistory }) {
  const t = useContext(Lang)
  return (
    <button
      role="switch"
      aria-checked={history.enabled}
      className="auto-save"
      onClick={history.toggle}
    >
      <span aria-hidden="true" />
      {t('Auto-save files', '自动保存历史文件')}
    </button>
  )
}

function PreferenceWarning() {
  const t = useContext(Lang)
  return (
    <p role="status" className="warn">
      {t(
        'Preferences unavailable. Saving is off for this page. Check again after reloading.',
        '无法读写偏好，本页已停用保存。刷新后请再次检查开关。',
      )}
    </p>
  )
}

export function ReaderHistory({ history, manage }: { history: FileHistory; manage: () => void }) {
  const t = useContext(Lang)
  const state = history.status
  const problem = isProblem(state)
  return (
    <section className="reader-history">
      <AutoSave history={history} />
      <span role="status" data-testid="history-status" className={problem ? 'warn' : 'muted'}>
        {state === 'saved' && <Check />}
        {problem && <TriangleAlert />}
        {state && t(...messages[state])}
      </span>
      {problem && (
        <button className="btn" onClick={manage}>
          {t('Manage history', '管理历史')}
        </button>
      )}
      {history.warning && <PreferenceWarning />}
    </section>
  )
}

export function HistoryPanel({
  history,
  reopen,
}: {
  history: FileHistory
  reopen: (entry: HistoryEntry) => void
}) {
  const t = useContext(Lang)
  const { entries, pending, failure } = history
  const [target, setTarget] = useState<HistoryEntry | 'all'>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const total = bytes(entries.reduce((sum, item) => sum + item.size, 0))
  const date = new Intl.DateTimeFormat(t('en-US', 'zh-CN'), {
    dateStyle: 'medium',
    timeStyle: 'medium',
  })
  const clear = target === 'all'
  const close = () => {
    setTarget(undefined)
    setFailed(false)
    requestAnimationFrame(() => document.getElementById('history')?.focus({ preventScroll: true }))
  }
  const confirm = async () => {
    if (!target || busy) return
    setBusy(true)
    try {
      await history.remove(clear ? undefined : target)
      close()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section id="history" className="history" aria-labelledby="history-title" tabIndex={-1}>
      <div className="history-options">
        <span>
          <ShieldCheck />
          {history.enabled
            ? t(
                'Full files stay in this browser. No uploads.',
                '文件原文保留在当前浏览器，不会上传。',
              )
            : t(
                'New files stay in this session. Saved copies remain.',
                '新文件仅本次阅读，已有副本仍保留。',
              )}
        </span>
        <AutoSave history={history} />
      </div>
      {history.warning && <PreferenceWarning />}
      <div className="history-list panel">
        <div className="history-heading">
          <h2 id="history-title">
            <History />
            {t('File history', '历史文件')}
          </h2>
          <span className="muted">
            {entries.length} / {maxFiles} · {total} / 1 GiB
          </span>
          <button
            className="btn"
            disabled={!entries.length && !pending}
            onClick={() => setTarget('all')}
          >
            {t('Clear all', '清空全部')}
          </button>
        </div>
        {failure && (
          <p className="warn" role="status">
            {t(...messages[failure])}{' '}
            <button className="btn" onClick={history.refresh}>
              {t('Retry', '重试')}
            </button>
          </p>
        )}
        {!failure && history.status && isProblem(history.status) && (
          <p role="status" className="warn">
            {t(...messages[history.status])}
          </p>
        )}
        {pending > 0 && <p role="status">{t(...messages.saving)}</p>}
        {!entries.length && !pending && !failure && (
          <p className="muted">
            {history.enabled
              ? t(
                  'No saved files yet. Choose or drop a file to get started.',
                  '暂无历史文件。选择或拖入文件后，可在这里回看。',
                )
              : t('No saved files. Auto-save is off.', '暂无历史文件，自动保存已关闭。')}
          </p>
        )}
        <ul>
          {entries.map((entry) => (
            <li key={entry.id}>
              <button className="history-open" onClick={() => reopen(entry)} title={entry.name}>
                <FileText />
                <span className="min-w-0">
                  <b dir="auto">
                    {entry.name}
                    {entries.some((row) => row.id !== entry.id && row.name === entry.name) && (
                      <span className="history-version"> #{entry.id}</span>
                    )}
                  </b>
                  <span className="history-times">
                    <span>
                      {t('Saved', '保存')} {date.format(entry.saved)}
                    </span>
                    <span>
                      {t('Last opened', '最近打开')} {date.format(entry.opened)}
                    </span>
                  </span>
                </span>
                <span className="history-size">{bytes(entry.size)}</span>
              </button>
              <button
                className="btn history-delete"
                aria-label={t('Remove ', '删除 ') + entry.name}
                onClick={() => setTarget(entry)}
              >
                <Trash2 />
              </button>
            </li>
          ))}
        </ul>
        {entries.length > 0 && (
          <p className="muted">
            {t(
              'At the limit, the least recently opened copies are removed first.',
              '达到上限后，优先移除最久未打开的副本。',
            )}
          </p>
        )}
      </div>
      {target && (
        <Modal
          title={
            clear
              ? t('Clear file history?', '清空历史文件？')
              : t('Remove saved copy?', '删除历史副本？')
          }
          close={close}
        >
          <p className="break-all">
            {clear
              ? t(
                  'Clear all saved files (' +
                    entries.length +
                    ', ' +
                    total +
                    ') and cancel pending saves?',
                  '将删除 ' + entries.length + ' 份副本（' + total + '），并取消待保存的文件。',
                )
              : target.name + ' #' + target.id}
          </p>
          <p className="muted">
            {t(
              'Original files and your auto-save setting are unaffected.',
              '磁盘原文件和自动保存设置不受影响。',
            )}
          </p>
          {failed && (
            <p role="alert" className="warn">
              {t('Could not remove files. Try again.', '删除失败，请重试。')}
            </p>
          )}
          <div className="flex justify-end gap-2 mt-4">
            <button className="btn" disabled={busy} onClick={close}>
              {t('Cancel', '取消')}
            </button>
            <button className="primary" disabled={busy} onClick={confirm}>
              {clear ? t('Clear history', '确认清空') : t('Remove', '确认删除')}
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}
