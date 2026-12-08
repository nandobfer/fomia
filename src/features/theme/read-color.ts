/**
 * Cor resolvida de um token do tema (ex.: `--primary`) no modo atual, como `rgb(...)`. Os tokens são `light-dark(...)`:
 * `getPropertyValue` devolveria o texto sem resolver, então a cor é lida de um elemento de prova. Só no cliente.
 */
export function readThemeColor(token: string): string | null {
    if (typeof document === "undefined") return null
    const probe = document.createElement("span")
    probe.style.color = `var(${token})`
    probe.style.display = "none"
    document.body.appendChild(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color || null
}
