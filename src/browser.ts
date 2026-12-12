// SPDX-License-Identifier: GPL-3.0-only

export const shortcut = navigator.platform.includes('Mac') ? '⌘' : 'Ctrl+'

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename.replace(/[\\/:*?"<>|]/g, '-')
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
}

export function readPreference(key: string) {
  try {
    return localStorage.getItem('lightdraw.' + key)
  } catch {
    return null
  }
}
export function writePreference(key: string, value: string) {
  try {
    localStorage.setItem('lightdraw.' + key, value)
  } catch {
    /* Private browsing may block preferences. */
  }
}
