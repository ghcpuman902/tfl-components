import type { ReactNode } from "react"
import { Suspense } from "react"
import { notFound } from "next/navigation"
import { DocsPageHeader } from "@/components/docs/docs-page-header"
import { ExplorerShell } from "@/components/explorer/explorer-shell"
import { DocsReadableWidth } from "@/components/docs/docs-readable-width"
import { ExploreBodySkeleton } from "@/components/tfl/page-skeletons"
import { getDocsEntry } from "@/lib/docs-catalog"
import { pageMetadata, ROUTE_PAGE_META } from "@/lib/site-metadata"

export const metadata = pageMetadata(ROUTE_PAGE_META.explorer)

export default function DocsExplorerLayout({
  children,
}: {
  children: ReactNode
}) {
  const entry = getDocsEntry("explore-index")
  if (!entry) notFound()

  return (
    <DocsReadableWidth>
      <article className="space-y-8">
        <DocsPageHeader entry={entry} />
        {/* Above the [[...segments]] route, so a kind or mode switch keeps the tabs mounted. */}
        <Suspense fallback={<ExploreBodySkeleton />}>
          <ExplorerShell>{children}</ExplorerShell>
        </Suspense>
      </article>
    </DocsReadableWidth>
  )
}
