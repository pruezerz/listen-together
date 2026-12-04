import React, { useEffect, useState } from 'react';
import { I18nProvider } from './i18n';
import { HomePage } from './components/HomePage';
import { RoomPage } from './components/RoomPage';

function parseRouteCode(pathname: string): string | null {
  const match = pathname.match(/^\/room\/([A-Za-z0-9]{4,8})\/?$/i);
  return match?.[1] ? match[1].toUpperCase() : null;
}

export const App: React.FC = () => {
  const [roomCode, setRoomCode] = useState<string | null>(() =>
    parseRouteCode(window.location.pathname)
  );

  useEffect(() => {
    const onPopState = () => setRoomCode(parseRouteCode(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToRoom = (code: string) => {
    const upper = code.toUpperCase();
    window.history.pushState(null, '', `/room/${upper}`);
    setRoomCode(upper);
  };

  const navigateHome = () => {
    window.history.pushState(null, '', '/');
    setRoomCode(null);
  };

  return (
    <I18nProvider>
      {roomCode ? (
        <RoomPage roomCode={roomCode} onLeave={navigateHome} />
      ) : (
        <HomePage onEnterRoom={(code) => navigateToRoom(code)} />
      )}
    </I18nProvider>
  );
};

export default App;
