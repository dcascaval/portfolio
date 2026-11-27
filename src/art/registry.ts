import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

// Art scenes, each served at /art/<name> and prerendered to dist/art/<name>/index.html.
// To add one: create src/art/scenes/<name>.tsx with a default-exported component that renders
// <ArtScene> (pass `info` for the info panel's write-up), then add an entry here. The scene chunk
// (and three.js) only loads on that page, or when the home page's Art tab preloads it.

type SceneModule = Promise<{ default: ComponentType }>;

export type ArtSceneEntry = {
    name: string;
    title: string; // <title> and info panel header
    description: string; // <meta name="description"> and info panel subtitle
    background?: string; // CSS background behind the canvas (and the loading placeholder); defaults to ART_BACKGROUND
    thumbnail?: string; // home page card image under public/: 720px-wide WebP, 1660:1445 like the screenshots
    load: () => SceneModule; // the scene chunk; call early to preload
    component: LazyExoticComponent<ComponentType>;
};

const entries: Omit<ArtSceneEntry, 'component'>[] = [
    {
        // Source: ghx/scripts/2018-05_testpattern/testpattern.gh (2018).
        name: 'fragment-shift',
        title: 'Fragment Shift',
        description: 'Grasshopper, May 2018',
        thumbnail: '/art-fragment-shift.webp',
        load: () => import('./scenes/fragment-shift'),
    },
        {
        // Source: dcascaval/elodin @ 4960a65
        name: 'decoherence',
        title: 'Decoherence',
        description: 'Grasshopper, Jan 2021 / May 2023',
        background: '#191715',
        thumbnail: '/art-decoherence.webp',
        load: () => import('./scenes/decoherence'),
    },
    {
        // Source: ghx/scripts/2019-04_pretty/pretty.gh (2019).
        name: 'tangential-curvature',
        title: 'Tangential Curvature',
        description: 'Grasshopper, April 2019',
        background: '#000',
        thumbnail: '/art-tangential-curvature.webp',
        load: () => import('./scenes/tangential-curvature'),
    },
    {
        // Source: ghx/scripts/2018-02_bskel/bskeltest.gh (2018).
        name: 'flow-bloom',
        title: 'Flow Bloom',
        description: 'Grasshopper, February 2018',
        background: '#000',
        thumbnail: '/art-flow-bloom.webp',
        load: () => import('./scenes/flow-bloom'),
    },
    {
        // Source: ghx/scripts/2018-05_tform/tform.gh (2018).
        name: 'marching-patterns',
        title: 'Marching Patterns',
        description: 'Grasshopper, May 2018',
        background: '#000',
        thumbnail: '/art-marching-patterns.webp',
        load: () => import('./scenes/marching-patterns'),
    },
    // {
    //     // Source: ghx/scripts/2019-08_binviz/binviz.gh (2019).
    //     name: 'binary-visualization',
    //     title: 'Binary Visualization',
    //     description: 'Grasshopper, August 2019',
    //     load: () => import('./scenes/binary-visualization'),
    // },
];

export const artScenes: ReadonlyMap<string, ArtSceneEntry> = new Map(entries.map(e => [e.name, { ...e, component: lazy(e.load) }]));

// Fetch every scene chunk (and with them three.js, r3f and the ArtScene shell) so opening one is instant.
export function preloadArtScenes() {
    for (const e of entries) e.load();
}

export const artPath = (name: string) => `/art/${name}`;

// Match a pathname like "/art/fragment-shift" or "/art/fragment-shift/".
export function matchArtScene(pathname: string): ArtSceneEntry | undefined {
    const m = /^\/art\/([^/]+)\/?$/.exec(pathname);
    return m ? artScenes.get(m[1]) : undefined;
}
