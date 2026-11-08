import { hydrateRoot } from 'react-dom/client';
import App from './App';
import CV from './CV';
import './styles/globals.css';

const Page = window.location.pathname.replace(/\/$/, '') === '/cv' ? CV : App;

hydrateRoot(document.getElementById('root')!, <Page />);
