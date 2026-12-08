export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 font-extrabold tracking-tight">
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
        <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M8 8.5h5.5a3.5 3.5 0 0 1 0 7H8z" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx="17.5" cy="6.5" r="2" className="fill-brand" />
      </svg>
      DepGuard
    </span>
  )
}
