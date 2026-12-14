import { INGREDIENT_VOCABULARY, wordsOf } from "./vocabulary"

/**
 * Léxico do texto livre do preparo (módulo PURO). Ingrediente só entra no preparo pela referência `{iN}`; o texto entre
 * as referências só pode ter palavras de PREPARO: conectivos, verbos de cozinha (por radical, cobrindo as conjugações e
 * os particípios), utensílios, tempo, temperatura, ponto e textura. Qualquer outra palavra é recusada — assim um
 * ingrediente fora da lista é barrado mesmo que não esteja no vocabulário de ingredientes ("queijo ralado", "wasabi").
 * Comparação por palavra, sem acento nem caixa e no singular (`wordsOf`).
 */

const FUNCTION_WORDS = `a o as os um uma uns umas de da do das dos em na no nas nos num numa com sem por pela pelo pelas pelos para pra
ate e ou que se ao aos ela ele eles elas isso isto esse essa este esta seu sua seus suas lhe lhes quando enquanto depois antes apos
entao ja ainda mais menos bem muito muita pouco pouca meio meia todo toda tudo cada outro outra mesmo mesma sobre sob entre dentro fora
cima baixo lado junto como nao so apenas tambem sempre vez cerca aproximadamente pelo menos assim logo agora novamente aos poucos ponto
dela dele nela nele nisso daquele desse dessa deste desta neste nesta nesse nessa onde qual quais conforme caso preferir desejar
gosto a gosto opcional opcionalmente necessario necessaria qualquer algum alguma`

const DESCRIPTIVE_WORDS = `frio fria quente morno morna gelado gelada ambiente temperatura dourado dourada macio macia crocante homogeneo homogenea
cremoso cremosa liso lisa espesso espessa grosso grossa fino fina pequeno pequena grande medio media uniforme firme transparente
translucido translucida al dente consistencia textura cor sabor aroma cheiro borda centro superficie fundo metade parte pedaco cubo
cubinho rodela tira tirinha fatia lamina lasca porcao prato travessa tigela bowl panela frigideira wok assadeira forma refratario forno
fogo chama fogao microonda micro onda liquidificador processador batedeira mixer fouet batedor espatula colher garfo faca tabua peneira
escorredor ralador pincel papel toalha manteiga? filme plastico aluminio vasilha recipiente pote jarra copo xicara concha grelha chapa
airfryer fritadeira pressao tampa vapor banho maria minuto hora segundo grau c cm centimetro unidade terco quarto dobro fervura
fervente brando alto alta forte receita preparo mistura liquido gordura espuma bolha brilho
pronto pronta inteiro inteira aberto aberta restante excesso sobra bastante suficiente leve levemente delicadamente rapidamente
completamente totalmente bem cuidadosamente constantemente sem parar devagar lentamente ate que sirva servir quente frio imediatamente
fios fio pitada punhado gota camada lado lados ambos ambas vezes dourar volume tamanho espessura cm2 mm acompanhamento guarnicao
decoracao finalizacao primeiro primeira segundo segunda terceiro ultimo ultima seguinte proximo proxima passo etapa anterior
antiaderente pessoa lugar local limpo limpa geladeira freezer refrigerador pirex tempo dente rapido rapida lento lenta funda raso rasa
maior menor pouquinho ligeiramente suavemente aproximado aproximada palito bolinha bolinho disco rolinho tirinha cozimento
fervendo borbulhar borbulhando metade inteiro`

/** Radicais de verbos e particípios de cozinha (prefixos). */
const VERB_STEMS = `aquec preaquec adicion acrescent junt mistur mex refog frit dour cozinh coz ferv aferv assa asse ass grelh pic cort rale ral
descasq lav sec escorr tempere temper salpiq polvilh regu despej coloq coloc ponh pon deix retir tir sirv serv decor finaliz bat amass
sov abr estend enrol model rech cubr cobr tamp destamp reserv reduz abaix aument deslig lig esper aguard transfir transfer divid distribu
unt enfarinh empan envolv incorpor dissolv derret process liquidific peneir coe coa esprem rasp marin descans gel resfri esfri congel
descongel ajust prov verifiq verific observ vir gir sacud dobr achat pression apert solt desfi desf quebr separ us utiliz fac faz
form ating cheg fiq fic est tenh ter sej ser comec continu repit repet termin complet sel chamusq flamb gratin caramel bras refresq
refresc branq escald emulsion engross afin dilu hidrat arrum organiz disp mont empilh intercal alter tost fati tritur moi moid
pincel esquent requent cozid cozinhad ensop deglaci reg hom picad cortad ralad fatiad desfiad amassad batid derretid temperad
aquecid escorrid lavad tritur cuid acert acompanh aproveit levant encorp avali prepar repous lev pass encaix encost rod volt
enxagu abaf afast apag acend sirv`

const toSet = (text: string) => new Set(text.split(/\s+/).flatMap((word) => wordsOf(word.replace(/\?$/, ""))))

const ALLOWED_WORDS = toSet(`${FUNCTION_WORDS} ${DESCRIPTIVE_WORDS}`)
/** "manteiga?" acima é ingrediente: sai da lista de permitidas. */
ALLOWED_WORDS.delete("manteiga")
const STEMS = VERB_STEMS.split(/\s+/).filter(Boolean)

/** Palavras que só aparecem como ingrediente (nunca liberadas por radical: "levedura" não passa por "lev"). */
const INGREDIENT_WORDS = new Set(INGREDIENT_VOCABULARY.flatMap((term) => wordsOf(term)).filter((word) => !ALLOWED_WORDS.has(word)))

/**
 * Preparações que também podem ser insumo comprado ("adicione caldo", "use massa"): só valem como algo PRODUZIDO na
 * receita, conferido por `preparationProblems` — nunca como palavra livre.
 */
export const PREPARATION_PRODUCTS = new Set(["massa", "molho", "caldo", "recheio", "cobertura", "creme", "pure"])

export function isPreparationWord(word: string): boolean {
    if (/^\d+([.,]\d+)?$/.test(word) || /^\d/.test(word)) return true
    if (ALLOWED_WORDS.has(word) || PREPARATION_PRODUCTS.has(word)) return true
    if (INGREDIENT_WORDS.has(word)) return false
    return STEMS.some((stem) => word.startsWith(stem))
}

/** Palavras do texto livre (sem as referências) que não são de preparo, sem repetir. */
export function unknownPreparationWords(freeText: string): string[] {
    return [...new Set(wordsOf(stripUtensilPhrases(freeText)).filter((word) => !isPreparationWord(word)))]
}

const INDEFINITE = new Set(["um", "uma"])
const DEFINITE = new Set(["o", "a", "do", "da", "no", "na", "ao", "pelo", "pela", "esse", "essa", "este", "esta", "desse", "dessa", "deste", "desta", "nesse", "nessa", "neste", "nesta"])
const FEMININE = new Set(["massa", "cobertura"])
/**
 * Verbos de PRODUÇÃO logo antes do artigo indefinido ("até formar uma massa", "faça um molho", "obtendo um caldo").
 * "Virar" só conta no sentido de se transformar ("até virar", "virando"): o imperativo "vire"/"vira" também quer dizer
 * despejar ("vire um caldo pronto na panela"). Qualquer outra palavra antes ("junte também um caldo") não produz nada.
 */
const PRODUCTION_WORDS = new Set([
    "formar", "forme", "formando", "forma", "formem",
    "obter", "obtenha", "obtendo", "obtem",
    "virando",
    "fazer", "faca", "fazendo", "faz",
    "preparar", "prepare", "preparando",
    "resultar", "resulte", "resultando",
    "criar", "crie", "criando",
])
const isProduction = (word: string, before: string) => PRODUCTION_WORDS.has(word) || (word === "virar" && before === "ate")
/** Preparação comprada pronta ("caldo pronto", "massa pronta", "molho industrializado"): é insumo, nunca produção. */
const READY_MADE = new Set(["pronto", "pronta", "industrializado", "industrializada", "comprado", "comprada", "congelado", "congelada"])

/** Frases de um passo (separadas por . ; ! ?), cada uma com as palavras livres e se transforma ingredientes referenciados. */
function sentencesOf(texto: string) {
    return stripUtensilPhrases(texto)
        .split(/[.;!?]+/)
        .filter((sentence) => sentence.trim())
        .map((sentence) => ({ hasRef: STEP_REF_PATTERN_LOCAL.test(sentence), words: wordsOf(sentence.replace(/\{[^{}\s]{1,20}\}/g, " ")) }))
}
const STEP_REF_PATTERN_LOCAL = /\{[^{}\s]{1,20}\}/

/**
 * Preparações no preparo (`massa`, `molho`, `caldo`, `recheio`, `cobertura`, `creme`, `purê`): só valem quando PRODUZIDAS
 * na receita, a partir dos ingredientes da lista. A produção é explícita: um verbo de produção logo antes do artigo
 * indefinido, numa frase que transforma ingredientes referenciados por {iN} ("bata {i1} com {i2} até virar uma massa"),
 * e sem marca de pronto ("um caldo pronto" é insumo). Depois disso, a mesma preparação é citada com artigo definido
 * ("abra a massa"), no mesmo passo ou nos seguintes. Fora disso ("adicione caldo", "junte também um caldo", "vire um
 * caldo pronto na panela") é insumo: precisa estar na lista e ser citada por {iN}.
 * `steps`: o texto de cada passo (com as referências), em ordem; `skip`: palavras já apontadas em cada passo.
 */
export function preparationProblems(steps: readonly { numero: number; texto: string; skip?: ReadonlySet<string> }[]): string[] {
    const produced = new Set<string>()
    const problems: string[] = []
    for (const step of steps) {
        for (const { hasRef, words } of sentencesOf(step.texto)) {
            words.forEach((word, index) => {
                if (!PREPARATION_PRODUCTS.has(word) || step.skip?.has(word)) return
                const prev = words[index - 1] ?? ""
                const verb = words[index - 2] ?? ""
                const beforeVerb = words[index - 3] ?? ""
                const next = words[index + 1] ?? ""
                if (hasRef && INDEFINITE.has(prev) && isProduction(verb, beforeVerb) && !READY_MADE.has(next)) {
                    produced.add(word)
                    return
                }
                if (DEFINITE.has(prev) && produced.has(word)) return
                const [um, o] = FEMININE.has(word) ? ["uma", "a"] : ["um", "o"]
                problems.push(
                    `O passo ${step.numero} cita "${word}" como insumo. Se for ingrediente, inclua-o na lista e cite-o por {iN}; se for preparado na própria receita, produza-o a partir dos ingredientes da lista na mesma frase ("bata {i1} com {i2} até formar ${um} ${word}") e depois cite "${o} ${word}".`,
                )
            })
        }
    }
    return [...new Set(problems)]
}

/** Utensílio com nome de ingrediente não é ingrediente: "papel-manteiga" vira "papel". */
export const stripUtensilPhrases = (text: string) => text.replace(/papel[\s-]+manteiga/gi, "papel")
