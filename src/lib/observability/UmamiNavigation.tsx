"use client"

import { useEffect, useRef } from "react"
import { usePathname } from "next/navigation"
import { trackNavigation } from "./umami"

export function UmamiNavigation() {
    const pathname = usePathname()
    const previous = useRef<string | null>(null)
    useEffect(() => {
        if (previous.current === pathname) return
        previous.current = pathname
        trackNavigation(pathname)
    }, [pathname])
    return null
}
