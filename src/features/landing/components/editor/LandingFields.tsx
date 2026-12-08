"use client"

import { useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { tabSwap } from "@/components/motion/presets"
import { cn } from "@/lib/utils"
import { LandingTabFields } from "./LandingTabFields"
import { LANDING_TABS, landingErrorTabs, type LandingFormApi, type LandingTab } from "./landing-form"

/**
 * Campos do rascunho (`Fields` do `landingClient`): uma aba por parte da página, com marca nas abas com erro depois de
 * tentar publicar. O rascunho, a publicação e o histórico são do `LandingDraftEditor` da lib.
 */
export function LandingFields({ form, disabled }: { form: LandingFormApi; disabled: boolean }) {
    const [tab, setTab] = useState<LandingTab>("secoes")
    const { errors, submitCount } = form.formState
    const withErrors = new Set(submitCount > 0 ? landingErrorTabs(errors) : [])
    return (
        <div className="flex flex-col gap-4">
            <div role="tablist" aria-label="Partes da página" className="flex flex-wrap gap-1 rounded-lg border border-border bg-transparent p-1">
                {LANDING_TABS.map((item) => (
                    <button
                        key={item.value}
                        type="button"
                        role="tab"
                        aria-selected={tab === item.value}
                        onClick={() => setTab(item.value)}
                        className={cn(
                            "relative rounded-md px-3 py-1.5 text-sm transition-colors",
                            tab === item.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                    >
                        {item.label}
                        {withErrors.has(item.value) && <span aria-label="com erro" className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-destructive" />}
                    </button>
                ))}
            </div>
            <AnimatePresence mode="wait" initial={false}>
                <motion.div key={tab} role="tabpanel" variants={tabSwap} initial="hidden" animate="visible" exit="exit">
                    <LandingTabFields form={form} tab={tab} disabled={disabled} />
                </motion.div>
            </AnimatePresence>
        </div>
    )
}
