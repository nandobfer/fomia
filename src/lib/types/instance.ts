/** Identidade da instância para a interface. */
export interface InstanceInfoDto {
    /** Prévia (`APP_PREVIEW=1`): o agendador automático fica desligado. */
    preview: boolean
    /** Aviso exibido em Crons e em Rotineiros só na prévia. */
    schedulerMessage: string | null
}
