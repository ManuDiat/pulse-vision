"use client";
import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * Lien du menu préchargé en entier au survol (ou au toucher) : la page est déjà en route avant le clic.
 * Option de Next encore marquée « unstable » et absente de ses types : on la passe à part.
 * Seulement pour le menu, pour ne pas multiplier les lectures en base.
 */
const HOVER = { unstable_dynamicOnHover: true } as Record<string, unknown>;

export function HoverLink(props: ComponentProps<typeof Link>) {
  return <Link {...props} {...HOVER} />;
}
