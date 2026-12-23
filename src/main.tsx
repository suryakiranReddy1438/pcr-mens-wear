import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import AuthGate from './components/AuthGate';
import Storefront from './components/Storefront';
import ShopPage from './components/ShopPage';
import './styles.css';

function Root() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/shop') return <ShopPage />;
  if (path !== '/admin') return <Storefront />;
  return <AuthGate>
    {(profile, onSignOut) => (
      <App
        displayName={profile.display_name || 'PCR Staff'}
        role={profile.role}
        onSignOut={onSignOut}
      />
    )}
  </AuthGate>;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><Root /></React.StrictMode>,
);
