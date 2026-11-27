import { renderToString } from 'react-dom/server';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Root } from './src/Root';
import { artScenes } from './src/art/registry';
import { titleFor } from './src/navigate';

const template = readFileSync('dist/index.html', 'utf-8');

const HOME_DESCRIPTION = 'Programming Languages and CAD';

const pages = [
    // The home page's tabs, each prerendered with that tab selected.
    { path: 'dist/index.html', url: '/', description: HOME_DESCRIPTION },
    { path: 'dist/resume/index.html', url: '/resume', description: HOME_DESCRIPTION },
    { path: 'dist/art/index.html', url: '/art', description: 'Generative art pieces, live in the browser.' },
    {
        path: 'dist/cv/index.html',
        url: '/cv',
        description: 'Dan Cascaval — technical lead, software engineer, and design researcher.',
    },
    // Art pieces are not prerendered: these files are only the entry point for direct links (title,
    // description, and a background-coloured placeholder). The scene chunk mounts client-side (see ArtPage).
    ...[...artScenes.values()].map(scene => ({
        path: `dist/art/${scene.name}/index.html`,
        url: `/art/${scene.name}`,
        description: scene.description,
    })),
];

// Render through Root, exactly as main.tsx hydrates, so the trees (and useId values) match.
for (const page of pages) {
    const html = renderToString(<Root initialPath={page.url} />);
    const output = template
        .replace('<div id="root"></div>', `<div id="root">${html}</div>`)
        .replace('<title>Dan Cascaval</title>', `<title>${titleFor(page.url)}</title>`)
        .replace('content="Programming Languages and CAD"', `content="${page.description}"`);
    mkdirSync(dirname(page.path), { recursive: true });
    writeFileSync(page.path, output);
    console.log(`prerendered ${page.path} (${html.length} chars)`);
}
