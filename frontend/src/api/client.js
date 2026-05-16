/**
 * api/client.js
 * =============
 * Centralised API layer. All HTTP calls go through here — never
 * call axios or fetch directly in a component.
 *
 * Why: If the API base URL changes, or you add auth headers later,
 * you change it in ONE place, not across 20 components.
 *
 * The proxy in vite.config.js rewrites /api → http://localhost:8000
 * so we never hardcode the backend URL in source code.
 */

import axios from 'axios'

const http = axios.create({
  baseURL: '/api',
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
})

// ── Response interceptor — normalise errors ──────────────────
http.interceptors.response.use(
  (response) => response.data,
  (error) => {
    const message =
      error.response?.data?.detail ||
      error.message ||
      'Unknown error'
    return Promise.reject(new Error(message))
  }
)

// ── API functions ─────────────────────────────────────────────

export const api = {
  /** GET /health */
  health: () =>
    http.get('/health'),

  /** GET /seasons */
  getSeasons: () =>
    http.get('/seasons'),

  /** GET /seasons/{year}/races */
  getRaces: (year, params = {}) =>
    http.get(`/seasons/${year}/races`, { params }),

  /** GET /seasons/{year}/standings */
  getStandings: (year, afterRound = null) =>
    http.get(`/seasons/${year}/standings`, {
      params: afterRound ? { after_round: afterRound } : {},
    }),

  /** GET /races/{raceId}/results */
  getRaceResults: (raceId) =>
    http.get(`/races/${raceId}/results`),

  // Add these to the api object in client.js
  getDriversInSeason: (year) =>
    http.get(`/seasons/${year}/drivers`),

  getHeadToHead: (year, driver1, driver2) =>
    http.get(`/seasons/${year}/head-to-head`, {
    params: { driver1, driver2 }
  }),

  /** GET /races/{raceId}/strategy */
  getRaceStrategy: (raceId) =>
    http.get(`/races/${raceId}/strategy`),

  /** GET /seasons/{year}/qualifying-vs-race */
  getQualifyingVsRace: (year) =>
    http.get(`/seasons/${year}/qualifying-vs-race`),

  /** GET /seasons/{year}/constructors */
  getConstructorsInSeason: (year) =>
    http.get(`/seasons/${year}/constructors`),

  /** GET /seasons/{year}/constructor-battle */
  getConstructorBattle: (year, team1, team2) =>
    http.get(`/seasons/${year}/constructor-battle`, {
      params: { team1, team2 },
    }),
}