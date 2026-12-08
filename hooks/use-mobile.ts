import * as React from "react"

export const MOBILE_BREAKPOINT = 768

/** Viewport below the `md` breakpoint (768px). Phones, not tablets. */
export const MOBILE_MEDIA_QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

/** Resolve at interaction time so a tap cannot race the hydration effect. */
export const isMobileViewport = () =>
  typeof window !== "undefined" && window.matchMedia(MOBILE_MEDIA_QUERY).matches

/**
 * Viewport &lt; md. Always starts `false` on server and the first client render
 * so Sidebar SSR HTML matches hydration; real width is applied in an effect.
 *
 * The first read is a transition. SidebarProvider wraps every page, so on a
 * phone this flips its context value right after hydration. As an urgent
 * update, React cannot wait for a Suspense boundary below that has not
 * hydrated yet (the homepage's product): it drops the server HTML and shows
 * the fallback again until the client catches up, and the page jumps. A
 * transition lets the boundary hydrate first.
 */
export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState(false)

  React.useEffect(() => {
    const mql = window.matchMedia(MOBILE_MEDIA_QUERY)
    const onChange = () => {
      setIsMobile(isMobileViewport())
    }
    React.startTransition(onChange)
    mql.addEventListener("change", onChange)
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return isMobile
}
