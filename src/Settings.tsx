import { useState } from 'react'
import type { ReactNode } from 'react'
import {
  BookOpen,
  BringToFront,
  Check,
  ChevronRight,
  Database,
  Download,
  GraduationCap,
  Moon,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react'
import { topics } from './dictionary'
import type { Kind, Preferences, Register, Site, State } from './types'
import { levels } from './types'
import { change, extension, android, notify, useData } from './store'
import { Density, Dialog, FontSize, Language, Limit, Switch, Theme } from './ui'
import { WordCollection } from './Library'
import { clearCache } from './engine'

export type Tab = 'Reading' | 'Learning' | 'Apps & sites' | 'Appearance' | 'Data & privacy'
const tabs = [
  ['Reading', BookOpen],
  ['Learning', GraduationCap],
  ['Apps & sites', BringToFront],
  ['Appearance', Moon],
  ['Data & privacy', Database],
] as const
function Row({ title, info, children }: { title: string; info?: string; children: ReactNode }) {
  return (
    <div className="row">
      <div>
        <b>{title}</b>
        {info && <small>{info}</small>}
      </div>
      {children}
    </div>
  )
}
function Options<T extends string>({
  value,
  set,
  options,
  label,
}: {
  value: T
  set: (v: T) => void
  options: readonly (readonly [T, string])[]
  label: string
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => set(e.target.value as T)}>
      {options.map(([v, n]) => (
        <option key={v} value={v}>
          {n}
        </option>
      ))}
    </select>
  )
}
function Multi<T extends string>({
  values,
  set,
  options,
}: {
  values: T[]
  set: (v: T[]) => void
  options: readonly (readonly [T, string])[]
}) {
  return (
    <div className="tags">
      {options.map(([value, name]) => (
        <button
          key={value}
          aria-pressed={values.includes(value)}
          onClick={() => set(values.includes(value) ? values.filter((v) => v !== value) : [...values, value])}
        >
          {values.includes(value) && <Check size={14} />}
          {name}
        </button>
      ))}
    </div>
  )
}
function PreferencesForm({ p, set }: { p: Preferences; set: (patch: Partial<Preferences>) => void }) {
  const opts = levels.map((l) => [l, l] as const)
  return (
    <>
      <Row title="JLPT range" info="From beginner (N5) to advanced (N1)">
        <div className="inline">
          <Options
            label="Minimum JLPT difficulty"
            value={p.min}
            set={(min) => set({ min, ...(levels.indexOf(min) > levels.indexOf(p.max) ? { max: min } : {}) })}
            options={opts}
          />
          to
          <Options
            label="Maximum JLPT difficulty"
            value={p.max}
            set={(max) => set({ max, ...(levels.indexOf(max) < levels.indexOf(p.min) ? { min: max } : {}) })}
            options={opts}
          />
        </div>
      </Row>
      <Density p={p} set={set} />
      <Limit p={p} set={set} />
      <div className="row vertical">
        <b>Replacement length</b>
        <Multi<Kind>
          values={p.kinds}
          set={(kinds) => set({ kinds })}
          options={[
            ['word', 'Words'],
            ['expression', 'Expressions'],
            ['clause', 'Short clauses'],
          ]}
        />
      </div>
      <Row title="Register" info="Prefer these forms when available.">
        <Options<Register>
          label="Register"
          value={p.register}
          set={(register) => set({ register })}
          options={['casual', 'neutral', 'polite', 'formal'].map((k) => [
            k as Register,
            k[0].toUpperCase() + k.slice(1),
          ])}
        />
      </Row>
      <div className="row vertical">
        <b>Preferred topics</b>
        <Multi values={p.topics} set={(topics) => set({ topics })} options={topics.map((t) => [t, t])} />
      </div>
    </>
  )
}
function Sources() {
  const s = useData()
  const [draft, edit] = useState('')
  const [error, fail] = useState('')
  const [profile, open] = useState('')
  function setSite(name: string, patch: Partial<Site>) {
    void change((old) => ({ sites: { ...old.sites, [name]: { ...old.sites[name], ...patch } } }))
  }
  const p = profile ? { ...s.prefs, ...s.sites[profile]?.profile } : s.prefs
  return (
    <>
      <Row title="Pause everywhere">
        <Switch label="Pause everywhere" value={s.paused} onChange={(paused) => change({ paused })} />
      </Row>
      {!android && (
        <>
          {extension && (
            <Row
              title="Browser content"
              info="Automatic mode only processes visible text on sites you enable in the extension."
            >
              <Options
                label="Browser content"
                value={s.mode}
                set={(mode) => change({ mode })}
                options={[
                  ['selection', 'Selected text'],
                  ['automatic', 'Automatic'],
                ]}
              />
            </Row>
          )}
          <div className="row vertical">
            <b>Browser extension</b>
            {extension ? (
              <small>
                Use the extension toolbar to grant access on each site. Sites stay off until you give
                permission.
              </small>
            ) : (
              <>
                <small>
                  The Chromium extension can read selections or automatically sample text from sites you
                  enable. Browser permissions, preferences and learning history are local to each
                  installation. Manage site profiles in the extension’s Settings.
                </small>
                <a className="outline" download href="./yomu-extension.zip">
                  <Download size={16} />
                  Download extension
                </a>
                <details>
                  <summary>Installation instructions</summary>
                  <p>
                    Unzip the download. Open Manage extensions in Chrome or Edge, turn on Developer mode,
                    choose Load unpacked and select the extracted folder. Pin Yomu, select some text on a
                    regular webpage and open Yomu from the toolbar.
                  </p>
                </details>
              </>
            )}
          </div>
        </>
      )}
      <div className="row vertical">
        <b>Sources</b>
        {extension && (
          <>
            <form
              className="inline"
              onSubmit={(e) => {
                e.preventDefault()
                try {
                  const url = new URL(draft.includes('://') ? draft : 'https://' + draft)
                  const name = url.hostname
                  if (!/^https?:$/.test(url.protocol) || !name.includes('.') || s.sites[name])
                    throw new Error()
                  setSite(name, { status: 'paused' })
                  edit('')
                  fail('')
                } catch {
                  fail('Enter a new domain, such as example.org.')
                }
              }}
            >
              <input
                placeholder="example.org"
                aria-label="Website"
                value={draft}
                onChange={(e) => edit(e.target.value)}
              />
              <button className="outline">
                <Plus size={17} />
                Add site
              </button>
            </form>
            {error && <small role="alert">{error}</small>}
          </>
        )}
      </div>
      {Object.entries(s.sites).map(([name, site]) => (
        <div className="row site" key={name}>
          <b>{name === 'reader' ? 'Yomu reader' : name}</b>
          <div className="inline">
            <Options
              label={name + ' status'}
              value={site.status}
              set={(status) => setSite(name, { status })}
              options={[
                ['enabled', 'Enabled'],
                ['paused', 'Paused'],
                ['excluded', 'Excluded'],
              ]}
            />
            {name !== 'reader' && (
              <button className="icon" aria-label={'Profile for ' + name} onClick={() => open(name)}>
                <Settings2 size={19} />
              </button>
            )}
          </div>
        </div>
      ))}
      {!extension && (
        <div className="row vertical">
          <b>Share text on Android</b>
          <small>
            {!android && 'Install Yomu from your browser menu. '}Select text in a supported app and share it
            to Yomu, or paste it into New text.
          </small>
        </div>
      )}
      {profile && (
        <Dialog title={profile} close={() => open('')}>
          <div className="settings-body">
            <PreferencesForm
              p={p}
              set={(patch) => setSite(profile, { profile: { ...s.sites[profile].profile, ...patch } })}
            />
          </div>
          <div className="actions">
            <button className="link" onClick={() => setSite(profile, { profile: undefined })}>
              Use global preferences
            </button>
            <button className="primary" onClick={() => open('')}>
              Done
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}

export function Settings({
  tab,
  go,
  erase,
  setLang,
}: {
  tab: Tab
  go: (t: Tab) => void
  erase: () => void
  setLang: (l: State['language']) => void
}) {
  const s = useData()
  const [showEasy, show] = useState(true)
  const [confirm, ask] = useState(false)
  return (
    <main className="contained settings-page">
      <h1 className="page-head">Settings</h1>
      <div className="settings-layout">
        <div className="section-nav">
          {tabs.map(([name, Icon]) => (
            <button aria-pressed={name === tab} key={name} onClick={() => go(name)}>
              <Icon size={18} />
              {name}
            </button>
          ))}
        </div>
        <section className="panel box">
          <h2>{tab}</h2>
          <div className="settings-body">
            {tab === 'Reading' && (
              <>
                <Row title="Source language">
                  <Language lang={s.language} setLang={setLang} />
                </Row>
                <Row title="Explain in">
                  <Options
                    label="Explanation language"
                    value={s.explainLang}
                    set={(explainLang) => change({ explainLang })}
                    options={[
                      ['source', 'Source language'],
                      ['en', 'English'],
                      ['zh', '繁體中文'],
                    ]}
                  />
                </Row>
                <PreferencesForm
                  p={s.prefs}
                  set={(patch) => change((v) => ({ prefs: { ...v.prefs, ...patch } }))}
                />
                {!android && (
                  <Row title="Hold to reveal originals">
                    <Options
                      label="Reveal shortcut"
                      value={s.shortcut}
                      set={(shortcut) => change({ shortcut })}
                      options={['Alt', 'Shift', 'Control'].map((k) => [k, k])}
                    />
                  </Row>
                )}
              </>
            )}
            {tab === 'Learning' && (
              <>
                <Row
                  title="Reverse recall"
                  info="Sometimes show a previously explained word in the original language first."
                >
                  <Switch
                    label="Reverse recall"
                    value={s.reverse}
                    onChange={(reverse) => change({ reverse })}
                  />
                </Row>
                <Row
                  title="Adaptive suggestions"
                  info="Suggest fewer replacements after repeated explanations."
                >
                  <Switch
                    label="Adaptive suggestions"
                    value={s.adaptive}
                    onChange={(adaptive) => change({ adaptive })}
                  />
                </Row>
                <button
                  className="between easy-toggle"
                  aria-expanded={showEasy}
                  onClick={() => show(!showEasy)}
                >
                  Too easy <span className="pill">{Object.keys(s.easy).length}</span>
                  <ChevronRight size={17} />
                </button>
              </>
            )}
            {tab === 'Appearance' && (
              <>
                <Row title="Theme">
                  <Theme />
                </Row>
                <FontSize />
              </>
            )}
            {tab === 'Apps & sites' && <Sources />}
            {tab === 'Data & privacy' && (
              <>
                <Row
                  title="Translation engine"
                  info="Offline matching and explanations. No models or cloud service connected."
                >
                  <span className="label">Dictionary only</span>
                </Row>
                {extension && (
                  <Row title="Battery saver" info="Reduce automatic sampling on enabled sites.">
                    <Options
                      label="Battery saver"
                      value={s.battery}
                      set={(battery) => change({ battery })}
                      options={[
                        ['auto', 'Follow device'],
                        ['on', 'On'],
                        ['off', 'Off'],
                      ]}
                    />
                  </Row>
                )}
                <Row
                  title="Translation cache"
                  info="Release the in-memory dictionary index without losing learning records."
                >
                  <button
                    className="outline"
                    onClick={() => {
                      clearCache()
                      notify('Translation cache cleared')
                    }}
                  >
                    Clear translation cache
                  </button>
                </Row>
                <Row
                  title="Learning data"
                  info="Saved locally in this installation. Erase bookmarks, lookups, review dates, wishlist and Too easy marks."
                >
                  <button className="outline danger" onClick={() => ask(true)}>
                    <Trash2 size={16} />
                    Erase learning data
                  </button>
                </Row>
              </>
            )}
          </div>
          {tab === 'Learning' && showEasy && <WordCollection view="Too easy" />}
        </section>
      </div>
      {confirm && (
        <Dialog small title="Erase all learning data?" close={() => ask(false)}>
          <p>
            This permanently erases your learning records on this installation. Reading preferences will stay
            the same.
          </p>
          <div className="actions">
            <button className="outline" onClick={() => ask(false)}>
              Cancel
            </button>
            <button
              className="primary danger"
              onClick={() => {
                erase()
                ask(false)
              }}
            >
              Erase all data
            </button>
          </div>
        </Dialog>
      )}
    </main>
  )
}
