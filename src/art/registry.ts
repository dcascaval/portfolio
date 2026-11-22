import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

// Art scenes, each served at /art/<name> and prerendered to dist/art/<name>/index.html.
// To add one: create src/art/scenes/<name>.tsx with a default-exported component that renders
// <ArtScene>, then add an entry here. The scene chunk (and three.js) only loads on that page.

export type ArtSceneEntry = {
    name: string;
    title: string; // <title> and panel header
    description: string; // <meta name="description"> and panel subtitle
    component: LazyExoticComponent<ComponentType>;
};

const entries: ArtSceneEntry[] = [
    {
        name: 'testpattern',
        title: 'Test pattern',
        description: 'A hashed grid swirled along a spiral and grown into a cloud of linked dots (Grasshopper, May 2018).',
        component: lazy(() => import('./scenes/testpattern')),
    },
];

export const artScenes: ReadonlyMap<string, ArtSceneEntry> = new Map(entries.map(e => [e.name, e]));

export const artPath = (name: string) => `/art/${name}`;

// Match a pathname like "/art/testpattern" or "/art/testpattern/".
export function matchArtScene(pathname: string): ArtSceneEntry | undefined {
    const m = /^\/art\/([^/]+)\/?$/.exec(pathname);
    return m ? artScenes.get(m[1]) : undefined;
}
