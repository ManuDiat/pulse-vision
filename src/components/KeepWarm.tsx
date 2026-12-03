"use client";
import { useEffect } from "react";

/**
 * Garde le serveur éveillé tant que le site est ouvert et visible (vitesse du site, 01/12) :
 * un petit appel toutes les 4 minutes, et un au retour sur l'onglet après une absence,
 * pour que la page suivante ne paie pas le réveil du serveur. Rien n'est envoyé onglet caché.
 */
const EVERY_MS = 4 * 60_000;

export function KeepWarm() {
  useEffect(() => {
    let last = Date.now();
    const ping = () => {
      last = Date.now();
      void fetch("/api/garde-chaud", { method: "POST", keepalive: true }).catch(() => {});
    };
    const id = setInterval(() => {
      if (!document.hidden && Date.now() - last >= EVERY_MS - 1000) ping();
    }, 30_000);
    const vis = () => {
      if (!document.hidden && Date.now() - last >= EVERY_MS) ping();
    };
    document.addEventListener("visibilitychange", vis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);
  return null;
}
