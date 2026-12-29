import { useState, useEffect, useRef } from 'react'
import { Send, Languages, Settings2 } from 'lucide-react'
import { Dialog } from '../ui'
import { StudyPath } from '../StudyPath'
import { Gloss } from '../Reader'
import type { Lang, Match } from '../types'
import type { Unit } from '../session'
import { useData } from '../store'
import { contextFor, align } from './context'
import { useEngine, engineName, canTutor, translate, tutor } from './service'
import type { Message } from './models'

export function Tutor({
  unit,
  m,
  lang,
  close,
  setup,
}: {
  unit: Unit
  m: Match
  lang: Lang
  close: () => void
  setup: () => void
}) {
  const s = useData()
  const c = useEngine()
  const [input, edit] = useState('')
  const [history, record] = useState<Message[]>([])
  const [verified, verify] = useState<boolean>()
  const [err, fail] = useState('')
  const [running, run] = useState(false)
  const job = useRef<AbortController | undefined>(undefined)
  const log = useRef<HTMLDivElement>(null)
  const ctx = contextFor(unit.text, m, unit.lang, s.prefs.register)
  const zh = lang === 'zh'
  useEffect(() => () => job.current?.abort(), [c])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [history, running])
  function cancel() {
    job.current?.abort()
    job.current = undefined
    run(false)
  }
  async function ask(question?: string) {
    if (running) return
    const task = new AbortController()
    job.current = task
    const chat: Message[] = question ? [...history, { role: 'user', content: question }] : []
    fail('')
    run(true)
    if (question) {
      edit('')
      record(chat)
    } else verify(undefined)
    try {
      if (question) {
        const reply = await tutor(ctx, lang, chat, task.signal)
        if (!task.signal.aborted) record([...chat, { role: 'assistant', content: reply }])
      } else {
        const result = await translate(ctx, task.signal)
        if (!task.signal.aborted) verify(!!align(ctx, result, s.prefs, s.easy))
      }
    } catch (e) {
      if (!task.signal.aborted) {
        fail(
          e instanceof Error && /^The |^Install |^Could not |^Translation |^VoxNexus/.test(e.message)
            ? e.message
            : 'Request failed or timed out. Check the engine and try again.',
        )
        if (question) edit(question)
      }
    } finally {
      if (job.current === task) {
        job.current = undefined
        run(false)
      }
    }
  }
  return (
    <Dialog close={close} title="Study with tutor">
      <div className="stack tutor">
        <div className="source-line">{ctx.sentence}</div>
        {c.mode === 'dictionary' ? (
          <div>
            <Gloss entry={m.entry} lang={lang} />
          </div>
        ) : (
          <details className="word-summary">
            <summary>
              <b lang="ja">{m.entry.ja}</b> · {m.entry.kana} · {m.entry.meaning[lang]}
            </summary>
            <p>{m.entry.note[lang]}</p>
            <p lang="ja">{m.entry.example}</p>
            <small>{m.entry.exampleCredit}</small>
          </details>
        )}
        <StudyPath entry={m.entry} lang={lang} />
        <div className="between wrap">
          <b>{engineName(c)}</b>
          <button className="link" onClick={setup}>
            <Settings2 size={16} />
            {c.mode === 'dictionary' ? 'Set up tutor' : 'Change engine'}
          </button>
        </div>
        {c.mode === 'dictionary' ? (
          <small>
            For follow-up questions, choose an on-device tutor or connect a server. Dictionary notes always
            work offline.
          </small>
        ) : (
          <>
            {c.mode === 'cloud' && (
              <small>
                When you ask, the service at {new URL(c.url).host} receives the term, sentence above, relevant
                reference notes and recent messages.
              </small>
            )}
            <div className="inline wrap">
              <button className="outline" disabled={running} onClick={() => ask()}>
                <Languages size={16} />
                Check wording
              </button>
              {canTutor(c) && (
                <button
                  className="outline"
                  disabled={running}
                  onClick={() =>
                    ask(zh ? '請說明文法與用法。' : 'Explain the grammar and when to use this form.')
                  }
                >
                  Explain grammar
                </button>
              )}
              {canTutor(c) && (
                <button
                  className="outline"
                  disabled={running}
                  onClick={() =>
                    ask(
                      zh
                        ? '請再給一個自然的例句。'
                        : 'Give another natural example with a reading and translation.',
                    )
                  }
                >
                  Another example
                </button>
              )}
            </div>
            {verified !== undefined && (
              <div className="source-line" role="status">
                {verified
                  ? 'The translation matches this dictionary form.'
                  : 'Couldn’t verify this wording against the dictionary.'}
                {!verified && (
                  <button
                    className="link"
                    onClick={() => {
                      unit.reject(m)
                      close()
                    }}
                  >
                    Restore original
                  </button>
                )}
              </div>
            )}
            {canTutor(c) && (
              <>
                {!!history.length && (
                  <div className="chat" ref={log} role="log">
                    {history.map((v, i) => (
                      <div className={v.role} key={i}>
                        {v.content}
                      </div>
                    ))}
                  </div>
                )}
                <form
                  className="inline"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (input.trim()) void ask(input.trim())
                  }}
                >
                  <input
                    type="text"
                    aria-label="Ask tutor"
                    placeholder={history.length ? 'Ask a follow-up…' : 'Ask about this expression…'}
                    value={input}
                    onChange={(e) => edit(e.target.value)}
                    maxLength={360}
                  />
                  <button
                    type="submit"
                    aria-label="Send question"
                    className="primary"
                    disabled={running || !input.trim()}
                  >
                    <Send size={17} />
                  </button>
                </form>
                <small>AI answers can be inaccurate. Closing clears this conversation.</small>
              </>
            )}
            {running && (
              <div className="between" role="status">
                Working with {engineName(c)}…
                <button className="link" onClick={cancel}>
                  Cancel
                </button>
              </div>
            )}
            {err && <small role="alert">{err}</small>}
          </>
        )}
      </div>
    </Dialog>
  )
}
