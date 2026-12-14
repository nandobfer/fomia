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
aquecid escorrid lavad tritur cuid acert acompanh aproveit levant encorp avali prepar repous lev pass encaix encost rod volt obt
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
 * Produção EXPLÍCITA de uma preparação: "até <verbo de transformação>" logo antes do artigo indefinido ("até formar uma
 * massa", "até virar um purê", "até obter um caldo"), com ingredientes referenciados por {iN} ANTES, na mesma frase —
 * são eles que se transformam. Imperativos e gerúndios ("faça um molho", "vire um caldo", "virando um caldo") não
 * produzem nada: também servem para despejar ou acrescentar algo pronto.
 */
const TRANSFORMATION_VERBS = new Set(["formar", "virar", "obter"])
/** Preparação comprada pronta ("caldo pronto", "caldo já pronto", "massa pronta"): é insumo, nunca produção. */
const READY_MADE = new Set(["pronto", "pronta", "industrializado", "industrializada", "comprado", "comprada", "congelado", "congelada"])
const REF_TOKEN = "zzref"
const CLAUSE_TOKEN = "zzvirgula"

/**
 * Frases de um passo, separadas por . ; ! ? — mas o ponto entre algarismos ("12.5 minutos") não encerra a frase. Cada
 * frase vira palavras, com as referências {iN} e as vírgulas como marcas.
 */
function sentencesOf(texto: string): string[][] {
    return stripUtensilPhrases(texto)
        .split(/(?<!\d)[.;!?]+|[.;!?]+(?!\d)/)
        .filter((sentence) => sentence.trim())
        .map((sentence) => wordsOf(sentence.replace(/\{[^{}\s]{1,20}\}/g, ` ${REF_TOKEN} `).replace(/,/g, ` ${CLAUSE_TOKEN} `)))
}

/** Advérbios que podem ficar entre a preparação e o seu qualificativo ("um caldo já pronto", "um caldo bem pronto"). */
const QUALIFIER_ADVERBS = new Set(["ja", "bem", "todo", "toda", "muito", "quase", "tambem"])
/** Verbos de servir que, depois de "pronto para", indicam o ponto de serviço do que foi preparado. */
const SERVICE_VERBS = new Set(["servir", "comer", "consumir", "degustar", "saborear"])
/** Advérbio de intensidade ou modo: os da lista e qualquer um terminado em "-mente" ("completamente", "totalmente"). */
const isQualifierAdverb = (word: string) => QUALIFIER_ADVERBS.has(word) || (word.length > 6 && word.endsWith("mente"))

/**
 * Qualificativo de pronto DA PRÓPRIA preparação: a primeira palavra de conteúdo depois dela, pulando vírgulas e
 * advérbios ("um caldo pronto", "um caldo já pronto", "um caldo, pronto, da jarra", "um caldo, completamente pronto"). Um "pronto" que vem depois de
 * outra ação fala do ponto do preparo ("um caldo, reserve e use quando estiver pronto") e não conta, nem "pronto para
 * servir/comer" sem "já" ("um caldo, imediatamente pronto para servir"), que é o ponto de serviço do que acabou de ser
 * preparado. "Já pronto" ou "pronto para usar" continuam sendo insumo.
 */
function readyMadeAfter(words: readonly string[], index: number): boolean {
    let already = false
    for (let position = index + 1; position < words.length; position++) {
        const word = words[position]!
        if (word === CLAUSE_TOKEN || isQualifierAdverb(word)) {
            if (word === "ja") already = true
            continue
        }
        if (!READY_MADE.has(word)) return false
        // "Pronto para servir/comer" é o ponto de serviço do que acabou de ser preparado — mas só com um verbo de servir
        // logo depois e sem "já" ("já pronto para usar" é insumo pré-pronto).
        const isReady = word === "pronto" || word === "pronta"
        const preposition = words[position + 1] ?? ""
        const complement = words[position + 2] ?? ""
        const servicePoint = isReady && !already && (preposition === "para" || preposition === "pra") && SERVICE_VERBS.has(complement)
        return !servicePoint
    }
    return false
}

/**
 * Preparações no preparo (`massa`, `molho`, `caldo`, `recheio`, `cobertura`, `creme`, `purê`): só valem quando PRODUZIDAS
 * na receita a partir dos ingredientes da lista: "<ingredientes {iN}> … até formar/virar/obter um(a) <preparação>", sem
 * qualificativo de pronto na própria preparação, mesmo depois de vírgula ("um caldo já pronto", "um caldo, pronto, da
 * jarra" são insumo; "reserve e use quando estiver pronto" e "até ficar pronto" são o ponto do preparo). Depois disso, a mesma preparação é citada com
 * artigo definido ("abra a massa"), no mesmo passo ou nos seguintes. Fora disso ("adicione caldo", "junte também um
 * caldo", "vire um caldo pronto", "virando um caldo já pronto") é insumo: precisa estar na lista e ser citada por {iN}.
 * `steps`: o texto de cada passo (com as referências), em ordem; `skip`: palavras já apontadas em cada passo.
 */
export function preparationProblems(steps: readonly { numero: number; texto: string; skip?: ReadonlySet<string> }[]): string[] {
    const produced = new Set<string>()
    const problems: string[] = []
    for (const step of steps) {
        for (const words of sentencesOf(step.texto)) {
            words.forEach((word, index) => {
                if (!PREPARATION_PRODUCTS.has(word) || step.skip?.has(word)) return
                const prev = words[index - 1] ?? ""
                const verb = words[index - 2] ?? ""
                const ate = words[index - 3] ?? ""
                const transformsRefs = words.slice(0, Math.max(0, index - 3)).includes(REF_TOKEN)
                const readyMade = readyMadeAfter(words, index)
                if (INDEFINITE.has(prev) && TRANSFORMATION_VERBS.has(verb) && ate === "ate" && transformsRefs && !readyMade) {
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
