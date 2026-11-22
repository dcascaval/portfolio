import { hydrateRoot } from 'react-dom/client';
import App from './App';
import CV from './CV';
import { ArtPage } from './art/ArtPage';
import { matchArtScene } from './art/registry';
import './styles/globals.css';

const path = window.location.pathname.replace(/\/$/, '');
const art = matchArtScene(path);

const page = art ? <ArtPage scene={art} /> : path === '/cv' ? <CV /> : <App />;

hydrateRoot(document.getElementById('root')!, page);
