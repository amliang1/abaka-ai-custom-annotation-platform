import { useEffect, useState } from 'react'
import { File, Search } from 'lucide-react'
import { sourceType } from '../shared/imports.ts'
import { sameDocument } from '../shared/duplicates.ts'
import type { DatasetSummary, DatasetVersion, MediaAliases, SourceConfig } from '../shared/types.ts'
import { api, messageOf } from './api.ts'
import { ModalityIcon } from './ui.tsx'

export const sourceLabels = { image: 'Image', text: 'Text', audio: 'Audio', pdf: 'PDF' }

interface Props {
  userId: string
  project?: SourceConfig
  mediaAliases?: MediaAliases
  building?: boolean
  onPick: (dataset: DatasetVersion, latest: DatasetSummary) => void
  setReading: (reading: boolean) => void
}

function CatalogRow({ versions, choose, picking }: {
  versions: DatasetSummary[]; choose: (version: DatasetSummary) => void; picking: boolean
}) {
  const [selected, setSelected] = useState(versions[0].version)
  const dataset = versions.find(entry => entry.version === selected) ?? versions[0]
  const { modality, name, count, version, pdf, createdAt } = dataset
  return <div className="catalog-row">
    <span className="catalog-icon">{pdf ? <File size={17} /> : <ModalityIcon modality={modality} />}</span>
    <div className="catalog-info">
      <strong>{name}</strong>
      <small>{sourceLabels[sourceType(dataset)]} · {count} {count === 1 ? 'item' : 'items'} · {new Date(createdAt).toLocaleDateString()}</small>
    </div>
    {versions.length === 1 ? <span className="version-tag">v{version}</span> :
      <select aria-label={`Version of ${name}`} value={version} onChange={event => setSelected(Number(event.target.value))}>
        {versions.map(entry => <option key={entry.version} value={entry.version}>v{entry.version}</option>)}
      </select>}
    <button type="button" className="btn" aria-label={`${picking ? 'Use' : 'Preview'} ${name} v${version}`}
      onClick={() => choose(dataset)}>{picking ? 'Use' : 'Preview'}</button>
  </div>
}

export function DatasetCatalog({ userId, project, mediaAliases, building, onPick, setReading }: Props) {
  const [entries, setEntries] = useState<DatasetSummary[]>()
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [request, setRequest] = useState(0)
  useEffect(() => {
    let active = true
    setError('')
    api.datasets(userId).then(data => { if (active) setEntries(data) })
      .catch(problem => { if (active) setError(messageOf(problem)) })
    return () => { active = false }
  }, [userId, request])

  const groups = new Map<string, DatasetSummary[]>()
  for (const entry of entries ?? []) {
    if (project && (project.modality !== entry.modality || (project.pdf && !entry.pdf)
      || (!building && !project.pdf && entry.pdf)
      || (project.pdf?.file && entry.pdf && !sameDocument(project.pdf.file, entry.pdf.file, mediaAliases)))) continue
    if (!`${entry.name} ${sourceLabels[sourceType(entry)]}`.toLowerCase().includes(query.trim().toLowerCase())) continue
    const versions = groups.get(entry.datasetId) ?? []
    versions.push(entry)
    groups.set(entry.datasetId, versions)
  }

  async function choose(version: DatasetSummary, latest: DatasetSummary) {
    setReading(true)
    setError('')
    try {
      onPick(await api.dataset(userId, version), latest)
    } catch (problem) {
      setError(messageOf(problem))
    } finally {
      setReading(false)
    }
  }

  return <div className="catalog">
    <label className="search"><Search size={16} /><input type="search" aria-label="Search datasets" placeholder="Search datasets"
      value={query} onChange={event => setQuery(event.target.value)} /></label>
    {error && <div className="form-error" role="alert">{error} <button type="button" onClick={() => setRequest(request + 1)}>Retry</button></div>}
    {!entries && !error && <p role="status">Loading datasets…</p>}
    {entries && !groups.size && <p>{query ? 'No matching datasets.' : project
      ? 'No compatible datasets. Upload files or import a dataset instead.' : 'Create your first dataset to reuse it across projects.'}</p>}
    {!!groups.size && <div className="catalog-rows">
      {Array.from(groups, ([id, versions]) => <CatalogRow key={id} versions={versions} picking={!!project}
        choose={entry => choose(entry, versions[0])} />)}
    </div>}
  </div>
}
