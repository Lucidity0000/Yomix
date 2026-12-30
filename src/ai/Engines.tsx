import { useEffect, useRef, useState } from 'react'
import {
  Brain,
  Check,
  CircleStop,
  Cloud,
  Download,
  FolderOpen,
  HardDrive,
  Languages,
  Trash2,
  WifiOff,
} from 'lucide-react'
import { Dialog, Switch } from '../ui'
import { android, notify, useData } from '../store'
import { models, modelIds, install, installed, modelSize, remove, type ModelId } from './models'
import { useEngine, selectEngine, basic, engineName, type Source } from './service'

const network = !android || !!document.querySelector('meta[name="yomu-network"][content="opt-in"]')
export function Engines() {
  const c = useEngine()
  const [files, setFiles] = useState<ModelId[]>([])
  const [err, fail] = useState('')
  const [dialog, open] = useState<'cloud' | 'local' | 'vox' | ModelId>()
  const [method, via] = useState<'download' | 'import' | 'remove'>('download')
  const [consent, agree] = useState(false)
  const [busy, progress] = useState<{ id: ModelId; n: number }>()
  const task = useRef<AbortController | undefined>(undefined)
  const [url, address] = useState('')
  const [model, name] = useState('')
  const [token, key] = useState('')
  const [disk, space] = useState<number>()
  const s = useData()
  function refresh() {
    installed()
      .then(setFiles)
      .catch(() => fail('Local model storage is unavailable in this browser.'))
    navigator.storage
      ?.estimate?.()
      .then((v) => {
        if (v.quota) space(v.quota - (v.usage || 0))
      })
      .catch(() => {})
  }
  useEffect(() => {
    refresh()
    return () => task.current?.abort()
  }, [])
  function show(id: typeof dialog, m: typeof method = 'download') {
    open(id)
    via(m)
    agree(false)
    fail('')
    key('')
    address(id === 'local' ? 'http://127.0.0.1:8080/v1' : '')
    name('')
  }
  function connect(mode: Source) {
    try {
      selectEngine({
        ...basic,
        mode,
        ...(mode === 'local' || mode === 'cloud'
          ? { url: url.trim(), model: model.trim(), key: token.trim() }
          : {}),
      })
      show(undefined)
      notify(mode === 'dictionary' ? 'Using the offline dictionary' : 'Engine selected for this session')
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Invalid URL')
    }
  }
  async function save(id: ModelId, file?: File) {
    show(undefined)
    const job = new AbortController()
    task.current = job
    progress({ id, n: 0 })
    let last = 0
    try {
      await install(id, file, job.signal, (n) => {
        if (n !== last) {
          progress({ id, n })
          last = n
        }
      })
      notify('Model verified and installed')
      refresh()
    } catch (e) {
      if (!job.signal.aborted) fail(e instanceof Error ? e.message : 'Could not install model.')
    } finally {
      progress(undefined)
    }
  }
  async function uninstall(id: ModelId) {
    show(undefined)
    try {
      if (c.mode === id) selectEngine(basic)
      await remove(id)
      refresh()
      notify('Removed model. Learning records kept.')
    } catch {
      fail('Could not remove model. Please retry.')
    }
  }
  const localId = dialog === 'plamo' || dialog === 'plamo2' || dialog === 'qwen' ? dialog : null
  return (
    <>
      <div className="engine-current row">
        <div>
          <small>Active this session</small>
          <h2>{engineName(c)}</h2>
        </div>
        {c.mode === 'dictionary' ? (
          <WifiOff size={21} />
        ) : (
          <button className="outline" onClick={() => connect('dictionary')}>
            Disconnect
          </button>
        )}
      </div>
      <div className="row vertical">
        <b>On-device models</b>
        <small>
          Use one model at a time. Models stay on this device until removed. The reader starts in dictionary
          mode each session. Use a modern WebAssembly browser with 2 GB of free memory for smaller models.
        </small>
        <small>
          {modelSize(files.reduce((n, id) => n + models[id].size, 0))} installed{' '}
          {disk !== undefined && ' · ' + modelSize(disk) + ' available'}
        </small>
      </div>
      {modelIds.map((id) => {
        const m = models[id]
        return (
          <div className="model" key={id}>
            <div className="inline">
              {id !== 'qwen' ? <Languages size={19} /> : <Brain size={19} />}
              <b>{m.name}</b>
            </div>
            <p>
              {m.role} · {modelSize(m.size)} · Q4_0
            </p>
            {busy?.id === id ? (
              <div className="inline">
                <progress max={100} value={busy.n} />
                <small>{busy.n}%</small>
                <button className="link" onClick={() => task.current?.abort()}>
                  <CircleStop size={16} />
                  Cancel
                </button>
              </div>
            ) : (
              <div className="inline wrap">
                {files.includes(id) ? (
                  <>
                    <button className="outline" disabled={c.mode === id} onClick={() => connect(id)}>
                      {c.mode === id ? (
                        <>
                          <Check size={16} />
                          Active
                        </>
                      ) : (
                        'Use model'
                      )}
                    </button>
                    <button
                      className="icon"
                      aria-label={'Remove ' + m.name}
                      onClick={() => show(id, 'remove')}
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                ) : (
                  <>
                    {network && (
                      <button className="outline" disabled={!!busy} onClick={() => show(id)}>
                        <Download size={16} />
                        Download
                      </button>
                    )}
                    <button className="outline" disabled={!!busy} onClick={() => show(id, 'import')}>
                      <FolderOpen size={16} />
                      Import GGUF
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )
      })}
      {(c.mode === 'plamo' || c.mode === 'plamo2' || c.mode === 'qwen') && (
        <div className="row">
          <div>
            <b>Check context while reading</b>
            <small>
              Use the local model to verify visible matches in the selected JLPT range. Unverified matches
              stay in the original language. Battery saver disables background checks.
            </small>
          </div>
          <Switch
            label="Check context while reading"
            value={c.automatic}
            onChange={(automatic) => selectEngine({ ...c, automatic })}
          />
        </div>
      )}
      {!android && (
        <>
          <div className="row">
            <div>
              <b>VoxNexus MT 0.6B</b>
              <small>346 MiB · Requires the official runtime and an authorized model on this computer.</small>
            </div>
            <button className="outline" onClick={() => show('vox')}>
              Set up
            </button>
          </div>
          <div className="row">
            <div>
              <b>Local server</b>
              <small>Connect an OpenAI-compatible chat model running on this computer.</small>
            </div>
            <button className="outline" onClick={() => show('local')}>
              <HardDrive size={16} />
              Connect
            </button>
          </div>
        </>
      )}
      {network && (
        <>
          <div className="row">
            <div>
              <b>Cloud translation and tutor</b>
              <small>
                Optional. Only explicit questions and translation requests go to the service you choose.
                Charges may apply.
              </small>
            </div>
            <button className="outline" onClick={() => show('cloud')}>
              <Cloud size={16} />
              Set up
            </button>
          </div>
        </>
      )}
      {s.battery === 'on' && <small>Battery saver is on. Manual requests remain available.</small>}
      {err && !dialog && <p role="alert">{err}</p>}
      {dialog && (
        <Dialog
          close={() => show(undefined)}
          title={
            localId
              ? models[localId].name
              : dialog === 'vox'
                ? 'VoxNexus MT'
                : dialog === 'cloud'
                  ? 'Cloud service'
                  : 'Local server'
          }
        >
          <div className="stack">
            {localId ? (
              method === 'remove' ? (
                <>
                  <p>
                    Remove {modelSize(models[localId].size)} of local weights? Bookmarks, lookups and Too easy
                    marks will stay here.
                  </p>
                  <div className="actions">
                    <button className="outline" onClick={() => show(undefined)}>
                      Cancel
                    </button>
                    <button className="primary danger" onClick={() => uninstall(localId)}>
                      Remove model
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>
                    {models[localId].role}. {models[localId].license}
                  </p>
                  <code>{models[localId].file}</code>
                  {!android ? (
                    <a
                      className="link"
                      target="_blank"
                      rel="noreferrer"
                      href={
                        'https://huggingface.co/' + models[localId].repo + '/tree/' + models[localId].revision
                      }
                    >
                      Model files and terms ↗
                    </a>
                  ) : (
                    <small style={{ userSelect: 'text', overflowWrap: 'anywhere' }}>
                      https://huggingface.co/{models[localId].repo}/tree/{models[localId].revision}
                    </small>
                  )}
                  <label className="inline">
                    <input type="checkbox" checked={consent} onChange={(e) => agree(e.target.checked)} />
                    I’ve reviewed the terms and am authorized to use this model.
                  </label>
                  {method === 'import' ? (
                    <input
                      type="file"
                      aria-label="Local GGUF file"
                      accept=".gguf,application/octet-stream"
                      disabled={!consent}
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) save(localId, f)
                      }}
                    />
                  ) : (
                    <button className="primary" disabled={!consent} onClick={() => save(localId)}>
                      Download {modelSize(models[localId].size)} from Hugging Face
                    </button>
                  )}
                </>
              )
            ) : dialog === 'vox' ? (
              <>
                <p>
                  The official T5Gemma 2 runtime handles this translation model. Register for the weights,
                  then launch the included local connector with the official CLI and your model.
                </p>
                <a
                  className="link"
                  href="https://huggingface.co/voxnexusai/VoxNexus-MT-0.6B-GGUF"
                  target="_blank"
                  rel="noreferrer"
                >
                  VoxNexus model access ↗
                </a>
                {location.origin === 'null' ? (
                  <p>
                    Open the extension reader, desktop app or localhost web app to connect. A file opened
                    directly does not have a trusted origin.
                  </p>
                ) : (
                  <code>python3 tools/voxnexus.py --cli PATH --model FILE --origin {location.origin}</code>
                )}
                <small>Only the selected phrase goes to 127.0.0.1 on port 17439. No cloud fallback.</small>
                <button
                  className="primary"
                  disabled={location.origin === 'null'}
                  onClick={() => connect('vox')}
                >
                  Use local connector
                </button>
              </>
            ) : (
              <>
                <p>
                  Use a Chat Completions API that permits requests from {location.origin}. Connection details
                  stay in memory until disconnection or reload.
                </p>
                <input
                  type="text"
                  aria-label="API base URL"
                  placeholder="https://your-provider.example/v1"
                  spellCheck={false}
                  autoComplete="off"
                  value={url}
                  onChange={(e) => address(e.target.value)}
                />
                <input
                  type="text"
                  aria-label="Model name"
                  placeholder="Model name"
                  autoComplete="off"
                  value={model}
                  onChange={(e) => name(e.target.value)}
                />
                <input
                  type="password"
                  aria-label="Session API key"
                  autoComplete="off"
                  placeholder="Session API key (optional)"
                  value={token}
                  onChange={(e) => key(e.target.value)}
                />
                {dialog === 'cloud' && (
                  <label className="inline">
                    <input type="checkbox" checked={consent} onChange={(e) => agree(e.target.checked)} />I
                    agree to send the chosen term, up to one surrounding sentence, reference notes and my
                    tutor messages to this provider when I ask.
                  </label>
                )}
                <button
                  className="primary"
                  disabled={!url.trim() || !model.trim() || (!consent && dialog === 'cloud')}
                  onClick={() => connect(dialog)}
                >
                  Enable for this session
                </button>
              </>
            )}
            {err && <small role="alert">{err}</small>}
          </div>
        </Dialog>
      )}
    </>
  )
}
