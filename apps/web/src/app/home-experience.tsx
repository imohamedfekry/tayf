'use client';

import { useState } from 'react';
import ChatView from './_chat/chat-view';
import { LandingView } from './landing/landing-view';

/** Landing and chat share one URL: starting the chat swaps the view in place. */
export function HomeExperience() {
  const [started, setStarted] = useState(false);

  if (!started) return <LandingView onStart={() => setStarted(true)} />;

  return (
    <ChatView
      autoStart
      onHome={() => {
        setStarted(false);
        window.scrollTo({ top: 0 });
      }}
    />
  );
}
