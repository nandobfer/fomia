import { Types } from "mongoose"
import { dbConnect } from "@/lib/db"
import { User, type IUser } from "@/lib/db/models/User"

/** Nomes das contas pelo id (históricos de publicação dos módulos da central: termos, landing...). */
export async function userDisplayNames(ids: string[]): Promise<Map<string, string>> {
    const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id))
    if (!valid.length) return new Map()
    await dbConnect()
    const users = await User.find({ _id: { $in: valid } }).select({ nome: 1 }).lean<IUser[]>()
    return new Map(users.map((user) => [String(user._id), user.nome]))
}
