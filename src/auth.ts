import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { db } from "@/db";
import { accounts, sessions, users, verificationTokens } from "@/db/schema";

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET ?? (process.env.NODE_ENV === "development" ? "piketku-local-development-secret-only" : undefined),
  adapter: db ? DrizzleAdapter(db, { usersTable: users, accountsTable: accounts, sessionsTable: sessions, verificationTokensTable: verificationTokens }) : undefined,
  providers: [Google],
  session: { strategy: db ? "database" : "jwt" },
  callbacks: {
    session({ session, user, token }) {
      if (session.user) session.user.id = user?.id ?? token.sub ?? "";
      return session;
    },
  },
});
