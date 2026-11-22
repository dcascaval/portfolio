import { Suspense, useEffect, useState } from 'react';
import type { ArtSceneEntry } from './registry';
import { ART_BACKGROUND, ArtSceneMetaContext } from './meta';

// Top-level page for /art/<name>. The server (prerender) and the first client render both emit
// the same static placeholder; the WebGL scene is lazily loaded and mounted only after hydration,
// so there is nothing for hydration to mismatch.
export function ArtPage({ scene }: { scene: ArtSceneEntry }) {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);

    const placeholder = <ArtPlaceholder title={scene.title} />;
    if (!mounted) return placeholder;

    const Scene = scene.component;
    return (
        <ArtSceneMetaContext.Provider value={{ name: scene.name, title: scene.title, description: scene.description }}>
            <Suspense fallback={placeholder}>
                <Scene />
            </Suspense>
        </ArtSceneMetaContext.Provider>
    );
}

function ArtPlaceholder({ title }: { title: string }) {
    return (
        <div className='fixed inset-0 grid h-[100dvh] w-screen place-items-center overflow-hidden' style={{ background: ART_BACKGROUND }}>
            <span className='text-xs tracking-wide text-neutral-500'>{title}</span>
        </div>
    );
}
