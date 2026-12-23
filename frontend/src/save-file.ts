/** Hands a downloaded file to the browser to save, through a temporary link (tracker 13.2). */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  // Let go of the address once the browser has taken the file (on the next turn: some browsers
  // cancel a download whose address is revoked in the same turn as the click).
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
