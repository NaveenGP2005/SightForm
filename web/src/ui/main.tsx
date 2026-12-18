import { createRoot } from 'react-dom/client';
import { App } from './App';
import { SpeechTest } from './SpeechTest';
import './styles.css';

const speechTest = new URLSearchParams(location.search).has('speechtest');
createRoot(document.getElementById('root')!).render(speechTest ? <SpeechTest /> : <App />);
