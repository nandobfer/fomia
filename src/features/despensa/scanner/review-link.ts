type Proposal = { chave: string; fotos: readonly string[] }
type Photo = { id: string; papel?: string | null }

/** Com nota, texto ou outras fotos, a associação da IA é apenas uma sugestão para a conferência. */
export function implicitScannedKey(proposals: readonly Proposal[], { texto, fotos }: { texto: string; fotos: readonly Photo[] }): string | null {
    const [proposal] = proposals
    if (proposals.length !== 1 || !proposal || texto.trim() || fotos.some((photo) => !photo.papel)) return null
    return fotos.some((photo) => proposal.fotos.includes(photo.id)) ? proposal.chave : null
}
