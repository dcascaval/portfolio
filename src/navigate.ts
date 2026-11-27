import type { MouseEvent } from 'react';
import { matchArtScene } from './art/registry';

// URLs: the home page's tabs live at / (projects), /resume and /art, each prerendered; pieces at
// /art/<name>. Root registers the navigation handler (fade out, swap the view, push history); without
// it, fall back to a full page load.

export type Tab = 'projects' | 'resume' | 'art';
export const TAB_PATHS: Record<Tab, string> = { projects: '/', resume: '/resume', art: '/art' };
export const tabForPath = (path: string) => (Object.keys(TAB_PATHS) as Tab[]).find(t => TAB_PATHS[t] === path);

const SITE = 'Dan Cascaval';
const TAB_TITLES: Record<Tab, string> = { projects: SITE, resume: `Resume — ${SITE}`, art: `Art — ${SITE}` };

// <title> for a (trailing-slash-free) path.
export function titleFor(path: string) {
    const art = matchArtScene(path);
    if (art) return `${art.title} — ${SITE}`;
    if (path === '/cv') return `${SITE} — CV`;
    return TAB_TITLES[tabForPath(path) ?? 'projects'];
}

type Navigator = (to: string) => void;
let handler: Navigator | undefined;
export const setNavigator = (n: Navigator | undefined) => (handler = n);

export function navigate(to: string) {
    if (handler) handler(to);
    else window.location.assign(to);
}

// onClick for an <a href={to}>: plain left clicks run `go` (default: navigate in place); modified
// clicks (new tab etc.) fall through to the browser.
export const linkTo =
    (to: string, go: () => void = () => navigate(to)) =>
    (e: MouseEvent) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        go();
    };
