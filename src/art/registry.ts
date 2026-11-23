import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

// Art scenes, each served at /art/<name> and prerendered to dist/art/<name>/index.html.
// To add one: create src/art/scenes/<name>.tsx with a default-exported component that renders
// <ArtScene> (pass `info` for the info panel's write-up), then add an entry here. The scene chunk
// (and three.js) only loads on that page.

export type ArtSceneEntry = {
    name: string;
    title: string; // <title> and info panel header
    description: string; // <meta name="description"> and info panel subtitle
    background?: string; // CSS background behind the canvas (and the loading placeholder); defaults to ART_BACKGROUND
    component: LazyExoticComponent<ComponentType>;
};

const entries: ArtSceneEntry[] = [
    {
        // Source: ghx/scripts/2018-05_testpattern/testpattern.gh (2018).
        name: 'fragment-shift',
        title: 'Fragment Shift',
        description: 'Grasshopper, May 2018',
        component: lazy(() => import('./scenes/fragment-shift')),
    },
    {
        // Source: ghx/scripts/2019-04_pretty/pretty.gh (2019).
        name: 'tangential-curvature',
        title: 'Tangential Curvature',
        description: 'Grasshopper, April 2019',
        background: '#000',
        component: lazy(() => import('./scenes/tangential-curvature')),
    },
    {
        // Source: ghx/scripts/2018-02_bskel/bskeltest.gh (2018).
        name: 'flow-bloom',
        title: 'Flow Bloom',
        description: 'Grasshopper, February 2018',
        background: '#000',
        component: lazy(() => import('./scenes/flow-bloom')),
    },
];

export const artScenes: ReadonlyMap<string, ArtSceneEntry> = new Map(entries.map(e => [e.name, e]));

export const artPath = (name: string) => `/art/${name}`;

// Match a pathname like "/art/fragment-shift" or "/art/fragment-shift/".
export function matchArtScene(pathname: string): ArtSceneEntry | undefined {
    const m = /^\/art\/([^/]+)\/?$/.exec(pathname);
    return m ? artScenes.get(m[1]) : undefined;
}
