/** What ?github= says after coming back from GitHub's "Connect" page (tracker 13.4, 13.5). */
const CONNECT_NOTICE: Record<string, string> = {
  connected: 'GitHub connected.',
  cancelled: 'Connecting GitHub was cancelled.',
}

/** null when the page wasn't reached from GitHub. */
export function connectNotice(param: string | null) {
  return param === null ? null : (CONNECT_NOTICE[param] ?? "Connecting GitHub didn't work. Try again.")
}
