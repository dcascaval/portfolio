import { useEffect, useState } from 'react';
import clsx from 'clsx';
import App from './App';
import CV from './CV';
import { ArtPage } from './art/ArtPage';
import { matchArtScene } from './art/registry';
import { ART_BACKGROUND } from './art/meta';
import { setNavigator, tabForPath, titleFor } from './navigate';

// Picks the page for the current path and handles in-app navigation: a cover in the destination's
// background fades in, the view swaps underneath (once the art chunk has loaded), then the cover fades
// out. The first render matches the prerendered HTML for `initialPath`.

const FADE_MS = 300; // matches duration-300 below

type View = { path: string; key: number };
type Cover = { background: string; phase: 'in' | 'out' };

const normalize = (p: string) => p.replace(/\/$/, '') || '/';
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export function Root({ initialPath }: { initialPath: string }) {
    const [view, setView] = useState<View>({ path: normalize(initialPath), key: 0 });
    const [cover, setCover] = useState<Cover | null>(null);

    useEffect(() => {
        const show = (path: string) => {
            document.title = titleFor(path);
            setView(v => ({ path, key: v.key + 1 }));
        };
        const onPop = () => show(normalize(location.pathname));
        window.addEventListener('popstate', onPop);

        let busy = false;
        setNavigator(async to => {
            if (busy) return;
            busy = true;
            const art = matchArtScene(to);
            const background = art ? (art.background ?? ART_BACKGROUND) : 'hsl(var(--background))';
            setCover({ background, phase: 'in' });
            await Promise.all([art?.load(), sleep(FADE_MS)]);
            history.pushState(null, '', to);
            window.scrollTo({ top: 0 });
            show(normalize(to));
            setCover({ background, phase: 'out' });
            await sleep(FADE_MS);
            setCover(null);
            busy = false;
        });
        return () => {
            window.removeEventListener('popstate', onPop);
            setNavigator(undefined);
        };
    }, []);

    const art = matchArtScene(view.path);
    const page = art ? <ArtPage key={view.key} scene={art} /> : view.path === '/cv' ? <CV /> : <App key={view.key} initialTab={tabForPath(view.path)} />;
    return (
        <>
            {page}
            {cover && (
                <div
                    aria-hidden
                    className={clsx(
                        'pointer-events-auto fixed inset-0 z-50 duration-300 ease-out fill-mode-forwards',
                        cover.phase === 'in' ? 'animate-in fade-in' : 'animate-out fade-out'
                    )}
                    style={{ background: cover.background }}
                />
            )}
        </>
    );
}
