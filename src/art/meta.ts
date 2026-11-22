import { createContext } from 'react';

// Kept free of three.js imports so the page shell (and the main bundle) stays light.

// Background of the original Grasshopper/Rhino renders.
export const ART_BACKGROUND = '#262626';

export type ArtSceneMeta = { name: string; title: string; description: string };
export const ArtSceneMetaContext = createContext<ArtSceneMeta | undefined>(undefined);
