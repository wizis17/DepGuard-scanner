/** DepGuard's mark (style guide v2): a shield with a check in a dark rounded tile, then the name. */
export function Logo({ subtitle = false }: { subtitle?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3">
      <span className="grid size-9 place-items-center rounded-[10px] bg-action text-action-ink" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" />
          <path d="M9 12l2 2 4-4" strokeLinecap="round" />
        </svg>
      </span>
      <span className="leading-tight">
        <span className="block text-[17px] font-semibold tracking-tight">DepGuard</span>
        {subtitle && <span className="block text-[13px] text-muted">Dependency scanner</span>}
      </span>
    </span>
  )
}
