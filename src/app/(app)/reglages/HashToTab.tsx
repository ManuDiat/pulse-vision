"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Les anciens liens « /reglages#sujets » ouvrent désormais l'onglet Sujets suivis. */
export function HashToTab() {
  const router = useRouter();
  useEffect(() => {
    if (window.location.hash === "#sujets") router.replace("/reglages?onglet=sujets");
  }, [router]);
  return null;
}
