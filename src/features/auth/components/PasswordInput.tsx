"use client"

import { forwardRef, useState, type ComponentProps } from "react"
import { Eye, EyeOff } from "lucide-react"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/** Campo de senha com o botão de mostrar/ocultar. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<ComponentProps<typeof Input>, "type">>(function PasswordInput({ className, ...props }, ref) {
    const [revealed, setRevealed] = useState(false)
    return (
        <div className="relative">
            <Input ref={ref} type={revealed ? "text" : "password"} className={cn("pr-10", className)} {...props} />
            <button
                type="button"
                onClick={() => setRevealed((value) => !value)}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                aria-label={revealed ? "Ocultar senha" : "Mostrar senha"}
                title={revealed ? "Ocultar senha" : "Mostrar senha"}
            >
                {revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
        </div>
    )
})
