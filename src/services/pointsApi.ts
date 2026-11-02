import http from './http'

export const pointsApi = {
  getMyBalance() {
    return http.get('/points/me')
  },
}
