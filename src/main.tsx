import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Amplify } from 'aws-amplify';
import './index.css';
import App from './App.tsx';

const outputsModules = import.meta.glob<{ default: Parameters<typeof Amplify.configure>[0] }>(
  '../amplify_outputs.json',
  { eager: true },
);
const outputs = outputsModules['../amplify_outputs.json']?.default;

if (outputs) {
  Amplify.configure(outputs);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App isConfigured={Boolean(outputs)} />
  </StrictMode>,
);
