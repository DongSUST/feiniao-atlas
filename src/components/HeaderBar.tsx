import { useState } from 'react';
import { soundscape } from '../audio/soundscape';

export default function HeaderBar() {
  const [soundOn, setSoundOn] = useState(false);
  return (
    <header className="header">
      <span className="header-brand" aria-hidden>
        Feiniao Research Institute · 飞鸟研究院
      </span>
      <span className="header-right">
        <span className="header-tag" aria-hidden>
          From Geometry to Generator — V0.1
        </span>
        <button
          type="button"
          className="sound-toggle"
          onClick={() => setSoundOn(soundscape.toggle())}
          aria-pressed={soundOn}
          title={soundOn ? 'Mute the ecology' : 'Hear the ecology'}
        >
          {soundOn ? 'SOUND: ON' : 'SOUND: OFF'}
        </button>
      </span>
    </header>
  );
}
