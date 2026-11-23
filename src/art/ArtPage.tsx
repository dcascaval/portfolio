import { Suspense, useEffect, useState } from 'react';
import type { ArtSceneEntry } from './registry';
import { ART_BACKGROUND, ArtSceneMetaContext } from './meta';

// Top-level page for /art/<name>. The server (prerender) and the first client render both emit
// the same static placeholder; the WebGL scene is lazily loaded and mounted only after hydration,
// so there is nothing for hydration to mismatch.
export function ArtPage({ scene }: { scene: ArtSceneEntry }) {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);

    const background = scene.background ?? ART_BACKGROUND;
    const placeholder = <ArtPlaceholder title={scene.title} background={background} />;
    if (!mounted) return placeholder;

    const Scene = scene.component;
    return (
        <ArtSceneMetaContext.Provider value={{ name: scene.name, title: scene.title, description: scene.description, background }}>
            <Suspense fallback={placeholder}>
                <Scene />
            </Suspense>
        </ArtSceneMetaContext.Provider>
    );
}

function ArtPlaceholder({ title, background }: { title: string; background: string }) {
    return (
        <div className='fixed inset-0 grid h-[100dvh] w-screen place-items-center overflow-hidden' style={{ background }}>
            <span className='text-xs tracking-wide text-neutral-500'>{title}</span>
        </div>
    );
}
