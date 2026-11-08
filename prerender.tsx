import { renderToString } from 'react-dom/server';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import App from './src/App';
import CV from './src/CV';

const template = readFileSync('dist/index.html', 'utf-8');

const pages = [
    { path: 'dist/index.html', component: <App />, title: 'Dan Cascaval', description: 'Programming Languages and CAD' },
    {
        path: 'dist/cv/index.html',
        component: <CV />,
        title: 'Dan Cascaval — CV',
        description: 'Dan Cascaval — technical lead, software engineer, and design researcher.',
    },
];

for (const page of pages) {
    const html = renderToString(page.component);
    const output = template
        .replace('<div id="root"></div>', `<div id="root">${html}</div>`)
        .replace('<title>Dan Cascaval</title>', `<title>${page.title}</title>`)
        .replace('content="Programming Languages and CAD"', `content="${page.description}"`);
    if (page.path !== 'dist/index.html') mkdirSync('dist/cv', { recursive: true });
    writeFileSync(page.path, output);
    console.log(`prerendered ${page.path} (${html.length} chars)`);
}
