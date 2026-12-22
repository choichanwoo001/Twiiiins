import apiClient from '../api/axios'
import { useAppStore } from '../stores'

/**
 * 로그인
 * @param {string} username - 사용자 아이디
 * @param {string} password - 비밀번호
 * @param {boolean} rememberMe - 30일 로그인 유지 여부
 * @returns {Promise} 로그인 응답
 */
export const login = async (username, password, rememberMe = false) => {
  const response = await apiClient.post('/auth/login', {
    username,
    password,
    rememberMe: Boolean(rememberMe)
  })

  if (response.data.success) {
    const userData = response.data.data
    const appStore = useAppStore()

    localStorage.setItem('token', userData.token)
    appStore.setUser(userData)
    localStorage.setItem('user', JSON.stringify(userData))

    return response.data
  } else {
    throw new Error(response.data.error?.message || '로그인에 실패했습니다.')
  }
}

export const changePassword = async (currentPassword, newPassword) => {
  const response = await apiClient.post(
    '/auth/change-password',
    { currentPassword, newPassword },
    { handleErrorLocally: true }
  )
  return response.data
}

/**
 * 로그아웃
 */
export const logout = () => {
  const appStore = useAppStore()
  const token = localStorage.getItem('token')
  if (token) apiClient.post('/auth/logout', {}, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {})
  appStore.logout()
  localStorage.removeItem('user')
}
