"use client"

import Link from "next/link"
import { motion } from "framer-motion"
import { Plug, ScrollText, ShieldCheck, Users, type LucideIcon } from "lucide-react"
import { usePermissions } from "@nandobfer/perfix/react"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { listItem } from "@/components/motion/presets"
import { APP_NAME } from "@/lib/app"

interface Shortcut {
    href: string
    title: string
    description: string
    icon: LucideIcon
    permission: string
}

const SHORTCUTS: readonly Shortcut[] = [
    { href: "/integracoes", title: "Integrações", description: "Serviços externos, credenciais, rotinas e a API interna", icon: Plug, permission: "integrations.view" },
    { href: "/administracao/usuarios", title: "Usuários", description: "Contas de acesso e os perfis de cada uma", icon: Users, permission: "users.view" },
    { href: "/administracao/perfis", title: "Perfis de acesso", description: "Permissões de cada perfil (Perfix)", icon: ShieldCheck, permission: "roles.view" },
    { href: "/administracao/auditoria", title: "Auditoria", description: "Quem fez o quê, e quando", icon: ScrollText, permission: "audit.view" },
]

/** Boas-vindas e os atalhos que a conta alcança. Módulos novos do app ganham um atalho aqui. */
export function HomeScreen({ userName }: { userName: string }) {
    const { can } = usePermissions()
    const shortcuts = SHORTCUTS.filter((item) => can(item.permission))
    return (
        <div className="space-y-6">
            <header className="space-y-1">
                <h1 className="text-2xl font-semibold">Olá, {userName.split(" ")[0]}</h1>
                <p className="text-sm text-muted-foreground">Bem-vindo ao {APP_NAME}.</p>
            </header>
            {shortcuts.length > 0 && (
                <motion.ul initial="hidden" animate="visible" transition={{ staggerChildren: 0.04 }} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {shortcuts.map((item) => (
                        <motion.li key={item.href} variants={listItem}>
                            <Link href={item.href} className="block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                <Card className="h-full transition-colors hover:border-primary/60">
                                    <CardHeader>
                                        <item.icon className="h-5 w-5 text-primary" aria-hidden />
                                        <CardTitle className="text-base">{item.title}</CardTitle>
                                        <CardDescription>{item.description}</CardDescription>
                                    </CardHeader>
                                </Card>
                            </Link>
                        </motion.li>
                    ))}
                </motion.ul>
            )}
        </div>
    )
}
