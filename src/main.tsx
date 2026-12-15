import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import AuthGate from './components/AuthGate';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthGate>
      {(profile, onSignOut) => (
        <App
          displayName={profile.display_name || 'PCR Staff'}
          role={profile.role}
          onSignOut={onSignOut}
        />
      )}
    </AuthGate>
  </React.StrictMode>,
);
