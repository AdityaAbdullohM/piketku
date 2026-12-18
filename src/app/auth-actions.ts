"use server";
import { signIn, signOut } from "@/auth";

export async function googleSignIn(inviteCode?: string) { await signIn("google", { redirectTo: inviteCode ? `/?gabung=${encodeURIComponent(inviteCode)}` : "/" }); }
export async function googleSignOut() { await signOut({ redirectTo: "/" }); }
