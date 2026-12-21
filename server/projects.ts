import { readdirSync, readFileSync } from 'node:fs'
import { parseProject } from '../shared/projects.ts'
import type { ProjectFile } from '../shared/types.ts'

export function loadSeeds(): Map<string, ProjectFile> {
  const projects = new Map<string, ProjectFile>()
  for (const file of readdirSync('projects').filter(name => name.endsWith('.json')).sort()) {
    try {
      const project = parseProject(JSON.parse(readFileSync(`projects/${file}`, 'utf8')), 'seed')
      if (projects.has(project.id)) throw new Error(`Duplicate project ID: ${project.id}`)
      projects.set(project.id, project)
    } catch (error) {
      throw new Error(`projects/${file}: ${error instanceof Error ? error.message : error}`)
    }
  }
  return projects
}
