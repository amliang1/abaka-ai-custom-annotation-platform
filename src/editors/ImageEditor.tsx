import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import { Check, ChevronDown, ChevronRight, ImageOff, Maximize, Minus, MousePointer2, Plus, SquareDashed, Trash2 } from 'lucide-react'
import type { Box, BoxesField, EditorProps, Problem } from '../../shared/types.ts'
import { PdfPage } from './PdfPage.tsx'
import './image.css'

type Props = EditorProps<BoxesField, Box[] | Problem[]> & { page?: number; grouped: boolean }
type Point = { x: number; y: number }
type Size = { width: number; height: number }
const corners = ['nw', 'ne', 'se', 'sw'] as const
type Operation = 'draw' | 'move' | typeof corners[number]
type Drag = { id: number; start: Point } & (
  | { operation: 'pan' }
  | { operation: Operation; index: number; box: Box }
)

const colors = ['#2456df', '#bc246a', '#008162', '#7940c9', '#bc4b0d', '#086c93']
const colorFor = (index: number) => colors[index] ?? `hsl(${index * 137.5} 75% 35%)`
const clamp = (value: number, lower = 0, upper = 1) => Math.max(lower, Math.min(upper, value))

function transform(box: Box, operation: Operation, delta: Point, minimum: Size): Box {
  if (operation === 'move') {
    return { ...box, x: clamp(box.x + delta.x, 0, 1 - box.width), y: clamp(box.y + delta.y, 0, 1 - box.height) }
  }
  if (operation === 'draw') {
    const endX = clamp(box.x + delta.x)
    const endY = clamp(box.y + delta.y)
    return {
      label: box.label, x: Math.min(box.x, endX), y: Math.min(box.y, endY),
      width: Math.abs(endX - box.x), height: Math.abs(endY - box.y),
    }
  }
  const right = box.x + box.width
  const bottom = box.y + box.height
  const minWidth = Math.min(box.width, minimum.width)
  const minHeight = Math.min(box.height, minimum.height)
  const left = operation.includes('w') ? clamp(box.x + delta.x, 0, right - minWidth) : box.x
  const top = operation.includes('n') ? clamp(box.y + delta.y, 0, bottom - minHeight) : box.y
  return {
    label: box.label, x: left, y: top,
    width: operation.includes('e') ? clamp(box.width + delta.x, minWidth, 1 - left) : right - left,
    height: operation.includes('s') ? clamp(box.height + delta.y, minHeight, 1 - top) : bottom - top,
  }
}

function pointInImage(image: HTMLElement, clientX: number, clientY: number): Point {
  const rect = image.getBoundingClientRect()
  return { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height }
}

export function ImageEditor(props: Props) {
  return <Workbench key={`${props.field.id}:${props.source}:${props.title}`} {...props} />
}

function Workbench({ field, source, page, title, value: regions, onChange: changeRegions, readOnly, grouped }: Props) {
  const groups = grouped ? regions as Problem[] : [{ number: 1, boxes: regions as Box[] }]
  const [activeGroup, setActiveGroup] = useState(0)
  const problem = groups[activeGroup]
  const value = problem.boxes
  const allBoxes = groups.flatMap(group => group.boxes)
  function onChange(boxes: Box[]) {
    changeRegions(grouped ? groups.with(activeGroup, { ...problem, boxes }) : boxes)
  }
  const viewport = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLDivElement>(null)
  const inspector = useRef<HTMLDivElement>(null)
  const activeRow = useRef<HTMLDivElement>(null)
  const activeProblem = useRef<HTMLDivElement>(null)
  const zoomCenter = useRef<Point>({ x: 0.5, y: 0.5 })
  const centeredScroll = useRef<Point | null>(null)
  const initialFit = useRef(!!page)
  const [area, setArea] = useState<Size>({ width: 0, height: 0 })
  const [size, setSize] = useState<Size | null>(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [selected, setSelected] = useState<number | null>(value.length ? 0 : null)
  const [newLabel, setNewLabel] = useState(field.classes[0])
  const [drawing, setDrawing] = useState(!readOnly && !value.length)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [draft, setDraft] = useState<Box | null>(null)
  const current = selected === null ? undefined : value[selected]
  const draw = drawing && !readOnly
  const label = current?.label ?? newLabel
  const gutter = area.width > 600 ? 24 : 16
  const scale = size ? Math.max(0, Math.min((area.width - 2 * gutter) / size.width, (area.height - 2 * gutter) / size.height)) * zoom : 0
  const width = (size?.width ?? 0) * scale
  const height = (size?.height ?? 0) * scale
  const minimum = { width: Math.min(1, 4 / width), height: Math.min(1, 4 / height) }

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setArea({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(viewport.current!)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (scale) centerView(zoomCenter.current)
  }, [zoom, area, scale])

  useLayoutEffect(() => {
    if (!initialFit.current || !scale) return
    initialFit.current = false
    focusPage()
  }, [scale])

  useLayoutEffect(() => {
    const panel = inspector.current!
    const row = (activeRow.current ?? activeProblem.current)?.getBoundingClientRect()
    if (!row || panel.scrollHeight <= panel.clientHeight) return
    const bounds = panel.getBoundingClientRect()
    if (row.bottom > bounds.bottom) panel.scrollTop += row.bottom - bounds.bottom + 8
    if (row.top < bounds.top) panel.scrollTop -= bounds.top - row.top + 8
  }, [selected, activeGroup])

  function centerView(point: Point) {
    const view = viewport.current!
    const photo = image.current!
    zoomCenter.current = point
    view.scrollLeft = photo.offsetLeft + photo.offsetWidth * point.x - view.clientWidth / 2
    view.scrollTop = photo.offsetTop + photo.offsetHeight * point.y - view.clientHeight / 2
    // Keep the desired location when a narrow layout can only fit part of the pan.
    centeredScroll.current = { x: view.scrollLeft, y: view.scrollTop }
  }

  function visibleCenter() {
    const view = viewport.current!
    const rect = view.getBoundingClientRect()
    return pointInImage(image.current!, rect.left + view.clientWidth / 2, rect.top + view.clientHeight / 2)
  }

  function rememberPan() {
    const view = viewport.current!
    const centered = centeredScroll.current
    if (centered && view.scrollLeft === centered.x && view.scrollTop === centered.y) return
    // A resize may clamp the old scroll offsets before the observer updates the image.
    if (scale && zoom > 1 && view.clientWidth === Math.round(area.width) && view.clientHeight === Math.round(area.height)) {
      centeredScroll.current = null
      zoomCenter.current = visibleCenter()
    }
  }

  function changeZoom(next: number) {
    if (!scale || drag) return
    zoomCenter.current = zoom <= 1 && current
      ? { x: current.x + current.width / 2, y: current.y + current.height / 2 }
      : visibleCenter()
    setZoom(clamp(next, 0.5, 4))
  }

  function focusPage(boxes = allBoxes) {
    if (!scale || drag) return
    const fitWidth = (area.width - gutter * 2) / (width / zoom)
    let target = fitWidth
    zoomCenter.current = { x: 0.5, y: 0 }
    if (boxes.length) {
      const left = Math.min(...boxes.map(box => box.x))
      const top = Math.min(...boxes.map(box => box.y))
      const right = Math.max(...boxes.map(box => box.x + box.width))
      const bottom = Math.max(...boxes.map(box => box.y + box.height))
      const fitHeight = (area.height - gutter * 2) / (height / zoom)
      target = Math.min(fitWidth / (right - left), fitHeight / (bottom - top))
      zoomCenter.current = { x: (left + right) / 2, y: (top + bottom) / 2 }
    }
    const next = clamp(Math.floor(target * 4) / 4, 1, 4)
    if (next === zoom) centerView(zoomCenter.current)
    else setZoom(next)
  }

  function select(index: number | null, reveal = false, groupIndex = activeGroup) {
    setActiveGroup(groupIndex)
    setDrawing(false)
    setSelected(index)
    if (index === null) return
    const box = groups[groupIndex].boxes[index]
    setNewLabel(box.label)
    if (reveal && zoom > 1) {
      centerView({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
    }
  }

  function startDrawing(name?: string) {
    if (readOnly || drag) return
    const unused = field.requiredClasses && [...field.requiredClasses, ...field.classes].find(name => !value.some(box => box.label === name))
    setNewLabel(name ?? unused ?? label)
    setDrawing(true)
    setSelected(null)
    viewport.current?.focus({ preventScroll: true })
  }

  function replace(index: number, box: Box) {
    const original = value[index]
    if (readOnly || !original || (original.label === box.label && original.x === box.x && original.y === box.y
      && original.width === box.width && original.height === box.height)) return
    onChange(value.map((item, position) => position === index ? box : item))
  }

  function add(box: Box) {
    if (readOnly) return
    onChange([...value, box])
    setSelected(value.length)
    setDrawing(false)
  }

  function remove(index: number) {
    if (readOnly || drag) return
    onChange(value.filter((_, position) => position !== index))
    if (selected !== null && selected >= index) {
      setSelected(selected === index ? null : selected - 1)
    }
    viewport.current?.focus({ preventScroll: true })
  }

  function activateProblem(index: number, group: Problem) {
    setActiveGroup(index)
    setSelected(null)
    setDrawing(!readOnly && !group.boxes.length)
    setNewLabel(field.requiredClasses?.[0] ?? field.classes[0])
    if (group.boxes.length) focusPage(group.boxes)
    // The group button is replaced by a number field when it becomes active.
    viewport.current?.focus({ preventScroll: true })
  }

  function addProblem() {
    const used = new Set(groups.map(group => group.number))
    let number = problem.number + 1
    if (!Number.isSafeInteger(number) || number < 1) number = 1
    while (used.has(number)) number++
    const next = { number, boxes: [] }
    changeRegions([...groups, next])
    activateProblem(groups.length, next)
  }

  function removeProblem() {
    if (value.length && !window.confirm(`Delete problem ${problem.number} and its ${value.length} regions?`)) return
    const next = groups.toSpliced(activeGroup, 1)
    const index = Math.min(activeGroup, next.length - 1)
    changeRegions(next)
    activateProblem(index, next[index])
  }

  function moveToProblem(index: number, target: number) {
    if (target === activeGroup) return
    const destination = groups[target]
    const boxes = [...destination.boxes, value[index]]
    changeRegions(groups.with(activeGroup, { ...problem, boxes: value.toSpliced(index, 1) })
      .with(target, { ...destination, boxes }))
    setActiveGroup(target)
    setSelected(boxes.length - 1)
    viewport.current?.focus({ preventScroll: true })
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!scale || drag || !event.isPrimary || (event.button !== 0 && event.button !== 1)) return
    const target = event.target as HTMLElement
    const view = event.currentTarget
    const id = event.pointerId
    const hit = target.closest<HTMLElement>('[data-box]')
    const start = pointInImage(image.current!, event.clientX, event.clientY)
    view.focus({ preventScroll: true })
    if (event.button === 0 && draw && image.current!.contains(target)) {
      const box = { x: clamp(start.x), y: clamp(start.y), width: 0, height: 0, label }
      setDrag({ id, start, operation: 'draw', index: value.length, box })
    } else if (event.button === 0 && hit) {
      const index = Number(hit.dataset.box)
      const group = Number(hit.dataset.group)
      select(index, false, group)
      if (readOnly) return
      const operation = corners.find(corner => corner === target.dataset.corner) ?? 'move'
      setDrag({ id, start, operation, index, box: groups[group].boxes[index] })
    } else if (zoom > 1) {
      setDrag({ id, operation: 'pan', start: { x: view.scrollLeft + event.clientX, y: view.scrollTop + event.clientY } })
    } else {
      if (!draw && event.button === 0) select(null)
      return
    }
    event.preventDefault()
    view.setPointerCapture(id)
  }

  function cancel() {
    setDrag(null)
    setDraft(null)
  }

  function update(event: PointerEvent<HTMLDivElement>, finish = false) {
    if (!drag || event.pointerId !== drag.id) return
    if (finish) cancel()
    if (drag.operation === 'pan') {
      event.currentTarget.scrollLeft = drag.start.x - event.clientX
      event.currentTarget.scrollTop = drag.start.y - event.clientY
      return
    }
    if (readOnly || !scale) return
    const point = pointInImage(image.current!, event.clientX, event.clientY)
    const delta = { x: point.x - drag.start.x, y: point.y - drag.start.y }
    const box = transform(drag.box, drag.operation, delta, minimum)
    if (!finish) setDraft(box)
    else if (drag.operation === 'draw') {
      if (box.width >= minimum.width && box.height >= minimum.height) add(box)
    } else if (delta.x || delta.y) replace(drag.index, box)
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented || (event.target as HTMLElement).matches('input, select')) return
    const key = event.key.toLowerCase()
    if (key === 'escape') {
      if (drag) cancel()
      else if (draw || selected !== null) select(null)
      else return
    } else if (drag || !scale) return
    else if (key === '+' || key === '=') changeZoom(zoom + 0.25)
    else if (key === '-') changeZoom(zoom - 0.25)
    else if (key === '0') changeZoom(1)
    else if (readOnly) return
    else if (key === 'v') setDrawing(false)
    else if (key === 'b') startDrawing()
    else if (/^[1-9]$/.test(key) && field.classes[Number(key) - 1]) startDrawing(field.classes[Number(key) - 1])
    else if (key === 'enter' && draw && event.target === viewport.current) {
      const rect = viewport.current.getBoundingClientRect()
      const center = pointInImage(image.current!, rect.left + rect.width / 2, rect.top + rect.height / 2)
      const extent = 0.2 / zoom
      add({ label, x: clamp(center.x - extent / 2, 0, 1 - extent), y: clamp(center.y - extent / 2, 0, 1 - extent), width: extent, height: extent })
    } else if (selected !== null && current && size) {
      // Tab moves focus without selecting a region. Never mutate a different
      // region while a toolbar control or another row has keyboard focus.
      const focused = (event.target as HTMLElement).closest<HTMLElement>('[data-box]')
      if (event.target !== viewport.current && Number(focused?.dataset.box) !== selected) return
      if (focused?.dataset.group !== undefined && Number(focused.dataset.group) !== activeGroup) return
      if (key === 'delete' || key === 'backspace') {
        if (!event.repeat) remove(selected)
      } else if (key.startsWith('arrow')) {
        const delta = {
          x: (Number(key === 'arrowright') - Number(key === 'arrowleft')) / size.width,
          y: (Number(key === 'arrowdown') - Number(key === 'arrowup')) / size.height,
        }
        replace(selected, transform(current, event.shiftKey ? 'se' : 'move', delta, minimum))
      } else return
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  const boxes = draft && drag && drag.operation !== 'pan' && !readOnly
    ? drag.operation === 'draw' ? [...value, draft] : value.map((box, index) => index === drag.index ? draft : box)
    : value

  const rows = <>
    {!value.length && <p className="im-help">{readOnly ? 'No boxes.' : grouped
      ? 'Use the printed problem number. Choose a class and drag on the page.'
      : 'Choose a class and drag on the image.'}</p>}
    {value.map((box, index) => (
      <div key={index} data-box={index} ref={index === selected ? activeRow : null}>
        <div className="im-row" data-selected={index === selected}>
          <button type="button" aria-pressed={index === selected} onClick={() => select(index, true)} aria-label={`Select box ${index + 1}: ${box.label}`}>
            <span className="im-number">{index + 1}</span>
            <span className="im-swatch" style={{ background: colorFor(field.classes.indexOf(box.label)) }} />
            <span>{box.label}</span>
          </button>
          {!readOnly && <button type="button" className="im-delete" aria-label={`Delete box ${index + 1}: ${box.label}`} title="Delete box" onClick={() => remove(index)}><Trash2 size={15} /></button>}
        </div>
        {!readOnly && index === selected && <div className="im-edit-region">
          <label>Class<select aria-label={`Change class for box ${index + 1}`} value={box.label}
            onChange={event => replace(index, { ...box, label: event.target.value })}>
            {field.classes.map(name => <option key={name}>{name}</option>)}
          </select></label>
          {groups.length > 1 && <label>Problem<select aria-label={`Move box ${index + 1} to problem`} value={activeGroup}
            onChange={event => moveToProblem(index, Number(event.target.value))}>
            {groups.map((group, position) => <option key={position} value={position}>{group.number}</option>)}
          </select></label>}
        </div>}
      </div>
    ))}
  </>

  return (
    <section className="im-editor" data-pdf={!!page} aria-label={field.label} onKeyDown={onKeyDown}>
      <div className="im-workspace">
        <div className="im-toolbar">
          {readOnly && !page && <span className="im-dimensions">{size && `${size.width} × ${size.height}`}</span>}
          {!readOnly && (
            <div className="im-tools" role="group" aria-label="Annotation tools">
              <button type="button" aria-label="Select" aria-pressed={!draw} aria-keyshortcuts="V" disabled={!scale} title="Select and move (V)" onClick={() => setDrawing(false)}>
                <MousePointer2 size={16} /> Select <kbd>V</kbd>
              </button>
              <button type="button" aria-label="Draw box" aria-pressed={draw} aria-keyshortcuts="B" disabled={!scale} title="Draw box (B)" onClick={() => startDrawing()}>
                <SquareDashed size={17} /> Draw box <kbd>B</kbd>
              </button>
            </div>
          )}
          {page && <a className="im-source" href={source} target="_blank" rel="noreferrer" title="Open original PDF in a new tab">PDF page {page}</a>}
          <div className="im-zoom" role="group" aria-label="Image zoom">
            {page && <button type="button" className="im-focus" disabled={!scale} onClick={() => focusPage()}
              title={allBoxes.length ? 'Fit all annotated regions' : 'Fit the page width'}>{allBoxes.length ? 'Focus boxes' : 'Fit width'}</button>}
            <button type="button" aria-label="Zoom out" title="Zoom out (-)" onClick={() => changeZoom(zoom - 0.25)} disabled={!scale || zoom <= 0.5}><Minus size={16} /></button>
            <span title="Zoom relative to fit">{zoom * 100}%</span>
            <button type="button" aria-label="Zoom in" title="Zoom in (+)" onClick={() => changeZoom(zoom + 0.25)} disabled={!scale || zoom >= 4}><Plus size={16} /></button>
            <button type="button" className="im-fit" aria-label="Fit image" title="Fit image (0)" onClick={() => changeZoom(1)} disabled={!scale || zoom === 1}>
              <Maximize size={15} /> {page ? 'Full page' : 'Fit'}
            </button>
          </div>
        </div>
        <div
          ref={viewport} className="im-viewport" role="group" aria-label="Image canvas" tabIndex={0}
          onScroll={rememberPan}
          data-tool={draw ? 'draw' : readOnly ? 'inspect' : 'select'} data-zoomed={zoom > 1} data-panning={drag?.operation === 'pan'}
          onPointerDown={begin} onPointerMove={event => update(event)} onPointerUp={event => update(event, true)}
          onLostPointerCapture={cancel} onPointerCancel={cancel}
        >
          <div className="im-sheet" style={{ minWidth: width + 2 * gutter, minHeight: height + 2 * gutter }}>
            <div className="im-photo" ref={image} style={{ width, height }}>
              {page ? <PdfPage key={retry} source={source} title={title} page={page} onReady={setSize} onError={setFailed} />
                : <img key={retry} src={source} alt={title} draggable={false}
                    onLoad={({ currentTarget }) => setSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })}
                    onError={() => setFailed(true)} />}
              {!!scale && groups.map((group, groupIndex) => (groupIndex === activeGroup ? boxes : group.boxes).map((box, index) => {
                const active = groupIndex === activeGroup && selected === index
                const style = {
                  '--im-color': colorFor(field.classes.indexOf(box.label)),
                  left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%`,
                } as CSSProperties
                return (
                  <button key={index} type="button" data-box={index} data-group={groupIndex} className="im-box" style={style}
                    aria-label={`${grouped ? `Problem ${group.number}, ` : ''}Box ${index + 1}: ${box.label}`}
                    aria-pressed={active} tabIndex={draw ? -1 : 0}
                    onClick={() => select(index, false, groupIndex)}>
                    <span className="im-tag" title={box.label} data-inside={box.y * height < 23} data-right={box.x > 0.7}>
                      <span>{grouped && `${group.number || '?'}·`}{index + 1}</span><span>{box.label}</span>
                    </span>
                    {active && !readOnly && corners.map(corner => <span key={corner} className="im-grip" data-corner={corner} />)}
                  </button>
                )
              }))}
            </div>
            {!size && (failed ? (
              <div className="im-notice" role="alert">
                <ImageOff size={24} /> {page ? 'Couldn’t load this PDF page.' : 'Couldn’t load this image.'}
                <button type="button" onClick={() => { setFailed(false); setRetry(retry + 1) }}>Retry</button>
              </div>
            ) : <div className="im-notice" role="status">{page ? 'Loading PDF page…' : 'Loading image…'}</div>)}
          </div>
        </div>
        <div className="im-hints">
          {size && (draw ? <span>Drag to draw {label}{grouped && ` for problem ${problem.number || '?'}`} or press <kbd>Enter</kbd> to place</span>
            : !current || readOnly ? <span>{zoom > 1 ? 'Drag the background to pan' : 'Select a box on the image or in the list'}</span>
            : <><span><kbd>Arrows</kbd> Move</span><span><kbd>Shift + arrows</kbd> Resize</span><span><kbd>Del</kbd> Delete</span></>)}
        </div>
      </div>
      <aside className="im-inspector" aria-label="Box inspector">
        <div className="im-section im-palette">
          <div className="im-heading">
            <h3>{readOnly ? 'Classes' : 'Draw region'}</h3>
            {grouped && <span>Problem {problem.number || '?'}</span>}
          </div>
          {field.classes.map((name, index) => {
            const swatch = <span className="im-swatch" style={{ background: colorFor(index) }} />
            return readOnly ? (
              <div className="im-class" key={name}>{swatch}<span>{name}</span><span>{value.filter(box => box.label === name).length}</span></div>
            ) : (
              <button key={name} type="button" className="im-class" aria-pressed={draw && label === name} aria-label={name}
                aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
                title={`Draw a new ${name} box`} onClick={() => startDrawing(name)}>
                {swatch}<span>{name}</span>{draw && label === name && <Check size={15} />}{index < 9 && <kbd>{index + 1}</kbd>}
              </button>
            )
          })}
        </div>
        <div className="im-section im-regions" ref={inspector}>
          <div className="im-heading"><h3>{field.label}</h3>
            {grouped && !readOnly ? <button className="im-add-problem" type="button" onClick={addProblem} disabled={!!drag}>
              <Plus size={14} />Add problem</button> : <span>{allBoxes.length}</span>}
          </div>
          {grouped ? groups.map((group, index) => {
            const active = index === activeGroup
            return <div key={index} className="im-problem" data-active={active} ref={active ? activeProblem : null}>
              <div className="im-problem-head">
                {active && !readOnly ? <label><ChevronDown size={15} />Problem
                  <input type="number" min={1} aria-label="Problem number" value={group.number || ''}
                    onChange={event => changeRegions(groups.with(index, { ...group, number: Number(event.target.value) }))} />
                </label> : <button type="button" disabled={!!drag} aria-expanded={active} onClick={() => activateProblem(index, group)}>
                  {active ? <ChevronDown size={15} /> : <ChevronRight size={15} />}Problem {group.number || '?'}
                </button>}
                <span title={`${group.boxes.length} regions`}>{group.boxes.length}</span>
                {active && !readOnly && groups.length > 1 && <button type="button" className="im-remove-problem"
                  aria-label={`Delete problem ${group.number}`} title="Delete problem" onClick={removeProblem} disabled={!!drag}><Trash2 size={14} /></button>}
              </div>
              {active && rows}
            </div>
          }) : rows}
          {field.help && <p className="im-help">{field.help}</p>}
        </div>
      </aside>
    </section>
  )
}
