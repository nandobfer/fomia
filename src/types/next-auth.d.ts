import "next-auth"

declare module "next-auth" {
    interface Session {
        user: {
            /** `_id` da conta em `users`. */
            id: string
            name?: string | null
            email?: string | null
            image?: string | null
        }
    }
}
