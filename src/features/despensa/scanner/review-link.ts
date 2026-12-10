type Proposal = { chave: string; fotos: readonly string[] }
type Photo = { id: string; papel?: string | null }

/** Só a proposta originalmente única e vinculada às fotos do produto pode ser marcada sem confirmação. */
export function implicitScannedKey(proposals: readonly Proposal[], photos: readonly Photo[]): string | null {
    const [proposal] = proposals
    if (proposals.length !== 1 || !proposal) return null
    return photos.some((photo) => photo.papel && proposal.fotos.includes(photo.id)) ? proposal.chave : null
}
