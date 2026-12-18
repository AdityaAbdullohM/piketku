"use client";

import { useRef, useState } from "react";
import { googleSignOut } from "@/app/auth-actions";

export function LogoutButton() {
  const formRef = useRef<HTMLFormElement>(null);
  const [loadingConfirm, setLoadingConfirm] = useState(false);
  const [error, setError] = useState("");

  const confirmLogout = async () => {
    if (loadingConfirm) return;

    setLoadingConfirm(true);
    setError("");

    try {
      const { Confirm } = await import("notiflix/build/notiflix-confirm-aio");
      Confirm.show(
        "Keluar dari PiketKu?",
        "Anda yakin ingin keluar dari akun ini?",
        "Ya, keluar",
        "Batal",
        () => formRef.current?.requestSubmit(),
        undefined,
        {
          titleColor: "#19313d",
          messageColor: "#536d70",
          backgroundColor: "#ffffff",
          borderRadius: "16px",
          okButtonBackground: "#c94338",
          cancelButtonBackground: "#e9eef0",
          cancelButtonColor: "#19313d",
          cssAnimationStyle: "fade",
        },
      );
    } catch {
      setError("Konfirmasi tidak dapat dibuka. Muat ulang halaman lalu coba lagi.");
    } finally {
      setLoadingConfirm(false);
    }
  };

  return (
    <form ref={formRef} action={googleSignOut} className="logout-form">
      <button
        type="button"
        className="icon-button logout-button"
        aria-label="Keluar"
        aria-busy={loadingConfirm}
        disabled={loadingConfirm}
        title="Keluar"
        onClick={() => void confirmLogout()}
      >
        <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m10 17 5-5-5-5M15 12H3" />
          <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" />
        </svg>
      </button>
      {error && <span className="logout-error" role="alert">{error}</span>}
    </form>
  );
}
