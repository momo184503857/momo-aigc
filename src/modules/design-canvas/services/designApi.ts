import http from '@/services/http'
import type { DesignProject, DesignProjectSettings, DesignProjectSummary } from '../types'

export const designApi = {
  listProjects(): Promise<DesignProjectSummary[]> {
    return http.get('/design/projects').then((r) => r.data.data)
  },

  getProject(id: number | string): Promise<DesignProject> {
    return http.get(`/design/projects/${id}`).then((r) => r.data.data)
  },

  createProject(name?: string): Promise<DesignProject> {
    return http.post('/design/projects', { name }).then((r) => r.data.data)
  },

  updateProject(id: number | string, data: {
    name?: string
    thumbnail?: string | null
    canvasData?: string
    settings?: DesignProjectSettings
    elementCount?: number
  }): Promise<DesignProjectSummary> {
    return http.put(`/design/projects/${id}`, data, { timeout: 30_000 }).then((r) => r.data.data)
  },

  deleteProject(id: number | string): Promise<void> {
    return http.delete(`/design/projects/${id}`).then(() => undefined)
  },

  duplicateProject(id: number | string): Promise<DesignProjectSummary> {
    return http.post(`/design/projects/${id}/duplicate`).then((r) => r.data.data)
  },
}
