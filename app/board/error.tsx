"use client"

import { useEffect } from "react"
import ErrorPage from "@/app/error"
import { noteDeploySkew } from "@/hooks/use-deploy-skew-guard"

type BoardErrorProps = Parameters<typeof ErrorPage>[0]

/** Board pages only: a chunk from an older deploy heals the tab instead of stranding it here. */
export default function BoardError(props: BoardErrorProps) {
  useEffect(() => {
    noteDeploySkew(props.error)
  }, [props.error])
  return <ErrorPage {...props} />
}
