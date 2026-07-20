import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './tw.css';
import './styles.css';
import { applyPrivacy, privacyEnabled } from './privacy';

applyPrivacy(privacyEnabled());

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');
createRoot(root).render(<StrictMode><App /></StrictMode>);
