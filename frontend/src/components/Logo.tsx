import { LOGO_MARK_PATH } from './logo-mark'

/** DepGuard's mark (style guide v2): the turning blades in a dark rounded tile, then the name. */
export function Logo({ subtitle = false }: { subtitle?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3">
      <span className="grid size-9 place-items-center rounded-[10px] bg-action text-action-ink" aria-hidden="true">
        <svg viewBox="0 0 200 200" className="size-[34px]" fill="currentColor">
          <path d={LOGO_MARK_PATH} />
        </svg>
      </span>
      <span className="leading-tight">
        <span className="block text-[17px] font-semibold tracking-tight">DepGuard</span>
        {subtitle && <span className="block text-[13px] text-muted">Dependency scanner</span>}
      </span>
    </span>
  )
}
