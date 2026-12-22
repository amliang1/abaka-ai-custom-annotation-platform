import { useCallback, useEffect, useRef, useState } from 'react'
import { AudioLines, Crosshair, Pause, Play, Plus, Trash2 } from 'lucide-react'
import type { EditorProps, Turn, TurnsField } from '../../shared/types.ts'
import { turnTimingIssue } from '../../shared/validation.ts'
import './audio.css'

type AudioProps = EditorProps<TurnsField, Turn[]>

function seconds(time: number) {
  return Math.round(time * 100) / 100
}

function clock(time: number) {
  const ticks = Math.round(time * 100)
  return `${Math.floor(ticks / 6000)}:${((ticks % 6000) / 100).toFixed(2).padStart(5, '0')}`
}

function TimeInput({ label, value, duration, onChange }: {
  label: string; value: number; duration: number; onChange: (time: number) => void
}) {
  const [draft, setDraft] = useState<string>()
  return (
    <input type="number" min={0} max={seconds(duration) || undefined} step="0.01" aria-label={label}
      value={draft ?? (seconds(value) === value ? value.toFixed(2) : value)} onBlur={() => setDraft(undefined)}
      onChange={event => {
        const input = event.currentTarget
        setDraft(input.value)
        if (Number.isFinite(input.valueAsNumber)) onChange(input.valueAsNumber)
      }} />
  )
}

async function waveform(source: string, signal: AbortSignal) {
  const response = await fetch(source, { signal })
  if (!response.ok) return ''
  const context = new OfflineAudioContext(1, 1, 16000)
  const buffer = await context.decodeAudioData(await response.arrayBuffer())
  const samples = buffer.getChannelData(0)
  const width = samples.length / 240
  return Array.from({ length: 240 }, (_, index) => {
    let peak = 0
    for (let sample = Math.floor(index * width); sample < (index + 1) * width; sample++) {
      peak = Math.max(peak, Math.abs(samples[sample]))
    }
    const height = Math.max(1, Math.sqrt(peak) * 28)
    return `M${index * 3 + 1} ${30 - height}v${height * 2}`
  }).join('')
}

function Timeline({ source, duration, time, seek }: {
  source: string; duration: number; time: number; seek: (position: number) => void
}) {
  const [path, setPath] = useState('')
  useEffect(() => {
    if ((!source.startsWith('/') && !source.startsWith('blob:')) || !duration || duration > 120) return
    const controller = new AbortController()
    waveform(source, controller.signal).then(data => {
      if (!controller.signal.aborted) setPath(data)
    }).catch(() => {
      if (!controller.signal.aborted) setPath('')
    })
    return () => controller.abort()
  }, [source, duration])

  const progress = duration ? Math.min(100, time / duration * 100) : 0
  const shape = path || 'M0 30H720'
  return (
    <div className="au-timeline">
      <svg viewBox="0 0 720 60" preserveAspectRatio="none" aria-hidden="true" strokeWidth={path ? 2 : 4}>
        <path d={shape} stroke="#abb9d0" />
        <path d={shape} stroke="var(--primary)" style={{ clipPath: `inset(0 ${100 - progress}% 0 0)` }} />
      </svg>
      <span style={{ left: `${progress}%` }} />
      <input type="range" aria-label="Seek recording" min={0} max={duration || 1} step="0.01"
        value={time} disabled={!duration} aria-valuetext={`${clock(time)} of ${clock(duration)}`}
        onChange={event => seek(event.currentTarget.valueAsNumber)} />
    </div>
  )
}

export function AudioEditor(props: AudioProps) {
  return <Recording key={props.source} {...props} />
}

function Recording({ field, source, title, value, onChange, readOnly }: AudioProps) {
  const audio = useRef<HTMLAudioElement>(null)
  const previewIndex = useRef<number | null>(null)
  const turns = useRef<HTMLOListElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const focusTurn = useRef<number | null>(null)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')

  const syncTime = useCallback(() => {
    const media = audio.current
    if (!media) return
    const turn = previewIndex.current === null ? undefined : value[previewIndex.current]
    if (turn && media.currentTime >= turn.end) {
      previewIndex.current = null
      media.pause()
      media.currentTime = Math.max(0, turn.end)
    }
    setTime(media.currentTime)
  }, [value])

  useEffect(() => {
    const media = audio.current
    return () => media?.pause()
  }, [])

  useEffect(() => {
    if (!playing) return
    let frame: number
    function tick() {
      syncTime()
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [playing, syncTime])

  useEffect(() => {
    if (focusTurn.current === null) return
    const target = turns.current?.children[focusTurn.current]?.querySelector('textarea') ?? addButton.current
    target?.focus()
    target?.scrollIntoView({ block: 'nearest' })
    focusTurn.current = null
  }, [value.length])

  function seek(position: number) {
    previewIndex.current = null
    if (audio.current) audio.current.currentTime = Math.min(position, duration)
    syncTime()
  }

  function play(index?: number) {
    const media = audio.current
    if (!media) return
    if (index !== undefined) seek(value[index].start)
    else if (media.ended) seek(0)
    previewIndex.current = index ?? null
    media.play().catch(reason => {
      if (reason.name !== 'AbortError') setError('Playback failed. Try loading the recording again.')
    })
  }

  function update(index: number, change: Partial<Turn>) {
    if (previewIndex.current === index && change.start !== undefined && audio.current && change.start > audio.current.currentTime) {
      previewIndex.current = null
      audio.current.pause()
    }
    onChange(value.map((turn, position) => position === index ? { ...turn, ...change } : turn))
  }

  function removeTurn(index: number) {
    if (previewIndex.current === index) {
      previewIndex.current = null
      audio.current?.pause()
    } else if (previewIndex.current !== null && index < previewIndex.current) {
      previewIndex.current--
    }
    focusTurn.current = Math.min(index, value.length - 2)
    onChange(value.filter((_, position) => position !== index))
  }

  const last = value.at(-1)
  const atLimit = !!last && duration > 0 && last.end >= seconds(duration)

  function addTurn() {
    if (atLimit) return
    const now = seconds(audio.current?.currentTime ?? 0)
    const start = Math.max(last?.end ?? 0, now < seconds(duration) ? now : 0)
    const end = Math.min(seconds(start + 1), seconds(duration) || start + 1)
    const speaker = field.speakers[last ? (field.speakers.indexOf(last.speaker) + 1) % field.speakers.length : 0]
    focusTurn.current = value.length
    onChange([...value, { start, end, speaker, text: '' }])
  }

  return (
    <section className="relay-audio" aria-label={field.label}>
      <audio ref={audio} src={source} preload="metadata" aria-label={title}
        onDurationChange={event => {
          const length = event.currentTarget.duration
          if (Number.isFinite(length) && length > 0) setDuration(length)
        }}
        onTimeUpdate={syncTime} onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); syncTime() }}
        onError={() => {
          setPlaying(false)
          setError('Could not load this recording. Check the source or try again.')
        }} />
      <div className="au-player">
        {error ? <>
          <span role="alert">{error}</span>
          <button type="button" onClick={() => {
            previewIndex.current = null
            setError('')
            setDuration(0)
            setTime(0)
            setPlaying(false)
            if (audio.current) audio.current.defaultPlaybackRate = 1
            audio.current?.load()
          }}>Retry</button>
        </> : <>
          <button className="au-transport" type="button" aria-label={playing ? 'Pause recording' : 'Play recording'}
            onClick={() => playing ? audio.current?.pause() : play()}>
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>
          <span className="au-clock">{duration ? <>{clock(time)} <span>/ {clock(duration)}</span></> : 'Loading audio…'}</span>
          <Timeline source={source} duration={duration} time={time} seek={seek} />
          <select aria-label="Playback speed" defaultValue="1" onChange={event => {
            if (audio.current) audio.current.defaultPlaybackRate = audio.current.playbackRate = Number(event.target.value)
          }}>
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map(rate => <option key={rate} value={rate}>{rate}×</option>)}
          </select>
        </>}
      </div>
      <div className="au-heading">
        <div>
          <h3>{field.label} <span>{value.length} {value.length === 1 ? 'turn' : 'turns'}</span></h3>
          {field.help && <p>{field.help}</p>}
          {!readOnly && atLimit && <p>To add another turn, end the last one before {seconds(duration)} s.</p>}
        </div>
        {!readOnly && <button ref={addButton} type="button" className="au-add" disabled={atLimit} onClick={addTurn}>
          <Plus size={16} /> Add turn
        </button>}
      </div>
      {!value.length && <div className="au-empty">
        <AudioLines size={28} aria-hidden="true" />
        <strong>No turns yet</strong>
        {!readOnly && <p>Pause at the first word and add a turn. Use <Crosshair size={14} aria-label="the capture button" /> to copy the playback time.</p>}
      </div>}
      <ol className="au-turns" ref={turns}>
        {value.map((turn, index) => {
          const number = index + 1
          const active = time >= turn.start && time < turn.end
          const invalid = turn.start < 0 || turn.end <= turn.start
          const problem = turnTimingIssue(index, turn.start, turn.end, value[index - 1]?.end ?? 0)
            ?? (duration && turn.end > seconds(duration) ? `Turn ${number} ends after the recording (${seconds(duration)} s).` : '')
          const pause = active && playing
          return (
            <li key={index} aria-current={active ? 'time' : undefined}>
              <div className="au-tools">
                <span className="au-index">{String(number).padStart(2, '0')}</span>
                <button type="button" className="au-preview" aria-label={`${pause ? 'Pause' : 'Play'} turn ${number}`}
                  disabled={invalid || turn.start >= duration || !!error} onClick={() => pause ? audio.current?.pause() : play(index)}>
                  {pause ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                </button>
                {readOnly ? <>
                  <strong>{turn.speaker}</strong>
                  <span className="au-stamp">{clock(turn.start)} – {clock(turn.end)}</span>
                </> : <>
                  <select aria-label={`Speaker for turn ${number}`} value={turn.speaker}
                    onChange={event => update(index, { speaker: event.target.value })}>
                    {field.speakers.map(speaker => <option key={speaker}>{speaker}</option>)}
                  </select>
                  <div className="au-times">
                    {(['start', 'end'] as const).map(boundary => (
                      <div className="au-time" key={boundary}>
                        <span>{boundary === 'start' ? 'Start' : 'End'}</span>
                        <TimeInput label={`Turn ${number} ${boundary} in seconds`} duration={duration}
                          value={turn[boundary]} onChange={time => update(index, { [boundary]: time })} />
                        <button type="button" title={`Set ${boundary} to playback time`}
                          aria-label={`Set turn ${number} ${boundary} to playback time`} disabled={!duration || !!error}
                          onClick={() => update(index, { [boundary]: seconds(audio.current!.currentTime) })}>
                          <Crosshair size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <button type="button" className="au-remove" aria-label={`Remove turn ${number}`} title="Remove turn"
                    onClick={() => removeTurn(index)}><Trash2 size={16} /></button>
                </>}
              </div>
              {readOnly ? <p className="au-text">{turn.text}</p>
                : <textarea rows={2} aria-label={`Transcript for turn ${number}`} value={turn.text}
                    placeholder="Type what you hear…" onChange={event => update(index, { text: event.target.value })} />}
              {problem && <p className="au-problem">{problem}</p>}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
