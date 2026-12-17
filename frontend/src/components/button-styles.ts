/**
 * Shared looks (style guide v2, tracker 12.5). The main action on a screen is the dark `action`
 * button; blue (`brand`) is for links, focus and selection only.
 */
export const primaryButton =
  'inline-flex h-11 items-center justify-center gap-1.5 rounded-[10px] bg-action px-5 font-semibold text-action-ink transition-opacity hover:opacity-90 disabled:opacity-60'

export const secondaryButton =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] border border-rule bg-surface px-4 text-sm font-semibold text-ink hover:bg-sunken disabled:opacity-50'

/** Only for confirming something that can't be undone. */
export const dangerButton =
  'inline-flex h-10 items-center justify-center rounded-[10px] bg-danger px-4 text-sm font-bold text-surface disabled:opacity-60'

/** A white card (style guide §8). */
export const card = 'rounded-2xl border border-rule bg-surface shadow-[0_1px_2px_rgb(28_27_25/4%),0_1px_1px_rgb(28_27_25/3%)] dark:shadow-none'

/** The header row of a card: icon tile, title, something on the right, a line under it. */
export const cardHead = 'flex flex-wrap items-center gap-3.5 border-b border-rule px-5 py-4'

/** The outlined square that holds a card's icon. */
export const iconTile = 'grid size-[38px] flex-none place-items-center rounded-[10px] border border-rule text-ink'

/** A filter chip: grey when off, dark when on (style guide §8). */
export const chip = (on: boolean) =>
  `inline-flex items-center gap-2 rounded-full py-1.5 pr-2 pl-3.5 text-sm ${on ? 'bg-action text-action-ink' : 'bg-sunken text-ink hover:bg-rule'}`

/** The count inside a chip. */
export const chipCount = (on: boolean) =>
  `min-w-6 rounded-full px-1.5 text-center text-xs ${on ? 'bg-white/20 text-action-ink' : 'bg-surface text-ink'}`

/** A small neutral pill (context next to a number, status). */
export const pill = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-sunken px-2.5 py-0.5 text-[13px] font-medium text-ink'

/** Page title (40 px) and the summary line under it. */
export const pageTitle = 'text-[34px] leading-tight font-medium tracking-tight sm:text-[40px]'
export const pageSummary = 'mt-2 text-base text-muted'

