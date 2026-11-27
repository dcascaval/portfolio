import { createContext } from 'react';

// Kept free of three.js imports so the page shell (and the main bundle) stays light.

// Page background behind the (transparent) canvas: the grey of the original Grasshopper/Rhino
// renders at the top, fading darker toward the bottom. A CSS value, so it stays fixed while the
// camera moves and matches the prerendered placeholder exactly.
export const ART_BACKGROUND_TOP = '#262626';
export const ART_BACKGROUND_BOTTOM = '#161616';
export const ART_BACKGROUND = `linear-gradient(to bottom, ${ART_BACKGROUND_TOP}, ${ART_BACKGROUND_BOTTOM})`;

export type ArtSceneMeta = { name: string; title: string; description: string; background?: string };
export const ArtSceneMetaContext = createContext<ArtSceneMeta | undefined>(undefined);

// Write-up for the info panel: paragraphs and code blocks, in order.
export type ArtInfo = readonly (string | { code: string })[];
