import http from './http'

export const pointsApi = {
  getTransactions(page = 1, pageSize = 20) {
    return http.get('/points/me/transactions', { params: { page, pageSize } })
  },
  getMyBalance() {
    return http.get('/points/me')
  },
}
