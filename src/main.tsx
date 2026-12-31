import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/index.css';

// Biết trước là cửa sổ riêng tư để không lóe lên giao diện sáng.
document.documentElement.toggleAttribute('data-private', location.search === '?private');
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
