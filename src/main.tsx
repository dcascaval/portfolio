import { hydrateRoot } from 'react-dom/client';
import { Root } from './Root';
import './styles/globals.css';

hydrateRoot(document.getElementById('root')!, <Root initialPath={window.location.pathname} />);
