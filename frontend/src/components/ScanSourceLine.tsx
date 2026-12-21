import type { ScanSource } from '../api/projects'

/**
 * What a scan read (tracker 13.4, D49): the file name for an upload; for a GitHub import the repo,
 * branch, short commit (linked to that commit on GitHub) and the lockfile's path in the repo.
 */
export function ScanSourceLine({ source, sourceFileName, className }: { source: ScanSource | null; sourceFileName: string; className?: string }) {
  if (!source) return <span className={className}>{sourceFileName}</span>
  const commitUrl = `https://github.com/${source.repo}/commit/${source.commit}`
  return (
    <span className={className}>
      {source.repo} · {source.ref} ·{' '}
      <a href={commitUrl} target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-2 hover:decoration-current">
        {source.commit.slice(0, 7)}
      </a>{' '}
      · {sourceFileName}
    </span>
  )
}
